import { fileURLToPath } from 'node:url'
import { isReferenceIdentifier, ScopeTracker, walk } from 'oxc-walker'
import { RolldownMagicString, type Plugin } from 'rolldown'
import type { ESTree } from 'rolldown/utils'
import { withoutTypes } from './withoutTypes'

const networkingEntry = 'nitro-networking/globals'
// Imported where code uses a networking global. Rolldown drops it with the last code that calls it, and the globals with it.
const networkingUse = '\0nitro-ui-widget-networking'
const networkingGlobals = new Set(['fetch', 'Headers', 'AbortController', 'AbortSignal', 'ReadableStream'])
const languages = ['js', 'jsx', 'ts', 'tsx'] as const

/**
 * Installs the networking globals in a widget bundle when its code uses one, such as `fetch`. An app always has them,
 * but native code can't be tree-shaken: the widget extension links nitro-networking only when the bundle reaches it.
 */
export function widgetNetworking(): Plugin {
  return {
    name: 'widget-networking',
    resolveId: {
      filter: { id: /^(?:nitro-networking\/globals|\0nitro-ui-widget-networking)$/ },
      handler(id) {
        // Without side effects of its own, so the bundle keeps it only while code that uses networking stays.
        if (id === networkingUse) return { id: networkingUse, moduleSideEffects: false }
        // The module that uses `fetch` may belong to a package that doesn't depend on nitro-networking.
        return fileURLToPath(import.meta.resolve(networkingEntry))
      },
    },
    load: {
      filter: { id: /^\0nitro-ui-widget-networking$/ },
      handler: () => `import ${JSON.stringify(networkingEntry)}\nexport function useNetworking() {}\n`,
    },
    transform: {
      filter: { code: new RegExp(`\\b(?:${[...networkingGlobals].join('|')})\\b`), moduleType: [...languages] },
      handler(code, _id, meta) {
        const lang = languages.find((language) => language === meta.moduleType)
        if (lang === undefined) return null
        let program: ESTree.Program
        try {
          program = this.parse(code, { lang: lang })
        } catch {
          // Rolldown parses the module next and reports the syntax error with its location.
          return null
        }
        const uses = networkingUses(program)
        if (uses === undefined) return null
        const output = new RolldownMagicString(code)
        const module = isESModule(program)
        if (module && uses !== 'module') {
          const name = unusedName(code, '__nitroUINetworking')
          for (const use of uses) {
            if (use.shorthand === undefined) {
              output.appendLeft(use.start, `(${name}(), `)
            } else {
              // `{ fetch }` becomes `{ fetch: (use(), fetch) }`.
              output.appendLeft(use.start, `${use.shorthand}: (${name}(), `)
            }
            output.appendRight(use.end, ')')
          }
          // On the first line, so every line keeps its number.
          output.prepend(`import { useNetworking as ${name} } from ${JSON.stringify(networkingUse)};`)
          return { code: output }
        }
        const source = JSON.stringify(networkingEntry)
        // An import would turn a CommonJS module into an ES module, which has no `module.exports`.
        if (module) output.prepend(`import ${source};`)
        else output.appendLeft(directivesEnd(program), `;require(${source});`)
        return { code: output }
      },
    },
  }
}

/** Where the module's code starts, because `'use strict'` only counts before it. */
function directivesEnd(program: ESTree.Program): number {
  let end = 0
  for (const statement of program.body) {
    if (statement.type !== 'ExpressionStatement' || !('directive' in statement) || typeof statement.directive !== 'string') break
    end = statement.end
  }
  return end
}

function unusedName(code: string, base: string): string {
  let name = base
  for (let index = 1; code.includes(name); index++) name = `${base}${index}`
  return name
}

function isESModule(program: ESTree.Program): boolean {
  return program.body.some((statement) => {
    switch (statement.type) {
      case 'ImportDeclaration':
      case 'ExportAllDeclaration':
      case 'ExportDefaultDeclaration':
      case 'ExportNamedDeclaration':
        return true
      default:
        return false
    }
  })
}

/** An expression that reads a networking global, and the key to write when it was a shorthand property. */
interface NetworkingUse {
  start: number
  end: number
  shorthand: string | undefined
}

/**
 * Where the module reads a networking global, or `'module'` when a use can't be wrapped and the whole module has to
 * install them, such as `export { fetch }`. `undefined` when it uses none.
 */
function networkingUses(program: ESTree.Program): NetworkingUse[] | 'module' | undefined {
  const scopes = new ScopeTracker({ preserveExitedScopes: true })
  // The first walk collects every declaration, so a `var` or function declared later already counts.
  walk(program, { scopeTracker: scopes })
  scopes.freeze()

  // `globalThis`, or a variable that holds it, such as `host` after `const host = globalThis`.
  const isGlobalObject = (node: ESTree.Node, depth = 0): boolean => {
    const object = withoutTypes(node)
    if (object.type !== 'Identifier') return false
    const declaration = scopes.getDeclaration(object.name)
    if (declaration === null) return object.name === 'globalThis' || object.name === 'global'
    if (declaration.type !== 'Variable' || depth > 8) return false
    const declarator = declaration.variableNode.declarations.find((entry) => entry.id === declaration.node)
    return declarator?.init != null && isGlobalObject(declarator.init, depth + 1)
  }
  // `fetch` in `globalThis.fetch`, or a string such as `globalThis['fetch']`.
  const isNetworkingProperty = (key: ESTree.Node) => {
    if (key.type === 'Identifier') return networkingGlobals.has(key.name)
    return key.type === 'Literal' && typeof key.value === 'string' && networkingGlobals.has(key.value)
  }

  const uses: NetworkingUse[] = []
  let wholeModule = false
  walk(program, {
    scopeTracker: scopes,
    enter(node, parent) {
      if (wholeModule) return this.skip()
      let use: ESTree.Node
      switch (node.type) {
        // Types don't exist at runtime.
        case 'TSTypeReference':
        case 'TSTypeQuery':
        case 'TSClassImplements':
        case 'TSInterfaceHeritage':
          return this.skip()
        case 'ExportNamedDeclaration':
          // `export { fetch } from './fetch'` doesn't read the global.
          if (node.source !== null) this.skip()
          return
        case 'VariableDeclarator':
          // `const { fetch } = globalThis`
          if (node.id.type === 'ObjectPattern' && node.init !== null && isGlobalObject(node.init)) {
            const reads = node.id.properties.some((property) => property.type === 'Property' && (!property.computed || property.key.type === 'Literal') && isNetworkingProperty(property.key))
            if (reads) uses.push({ start: node.init.start, end: node.init.end, shorthand: undefined })
          }
          return
        case 'Identifier':
          if (!networkingGlobals.has(node.name) || !isReferenceIdentifier(node, parent) || scopes.isDeclared(node.name)) return
          use = node
          break
        case 'MemberExpression':
          // `globalThis.fetch`, `globalThis['fetch']` and `host.fetch`. The object gets wrapped, so `this` stays the same.
          if (node.computed && node.property.type !== 'Literal') return
          if (!isNetworkingProperty(node.property) || !isGlobalObject(node.object)) return
          use = node.object
          break
        default:
          return
      }
      // Assigning the global installs another implementation, and `typeof fetch` only checks for it.
      if (parent?.type === 'AssignmentExpression' && parent.left === node) return
      if (parent?.type === 'UnaryExpression' && parent.operator === 'typeof') return
      if (node.type === 'Identifier') {
        if (parent?.type === 'Property' && parent.shorthand && parent.value === node) {
          uses.push({ start: node.start, end: node.end, shorthand: node.name })
          return
        }
        // Positions where an expression can't stand in for the name.
        if (parent?.type === 'ExportSpecifier' || parent?.type === 'UpdateExpression' || ((parent?.type === 'ForInStatement' || parent?.type === 'ForOfStatement') && parent.left === node)) {
          wholeModule = true
          return
        }
      }
      uses.push({ start: use.start, end: use.end, shorthand: undefined })
    },
  })
  if (wholeModule) return 'module'
  if (uses.length === 0) return undefined
  return uses
}
