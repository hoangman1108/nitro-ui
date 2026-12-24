import { expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { build } from 'rolldown'
import { bundle, type BundleMode } from '../src/bundle'
import { reactCompiler } from '../src/reactCompiler'
import { shareMemoCache } from '../src/shareMemoCache'
import type { Step } from './fixtures/memoCache/scenarios'

const fixtures = resolve(import.meta.dir, 'fixtures/memoCache')
const scenarios = join(fixtures, 'scenarios.tsx')
const copy = /data: current\.data\.map\(function \(array\) \{\s*return array\.slice\(\);?\s*\}\)/

async function transformed(file: string) {
  const result = await build({ input: file, plugins: [shareMemoCache()], platform: 'neutral', write: false, treeshake: false, logLevel: 'silent' })
  return result.output[0].code
}

test('the reconciler nitro-ui-renderer ships with loses its memo cache copy in every build', async () => {
  const rendererRoot = resolve(import.meta.dir, '../../nitro-ui-renderer')
  const manifest = Bun.resolveSync('react-reconciler/package.json', rendererRoot)
  // The scenarios below run the bundler's own copy of the package.
  expect(manifest).toBe(Bun.resolveSync('react-reconciler/package.json', import.meta.dir))
  for (const name of ['production', 'development', 'profiling']) {
    const file = join(dirname(manifest), `cjs/react-reconciler.${name}.js`)
    const source = await readFile(file, 'utf8')
    expect(source).toMatch(copy)
    const code = await transformed(file)
    expect(code).not.toMatch(copy)
    expect(code).toContain('data: current.data,')
  }
})

test('only the copy React makes is replaced', async () => {
  const code = await transformed(join(fixtures, 'react-reconciler/lookalikes.js'))
  expect(code).toContain('memoCache: {\n\t\t\tdata: current.data,')
  const calls = code.match(/\.(?:map|filter)\(function/g)
  expect(calls).toHaveLength(6)
})

test('the copy is replaced when the reconciler stores the cache under another field name', async () => {
  const code = await transformed(join(fixtures, 'react-reconciler/renamedField.js'))
  expect(code).toMatch(/compilerCache: \{\s*data: current\.data,/)
  expect(code).not.toContain('array.slice()')
})

test('a reconciler module that only mentions the hook does not fail the build', async () => {
  const code = await transformed(join(fixtures, 'react-reconciler/split/index.js'))
  expect(code).toContain('useMemoCache: useCache')
  expect(code).toMatch(/memoCache: \{\s*data: current\.data,/)
})

test('a reconciler module without the cache is left alone', async () => {
  const code = await transformed(join(fixtures, 'react-reconciler/otherModule.js'))
  expect(code).toContain('return array.slice()')
})

test('a reconciler that no longer copies the cache fails the build', async () => {
  const file = join(fixtures, 'react-reconciler/withoutCopy.js')
  await expect(transformed(file)).rejects.toThrow(`Expected one copy of the React Compiler memo cache (\`data: current.data.map(function (array) { return array.slice() })\`) in ${file}, found 0.`)
})

test('a reconciler that copies the cache in two places fails the build', async () => {
  await expect(transformed(join(fixtures, 'react-reconciler/twoCopies.js'))).rejects.toThrow('found 2. This react-reconciler version needs an updated shareMemoCache plugin in nitro-ui-bundler.')
})

interface Scenarios {
  interruptedStream(): Promise<Step[]>
  interruptedByOwnUpdate(): Promise<Step[]>
}

function isScenarios(value: unknown): value is Scenarios {
  if (typeof value !== 'object' || value === null) return false
  return 'interruptedStream' in value && typeof value.interruptedStream === 'function' && 'interruptedByOwnUpdate' in value && typeof value.interruptedByOwnUpdate === 'function'
}

function evaluate(code: string) {
  const exports: unknown = new Function(`${code}\nreturn NitroExample`)()
  if (!isScenarios(exports)) throw new Error('The bundle does not export the scenarios.')
  return exports
}

/** The scenarios on the reconciler as a NitroUI build bundles it. */
async function bundledScenarios(mode: BundleMode) {
  const result = await bundle(scenarios, undefined, { mode: mode })
  return evaluate(result.output[0].code)
}

/** The scenarios on the reconciler as published, where every render starts from a copy of the cache. */
async function publishedScenarios() {
  const result = await build({
    input: scenarios,
    plugins: [reactCompiler()],
    platform: 'neutral',
    resolve: { mainFields: ['module', 'main'] },
    transform: { define: { 'process.env.NODE_ENV': '"production"' }, jsx: { runtime: 'automatic' } },
    write: false,
    output: { format: 'iife', name: 'NitroExample' },
  })
  return evaluate(result.output[0].code)
}

const modes = ['production', 'development'] as const

function computations(steps: Step[]) {
  return steps.map((step) => [step.name, step.computed])
}

function texts(steps: Step[]) {
  return steps.map((step) => step.text)
}

test('a transition keeps what it memoized when an update of another component interrupts it', async () => {
  const published = await publishedScenarios()
  const copied = await published.interruptedStream()
  // Each new attempt starts from a copy of the committed cache, so it processes the first chunk again.
  expect(computations(copied)).toEqual([
    ['mount', ['A1']],
    ['transition starts', []],
    ['first chunk arrives', ['A2']],
    ['urgent update of another component', ['A2']],
    ['second chunk arrives', ['A2']],
  ])
  for (const mode of modes) {
    const bundled = await bundledScenarios(mode)
    const shared = await bundled.interruptedStream()
    // The value the first attempt memoized is still in the cache when React starts over.
    expect(computations(shared)).toEqual([
      ['mount', ['A1']],
      ['transition starts', []],
      ['first chunk arrives', ['A2']],
      ['urgent update of another component', []],
      ['second chunk arrives', []],
    ])
    expect(texts(shared)).toEqual(texts(copied))
  }
})

test('an urgent update commits the right output after a transition wrote to the shared cache', async () => {
  const published = await publishedScenarios()
  const copied = await published.interruptedByOwnUpdate()
  expect(computations(copied)).toEqual([
    ['mount', ['one']],
    ['transition starts', ['two']],
    // The urgent render finds "one" in its copy of the committed cache. The restarted transition computes "two" again.
    ['urgent update of the same component', ['two']],
    ['data arrives', ['two']],
  ])
  expect(texts(copied)).toEqual(['one#0 open', 'one#0 open', 'one#1 open', 'two#1 open'])
  for (const mode of modes) {
    const bundled = await bundledScenarios(mode)
    const shared = await bundled.interruptedByOwnUpdate()
    expect(computations(shared)).toEqual([
      ['mount', ['one']],
      ['transition starts', ['two']],
      // The transition replaced "one" in the cache, so the urgent render computes it again. It stores the inputs with
      // the value, which is why it can't commit the transition's "two".
      ['urgent update of the same component', ['one', 'two']],
      ['data arrives', []],
    ])
    expect(texts(shared)).toEqual(texts(copied))
  }
})
