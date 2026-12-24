import { realpathSync } from 'node:fs'
import { relative } from 'node:path'
import { isReferenceIdentifier, ScopeTracker, walk } from 'oxc-walker'
import type { Plugin } from 'rolldown'
import type { ESTree } from 'rolldown/utils'
import { propertyName } from './propertyName'
import { withoutTypes } from './withoutTypes'

const guide = 'https://nitro-ui.com/docs/runtime#crypto'
const maxListedSources = 5
const cryptoModule = /^(?:node:)?crypto$/
const languages = ['js', 'jsx', 'ts', 'tsx'] as const

/**
 * Recommends react-native-quick-crypto when bundled code needs `crypto`, which neither Hermes nor NitroUI has.
 * Reading the global warns unless a bundled module sets it, with react-native-quick-crypto or anything else.
 * Importing Node's module fails the build unless the app resolves it, so this adds the recommendation to that error.
 */
export function missingCrypto(root: string): Plugin {
  // Rolldown reports real paths, also when the app folder is a symlink.
  const appDirectory = realpathSync(root)
  // The dev server only transforms changed modules again, so these outlive a build.
  const reads = new Map<string, string>()
  const providers = new Set<string>()
  const reported = new Set<string>()
  let built = false

  // Lists each app file and each package once per session.
  function nextWarning() {
    if (providers.size > 0) return undefined
    const sources: string[] = []
    // Rolldown transforms modules in parallel, so sort them. The app's own files come first.
    const candidates = [...reads].map(([id, location]) => ({ ...describeSource(id, appDirectory), location: location }))
    candidates.sort((a, b) => Number(a.packaged) - Number(b.packaged) || a.path.localeCompare(b.path))
    for (const { name, path, location } of candidates) {
      if (reported.has(name)) continue
      reported.add(name)
      sources.push(`${path}:${location}`)
    }
    if (sources.length === 0) return undefined
    const listed = sources.slice(0, maxListedSources)
    if (sources.length > listed.length) listed.push(`and ${sources.length - listed.length} more`)
    return [
      'NitroUI has no built-in `crypto` global, but this app reads it in:',
      ...listed.map((source) => `  ${source}`),
      'Without a fallback, this code throws when it runs. We recommend react-native-quick-crypto, which sets `globalThis.crypto`.',
      `Run \`bun add react-native-quick-crypto@next\` and call its \`install()\` before importing this code: ${guide}`,
    ].join('\n')
  }

  return {
    name: 'missing-crypto',
    watchChange(id) {
      reads.delete(id)
      providers.delete(id)
    },
    onLog(_level, log) {
      if (log.code !== 'UNRESOLVED_IMPORT' || log.exporter === undefined || !cryptoModule.test(log.exporter)) return
      // The app's error sheet shows the first line above the import's source.
      log.message = `${moduleAdvice(log.exporter, log.id, appDirectory)}\n${log.message}`
    },
    resolveId: {
      filter: { id: cryptoModule },
      async handler(source, importer, { kind }) {
        // Packages that can run without it wrap `require('crypto')` in a try block, which Rolldown doesn't report.
        if (kind !== 'require-call') return null
        const resolved = await this.resolve(source, importer, { kind: kind, skipSelf: true })
        if (resolved === null) this.warn(moduleAdvice(source, importer, appDirectory))
        return resolved
      },
    },
    transform: {
      filter: { code: /\bcrypto\b/, moduleType: [...languages] },
      handler(code, id, meta) {
        const lang = languages.find((language) => language === meta.moduleType)
        if (lang === undefined) return null
        let program: ESTree.Program
        try {
          program = this.parse(code, { lang: lang })
        } catch {
          // Rolldown parses the module next and reports the syntax error with its location.
          return null
        }
        const usage = cryptoUsage(program)
        if (usage.provides) providers.add(id)
        if (usage.read !== undefined) reads.set(id, position(code, usage.read))
        // A hot update doesn't end with buildEnd.
        const message = built ? nextWarning() : undefined
        if (message !== undefined) this.warn(message)
        return null
      },
    },
    buildEnd(error) {
      if (error !== undefined) return
      built = true
      const message = nextWarning()
      if (message !== undefined) this.warn(message)
    },
  }
}

function moduleAdvice(specifier: string, importer: string | undefined, appDirectory: string) {
  const name = importer === undefined ? 'This app' : describeSource(importer, appDirectory).path
  return `${name} imports \`${specifier}\`, but NitroUI has no built-in crypto module. We recommend react-native-quick-crypto: ${guide}`
}

function cryptoUsage(program: ESTree.Program) {
  const scopes = new ScopeTracker({ preserveExitedScopes: true })
  // The first walk collects every declaration, so a `var` or function declared later already counts.
  walk(program, { scopeTracker: scopes })
  scopes.freeze()

  const isGlobalObject = (node: ESTree.Node) => {
    const object = withoutTypes(node)
    return object.type === 'Identifier' && (object.name === 'globalThis' || object.name === 'global') && !scopes.isDeclared(object.name)
  }
  const isCrypto = (node: ESTree.Node, parent: ESTree.Node | null) => {
    if (node.type === 'Identifier') return node.name === 'crypto' && isReferenceIdentifier(node, parent) && !scopes.isDeclared('crypto')
    return node.type === 'MemberExpression' && !node.computed && propertyName(node.property) === 'crypto' && isGlobalObject(node.object)
  }

  let read: number | undefined
  let provides = false
  walk(program, {
    scopeTracker: scopes,
    enter(node, parent) {
      // Neither reads the global: `typeof crypto` in a type, and `export { crypto } from './crypto'`.
      if (node.type === 'TSTypeQuery' || (node.type === 'ExportNamedDeclaration' && node.source !== null)) return this.skip()
      if (node.type === 'CallExpression') {
        const [target, key] = node.arguments
        const callee = node.callee
        const definesProperty = callee.type === 'MemberExpression' && !callee.computed && propertyName(callee.property) === 'defineProperty'
        if (definesProperty && target !== undefined && isGlobalObject(target) && key?.type === 'Literal' && key.value === 'crypto') provides = true
      }
      if (!isCrypto(node, parent)) return
      if (parent?.type === 'AssignmentExpression' && parent.left === node) provides = true
      // `typeof crypto` checks for it without needing it.
      else if (parent?.type !== 'UnaryExpression' || parent.operator !== 'typeof') read ??= node.start
    },
  })
  return { read: read, provides: provides }
}

/** A file in the app goes by its path from the app folder, and a package's file by its path from `node_modules`. */
function describeSource(id: string, appDirectory: string) {
  const path = id.split(/[\\/]node_modules[\\/]/).slice(1).pop()
  if (path === undefined) {
    const appPath = relative(appDirectory, id)
    return { name: appPath, path: appPath, packaged: false }
  }
  const packageName = /^(?:@[^\\/]+[\\/])?[^\\/]+/.exec(path)?.[0] ?? path
  return { name: packageName, path: path, packaged: true }
}

function position(code: string, offset: number) {
  const lines = code.slice(0, offset).split('\n')
  const column = (lines.at(-1)?.length ?? 0) + 1
  return `${lines.length}:${column}`
}
