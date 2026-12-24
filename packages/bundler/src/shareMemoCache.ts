import { walk } from 'oxc-walker'
import { RolldownMagicString, type Plugin } from 'rolldown'
import type { ESTree } from 'rolldown/utils'
import { propertyName } from './propertyName'

/**
 * Makes React keep one React Compiler memo cache per component instead of copying it before every render.
 *
 * `useMemoCache` in `react-reconciler` starts each render of a mounted component with
 * `data: current.data.map(function (array) { return array.slice() })`, a copy of every cache array of the component
 * and its hooks. This plugin replaces the copy with `data: current.data`, which is what React's
 * `enableNoCloningMemoCache` flag selects. The published package has the flag compiled out, so the bundler makes the
 * change here.
 *
 * A render that React discards, because it suspended, was interrupted or threw, then leaves the values it memoized in
 * the cache, and the next render reuses those whose inputs still match. That is sound for components that follow the
 * Rules of React: the compiler stores the inputs of a memoized value together with the value. React itself still
 * ships with the flag off outside Meta's web build.
 *
 * Every copy of `react-reconciler` in the bundle is changed, so all renderers of an app behave the same.
 *
 * The build fails when the bundle contains reconciler modules that mention `useMemoCache` and none of them has the
 * copy, or when one of them has it twice, so a `react-reconciler` update can't bring the copy back unnoticed.
 * `react/compiler-runtime` calls the hook by that name, so a reconciler that implements the cache mentions it.
 *
 * TODO: Remove this plugin once the pinned `react-reconciler` is published with `enableNoCloningMemoCache` on
 * (https://github.com/facebook/react/blob/main/packages/shared/ReactFeatureFlags.js). The build then fails here with
 * "found 0".
 */
export function shareMemoCache(): Plugin {
  /** Whether each reconciler module that mentions the hook had the copy when it was last transformed. */
  const shared = new Map<string, boolean>()
  return {
    name: 'share-memo-cache',
    transform: {
      filter: { id: /[\\/]react-reconciler[\\/]/, code: 'useMemoCache' },
      handler(code, id) {
        const program = this.parse(code, { lang: 'js' })
        const copies: MemoCacheCopy[] = []
        walk(program, {
          enter(node) {
            if (node.type !== 'Property') return
            const copy = memoCacheCopy(node)
            if (copy !== undefined) copies.push(copy)
          },
        })
        const [copy, ...others] = copies
        if (others.length > 0) this.error(mismatch(id, copies.length))
        shared.set(id, copy !== undefined)
        // A module that only mentions the hook. `buildEnd` checks that another module had the copy.
        if (copy === undefined) return undefined
        const output = new RolldownMagicString(code)
        output.overwrite(copy.call.start, copy.call.end, code.slice(copy.source.start, copy.source.end))
        return { code: output }
      },
    },
    buildEnd(error) {
      if (error !== undefined || shared.size === 0) return
      if ([...shared.values()].includes(true)) return
      this.error(mismatch([...shared.keys()].join(', '), 0))
    },
  }
}

function mismatch(modules: string, found: number) {
  return `Expected one copy of the React Compiler memo cache (\`data: current.data.map(function (array) { return array.slice() })\`) in ${modules}, found ${found}. This react-reconciler version needs an updated shareMemoCache plugin in nitro-ui-bundler.`
}

interface MemoCacheCopy {
  /** `current.data.map(function (array) { return array.slice() })` */
  call: ESTree.CallExpression
  /** `current.data` */
  source: ESTree.MemberExpression
}

/** Matches `data: current.data.map(function (array) { return array.slice() })`. */
function memoCacheCopy(property: ESTree.Node & { type: 'Property' }): MemoCacheCopy | undefined {
  if (property.computed || property.kind !== 'init' || propertyName(property.key) !== 'data') return undefined
  const call = property.value
  if (call.type !== 'CallExpression' || call.optional) return undefined
  const source = methodReceiver(call, 'map')
  if (source?.type !== 'MemberExpression' || memberName(source) !== 'data') return undefined
  const [copy, ...others] = call.arguments
  if (copy === undefined || others.length > 0) return undefined
  if (copy.type !== 'FunctionExpression' && copy.type !== 'ArrowFunctionExpression') return undefined
  const [array, ...parameters] = copy.params
  if (array?.type !== 'Identifier' || parameters.length > 0) return undefined
  const result = returnedExpression(copy)
  if (result?.type !== 'CallExpression' || result.optional || result.arguments.length > 0) return undefined
  const sliced = methodReceiver(result, 'slice')
  if (sliced?.type !== 'Identifier' || sliced.name !== array.name) return undefined
  return { call: call, source: source }
}

/** Returns `name` of `object.name`. */
function memberName(member: ESTree.MemberExpression) {
  if (member.computed || member.optional || member.property.type !== 'Identifier') return undefined
  return member.property.name
}

/** Returns `receiver` of a `receiver.name(...)` call. */
function methodReceiver(call: ESTree.CallExpression, name: string) {
  const callee = call.callee
  if (callee.type !== 'MemberExpression' || memberName(callee) !== name) return undefined
  return callee.object
}

/** Returns the value of a function whose whole body is one `return`. */
function returnedExpression(node: ESTree.Function | ESTree.ArrowFunctionExpression) {
  const body = node.body
  if (body === null) return undefined
  if (body.type !== 'BlockStatement') return body
  const [statement, ...others] = body.body
  if (statement?.type !== 'ReturnStatement' || others.length > 0) return undefined
  return statement.argument ?? undefined
}
