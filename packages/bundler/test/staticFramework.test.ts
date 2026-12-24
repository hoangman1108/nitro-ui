import { expect, test } from 'bun:test'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { plainExports } from '../src/plainExports'
import { splitStaticFramework } from '../src/staticFramework'

// The fixture's package.json names it `nitro-ui-core`, so importing it by that name makes its modules part of the native framework.
const entry = resolve(import.meta.dir, 'fixtures/staticFramework/app.ts')

function splitFixture() {
  return splitStaticFramework(entry, { mode: 'production', platform: 'ios' })
}

/** Runs a script in a fresh global and returns the JSON its last expression produced. */
function run(script: string): unknown {
  const json: unknown = runInNewContext(script)
  if (typeof json !== 'string') throw new Error('The script must end with a JSON string.')
  return JSON.parse(json)
}

test('the app reads framework exports as data properties that follow later assignments', async () => {
  const split = await splitFixture()
  const result = run(`${split.framework}
${split.app}
const first = NitroExample.read()
NitroExample.increment()
NitroExample.increment()
NitroExample.tick()
JSON.stringify([first, NitroExample.read()])`)
  expect(result).toEqual([
    { lazy: { value: 42 }, count: 0, ticks: 0, greeting: 'Hello app' },
    { lazy: { value: 42 }, count: 2, ticks: 1, greeting: 'Hello app' },
  ])
})

test('an app chunk sees a lazily initialized export before and after its init function runs', async () => {
  const split = await splitFixture()
  const chunk = /require\("(\.\/framework-[^"]+)"\)/.exec(split.app)?.[1]
  if (chunk === undefined) throw new Error('The app no longer requires a framework chunk.')
  const result = run(`${split.framework}
globalThis.__nitroUIFramework.start({ './probe.js': function (require, module) {
  const framework = require(${JSON.stringify(chunk)})
  const read = (name) => {
    const getter = Object.getOwnPropertyDescriptor(framework, name).get
    return getter === undefined ? ['data', framework[name]] : ['getter', framework[name]]
  }
  const readAll = () => ({ lazy: read('lazy'), count: read('count'), ticks: read('ticks'), greet: read('greet')[0], init: read('init_framework')[0] })
  const before = readAll()
  framework.init_framework()
  const initialized = readAll()
  framework.increment()
  framework.tick()
  // The init function replaces itself on its first call. The export follows.
  framework.init_framework()
  module.exports = JSON.stringify([before, initialized, readAll()])
} }, './probe.js')`)
  expect(result).toEqual([
    // JSON leaves out the undefined value of a binding that isn't initialized yet.
    { lazy: ['data', null], count: ['data', null], ticks: ['getter', null], greet: 'data', init: 'data' },
    { lazy: ['data', { value: 42 }], count: ['data', 0], ticks: ['getter', 0], greet: 'data', init: 'data' },
    // `ticks++` isn't repeated on exports, so that export keeps its getter.
    { lazy: ['data', { value: 42 }], count: ['data', 1], ticks: ['getter', 1], greet: 'data', init: 'data' },
  ])
})

function getter(name: string, value = name) {
  return `Object.defineProperty(exports, ${JSON.stringify(name)}, {\n\tenumerable: true,\n\tget: function() {\n\t\treturn ${value};\n\t}\n});`
}

/** Runs chunk code the way the chunk loader does, then a probe that can see the chunk's bindings and `exports`. */
function runChunk(code: string, probe: string) {
  return run(`(function (require, module, exports) {
${code}
const kind = (name) => Object.getOwnPropertyDescriptor(exports, name).get === undefined ? 'data' : 'getter'
return JSON.stringify((function () { ${probe} })())
})(undefined, { exports: {} }, {})`)
}

test('every assignment to an exported binding also assigns each of its export names', () => {
  const code = plainExports('chunk.js', `var value, total = 1;
function set(next) {
	value = next;
	total += next;
	return (value) = value ?? 0;
}
${getter('value')}
${getter('total')}
${getter('alias', 'value')}`, ['value', 'total', 'alias'])
  expect(runChunk(code, `const before = [exports.value, exports.total]; set(5); return [before, exports.value, exports.alias, exports.total, kind('value'), kind('alias'), kind('total')]`)).toEqual([[null, 1], 5, 5, 6, 'data', 'data', 'data'])
})

test('an assignment to a parameter or variable with the name of an exported binding leaves the export alone', () => {
  const code = plainExports('chunk.js', `var value = 1;
function parameter(value) {
	value = 2;
}
function variable() {
	var value;
	value = 3;
}
const named = function value() {
	try { value = 4; } catch {}
};
${getter('value')}`, ['value'])
  expect(runChunk(code, `parameter(0); variable(); named(); return [exports.value, kind('value')]`)).toEqual([1, 'data'])
})

test('a write from a parameter initializer or a switch discriminant reaches the export despite a local of the same name declared after it', () => {
  const code = plainExports('chunk.js', `var value = 1, other = 1;
function initializer(next = (value = 2)) {
	var value;
	return value;
}
function discriminant() {
	switch (other = 2) {
		case 2:
			let other;
	}
}
${getter('value')}
${getter('other')}`, ['value', 'other'])
  expect(runChunk(code, `initializer(); discriminant(); return [exports.value, exports.other, kind('value'), kind('other')]`)).toEqual([2, 2, 'data', 'data'])
})

test('an export named __proto__ keeps its getter', () => {
  const code = `var proto = 1;\n${getter('__proto__', 'proto')}`
  expect(plainExports('chunk.js', code, ['__proto__'])).toBe(code)
})

test('an export keeps its getter when a write to its binding cannot be repeated on exports', () => {
  const code = plainExports('chunk.js', `var count = 0, first, item, wrapped, plain = 1;
function update() {
	count++;
	[first] = [count];
	for (item of [count]) {}
}
function wrappedModule(exports) {
	wrapped = 1;
}
${getter('count')}
${getter('first')}
${getter('item')}
${getter('wrapped')}
${getter('plain')}`, ['count', 'first', 'item', 'wrapped', 'plain'])
  expect(runChunk(code, `update(); wrappedModule({}); return ['count', 'first', 'item', 'wrapped', 'plain'].map((name) => [exports[name], kind(name)])`)).toEqual([[1, 'getter'], [1, 'getter'], [1, 'getter'], [1, 'getter'], [1, 'data']])
})

test('code that can assign bindings without naming them keeps every getter', () => {
  const code = `var value = 1;\nfunction set(source) {\n\teval(source);\n}\n${getter('value')}`
  expect(plainExports('chunk.js', code, ['value'])).toBe(code)
})

test('a call of a parameter named eval does not keep the getters', () => {
  const code = plainExports('chunk.js', `var value = 1;\nfunction set(eval) {\n\teval(() => {});\n\tvalue = 2;\n}\n${getter('value')}`, ['value'])
  expect(runChunk(code, `set((callback) => callback()); return [exports.value, kind('value')]`)).toEqual([2, 'data'])
})

test('an export defined before its let or class declaration keeps its getter', () => {
  const code = `${getter('late')}\n${getter('Late')}\nlet late = 1;\nclass Late {}`
  expect(plainExports('chunk.js', code, ['late', 'Late'])).toBe(code)
})

test('a getter that reads another chunk or returns a constant stays as it is', () => {
  const code = `const require_other = require("./other.js");\n${getter('value', 'require_other.value')}\n${getter('version', '"1.2.3"')}`
  expect(plainExports('chunk.js', code, ['value', 'version'])).toBe(code)
})

test('an export getter in an unknown form fails the build', () => {
  const code = `var value = 1;\nObject.defineProperty(exports, "value", { enumerable: true, get: () => value });`
  expect(() => plainExports('chunk.js', code, ['value'])).toThrow('Rolldown defined the export "value" of chunk.js in a form the release bundler doesn\'t know.')
})

test('a CommonJS default export via module.exports is preserved as-is', () => {
  const code = `const value = { version: 1 };\nmodule.exports = value;`
  expect(plainExports('chunk.js', code, ['default'])).toBe(code)
})

test('an export that is not defined in a known form fails the build', () => {
  const code = `var value = 1;\n__export(exports, { value: () => value });`
  expect(() => plainExports('chunk.js', code, ['value'])).toThrow('Rolldown exported "value" from chunk.js in a form the release bundler doesn\'t know.')
})
