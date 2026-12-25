import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { URL } from 'node:url'
import { build, type OutputChunk, type Plugin, type SourceMap } from 'rolldown'
import { buildOptions, type BuildOptions } from './buildOptions'
import type { BundleOptions } from './bundle'
import { plainExports } from './plainExports'

// nitro-ui-navigation builds on @react-navigation/core, whose navigator contexts must be the same
// instances in the framework and in app code that imports core directly.
const frameworkPackages = /^(?:react|nitro-ui-(?:core|navigation|renderer|runtime)|@react-navigation\/(?:core|routers))(?:\/|$)/

/** Public framework specifiers compiled into an app-independent static framework for OTA builds. */
export const defaultFrameworkSpecifiers = [
  '@react-navigation/core',
  '@react-navigation/routers',
  'nitro-ui-core',
  'nitro-ui-core/url',
  'nitro-ui-navigation',
  'nitro-ui-renderer',
  'nitro-ui-renderer/hybrids',
  'nitro-ui-runtime',
  'nitro-ui-runtime/internal',
  'react',
  'react/compiler-runtime',
  'react/jsx-runtime',
] as const

export interface StaticFrameworkContract {
  frameworkId: string
  specifiers: string[]
}

export interface FullSurfaceFrameworkResult extends StaticFrameworkContract {
  framework: string
}

/** Resolve package imports through the app's dependency graph, including symlinked workspaces. */
function collectFrameworkRoots(roots: Set<string>): Plugin {
  return {
    name: 'nitro-ui-static-framework',
    resolveId: {
      filter: { id: frameworkPackages },
      async handler(source, importer, options) {
        const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
        if (resolved !== null) roots.add(resolved.id)
        return resolved
      },
    },
  }
}

function collectNativeChunks(chunks: Map<string, OutputChunk>, roots: Set<string>): Set<OutputChunk> {
  const native = new Set<OutputChunk>()
  function visit(chunk: OutputChunk): void {
    if (native.has(chunk)) return
    if (chunk.isEntry) throw new Error('The native framework imports the application entry.')
    native.add(chunk)
    for (const id of [...chunk.imports, ...chunk.dynamicImports]) {
      const dependency = chunks.get(id)
      if (dependency === undefined) throw new Error(`The native framework could not resolve chunk ${id}.`)
      visit(dependency)
    }
  }
  for (const chunk of chunks.values()) {
    if (chunk.isEntry) continue
    const hasFrameworkRoot = chunk.moduleIds.some((id) => roots.has(id))
    if (hasFrameworkRoot) visit(chunk)
  }
  return native
}

export interface AppChunkMap {
  /** Zero-based line where the chunk starts in the assembled application script. */
  line: number
  map: SourceMap
}

function chunkFactories(chunks: Pick<OutputChunk, 'fileName' | 'code' | 'map'>[], prefix = '') {
  let code = prefix
  let line = prefix.split('\n').length - 1
  const maps: AppChunkMap[] = []
  for (const [index, chunk] of chunks.entries()) {
    const header = `${index === 0 ? '' : ',\n'}${JSON.stringify(`./${chunk.fileName}`)}: function(require, module, exports) {\n`
    code += header
    line += header.split('\n').length - 1
    if (chunk.map !== null) maps.push({ line: line, map: chunk.map })
    const body = `${chunk.code}\n}`
    code += body
    line += body.split('\n').length - 1
  }
  return { code: code, maps: maps }
}

function resolveInstalledSpecifiers(entry: string, candidates: ReadonlyArray<string>): string[] {
  const baseDirectory = dirname(resolve(entry))
  const installed: string[] = []
  for (const specifier of candidates) {
    try {
      Bun.resolveSync(specifier, baseDirectory)
      installed.push(specifier)
    } catch {
      // Optional framework package or subpath is not installed in this app.
    }
  }
  return installed.sort()
}

function wrapAppChunks(chunks: OutputChunk[], entryChunk: OutputChunk, frameworkId: string) {
  const id = JSON.stringify(frameworkId)
  const entryId = JSON.stringify(`./${entryChunk.fileName}`)
  const hasExports = entryChunk.exports.length > 0
  const assignExports = hasExports ? 'var NitroExample = ' : ''
  const returnExports = hasExports ? 'return ' : ''
  const appFactories = chunkFactories(chunks, `${assignExports}(function () {
  const framework = globalThis.__nitroUIFramework
  if (framework?.id !== ${id}) throw new Error('Rebuild the app and its bytecode with the same native framework.')
  ${returnExports}framework.start({`)
  return {
    appMaps: appFactories.maps,
    app: `${appFactories.code}}, ${entryId})
})()\n`,
  }
}

/**
 * Compiles an app-independent Static Hermes framework exporting the full public surface of every
 * installed framework specifier so OTA app updates can add new React or NitroUI imports without
 * changing `framework.id` or requiring a native store rebuild.
 */
export async function buildFullSurfaceFramework(
  entry: string,
  options: BundleOptions,
  explicitSpecifiers?: ReadonlyArray<string>,
): Promise<FullSurfaceFrameworkResult> {
  const entryPath = resolve(entry)
  const specifiers = explicitSpecifiers === undefined
    ? resolveInstalledSpecifiers(entryPath, defaultFrameworkSpecifiers)
    : [...explicitSpecifiers].sort()
  if (specifiers.length === 0) {
    throw new Error('No framework packages were resolved for the full-surface static framework build.')
  }

  // Keep the re-export getters and their bindings in one chunk.
  // TODO: Remove the synthetic entry once our pinned Rolldown includes the fix for
  // https://github.com/rolldown/rolldown/issues/12399 and the multi-entry getter test passes.
  const surfaceId = '\0nitro-framework-surface'
  const namespaces: Record<string, string> = {}
  const surface = specifiers
    .map((specifier, index) => {
      namespaces[specifier] = `s${index}`
      return `export * as s${index} from ${JSON.stringify(specifier)}`
    })
    .join('\n')
  const resolveSurface: Plugin = {
    name: 'nitro-ui-full-surface-framework',
    async resolveId(source, importer) {
      if (source === surfaceId) return surfaceId
      if (importer !== surfaceId) return null
      // Specifiers resolve from the app's entry, like the app's own imports of them.
      const resolved = await this.resolve(source, entryPath, { skipSelf: true })
      if (resolved === null) throw new Error(`Could not resolve framework specifier ${JSON.stringify(source)} from ${entryPath}.`)
      return resolved
    },
    load(id) {
      return id === surfaceId ? surface : null
    },
  }

  const frameworkOptions: BundleOptions = {
    mode: options.mode ?? 'production',
    platform: options.platform,
    reactCompiler: options.reactCompiler,
    appPlugins: options.appPlugins,
  }
  const baseInput = buildOptions(entryPath, frameworkOptions, false)
  const result = await build({
    ...baseInput,
    // Rolldown's module comments are relative to cwd and contribute to the framework hash.
    cwd: dirname(entryPath),
    input: { framework: surfaceId },
    preserveEntrySignatures: 'strict',
    plugins: [resolveSurface, baseInput.plugins],
    write: false,
    output: {
      format: 'cjs',
      sourcemap: false,
      entryFileNames: '[name].js',
      strictExecutionOrder: true,
      dynamicImportInCjs: false,
      codeSplitting: false,
    },
  })

  const chunks = result.output.filter((output): output is OutputChunk => output.type === 'chunk')
  const [chunk] = chunks
  if (chunks.length !== 1 || chunk === undefined) {
    throw new Error(`The full-surface static framework build emitted ${chunks.length} chunks instead of one.`)
  }
  for (const [specifier, name] of Object.entries(namespaces)) {
    if (!chunk.exports.includes(name)) {
      throw new Error(`The full-surface static framework build did not export ${JSON.stringify(specifier)}.`)
    }
  }
  const nativeChunks = [{ fileName: chunk.fileName, code: plainExports(chunk.fileName, chunk.code, chunk.exports), map: null }]
  const frameworkFactories = chunkFactories(nativeChunks).code
  const loaderURL = new URL('./runtime/staticFramework.js', import.meta.url)
  const loader = await readFile(loaderURL, 'utf8')
  const frameworkCode = `${loader}
const frameworkNamespaces = Object.assign(Object.create(null), ${JSON.stringify(namespaces)})
const requireFrameworkChunk = createChunkLoader({${frameworkFactories}})
function requireFramework(id) {
  const namespace = frameworkNamespaces[id]
  if (namespace === undefined) return requireFrameworkChunk(id)
  return requireFrameworkChunk(${JSON.stringify(`./${chunk.fileName}`)})[namespace]
}
function start(factories, entry) {
  const requireApp = createChunkLoader(factories, requireFramework)
  return requireApp(entry)
}`
  const hash = createHash('sha256')
  hash.update(frameworkCode)
  const frameworkId = hash.digest('hex')
  const id = JSON.stringify(frameworkId)
  return {
    frameworkId: frameworkId,
    specifiers: specifiers,
    framework: `(function () {\n${frameworkCode}\nglobalThis.__nitroUIFramework = { id: ${id}, start: start }\n})()\n`,
  }
}

/**
 * Bundles application code against an existing full-surface static framework contract. Any import
 * of a framework package or subpath outside the contract fails the build instead of duplicating
 * stateful React or NitroUI singletons inside the app bytecode.
 */
export async function bundleAppForStaticFramework(
  entry: string,
  options: BuildOptions,
  contract: StaticFrameworkContract,
  sourceMaps = false,
) {
  const allowed = new Set(contract.specifiers)
  const linkFramework: Plugin = {
    name: 'nitro-ui-link-static-framework',
    resolveId: {
      filter: { id: frameworkPackages },
      handler(source) {
        if (allowed.has(source)) {
          return { id: source, external: true }
        }
        this.error(
          `Framework import ${JSON.stringify(source)} is not exported by the native static framework. Rebuild the native binary with an updated framework surface.`,
        )
      },
    },
  }

  const input = buildOptions(entry, options)
  const result = await build({
    ...input,
    plugins: [linkFramework, input.plugins],
    write: false,
    output: {
      format: 'cjs',
      sourcemap: sourceMaps ? 'hidden' : false,
      entryFileNames: 'app.js',
      chunkFileNames: '[name]-[hash].js',
      strictExecutionOrder: true,
      dynamicImportInCjs: false,
    },
  })

  const appChunks: OutputChunk[] = []
  let entryChunk: OutputChunk | undefined
  for (const output of result.output) {
    if (output.type !== 'chunk') continue
    appChunks.push(output)
    if (output.isEntry) entryChunk = output
  }
  if (entryChunk === undefined) throw new Error('The release bundle is missing its entry chunk.')
  const orderedApp = appChunks.sort((left, right) => left.fileName.localeCompare(right.fileName))
  return wrapAppChunks(orderedApp, entryChunk, contract.frameworkId)
}

export async function splitStaticFramework(
  entry: string,
  options: BundleOptions,
  sourceMaps = false,
  fullSurface = false,
  explicitSpecifiers?: ReadonlyArray<string>,
) {
  if (fullSurface) {
    const frameworkResult = await buildFullSurfaceFramework(entry, options, explicitSpecifiers)
    const appResult = await bundleAppForStaticFramework(
      entry,
      options,
      { frameworkId: frameworkResult.frameworkId, specifiers: frameworkResult.specifiers },
      sourceMaps,
    )
    return {
      appMaps: appResult.appMaps,
      framework: frameworkResult.framework,
      frameworkId: frameworkResult.frameworkId,
      frameworkSpecifiers: frameworkResult.specifiers,
      app: appResult.app,
    }
  }

  const roots = new Set<string>()
  const input = buildOptions(entry, options)
  const collectRoots = collectFrameworkRoots(roots)
  const result = await build({
    ...input,
    plugins: [input.plugins, collectRoots],
    write: false,
    output: {
      format: 'cjs',
      sourcemap: sourceMaps ? 'hidden' : false,
      entryFileNames: 'app.js',
      chunkFileNames: '[name]-[hash].js',
      strictExecutionOrder: true,
      dynamicImportInCjs: false,
      codeSplitting: { groups: [{ name: 'framework', test: (id) => roots.has(id), includeDependenciesRecursively: true }] },
    },
  })

  const chunks = new Map<string, OutputChunk>()
  let entryChunk: OutputChunk | undefined
  for (const output of result.output) {
    if (output.type !== 'chunk') continue
    chunks.set(output.fileName, output)
    if (output.isEntry) entryChunk = output
  }
  if (entryChunk === undefined) throw new Error('The release bundle is missing its entry chunk.')

  const native = collectNativeChunks(chunks, roots)
  const allChunks = Array.from(chunks.values())
  const app = allChunks.filter((chunk) => !native.has(chunk))
  // Application bytecode reads framework exports wherever it renders a component or calls a hook.
  const nativeChunks = Array.from(native, (chunk) => ({ fileName: chunk.fileName, code: plainExports(chunk.fileName, chunk.code, chunk.exports), map: null }))
  const frameworkFactories = chunkFactories(nativeChunks).code
  const loaderURL = new URL('./runtime/staticFramework.js', import.meta.url)
  const loader = await readFile(loaderURL, 'utf8')
  const frameworkCode = `${loader}
const requireFramework = createChunkLoader({${frameworkFactories}})
function start(factories, entry) {
  const requireApp = createChunkLoader(factories, requireFramework)
  return requireApp(entry)
}`
  const hash = createHash('sha256')
  hash.update(frameworkCode)
  const fingerprint = hash.digest('hex')
  const id = JSON.stringify(fingerprint)
  const wrapped = wrapAppChunks(app, entryChunk, fingerprint)
  return {
    appMaps: wrapped.appMaps,
    framework: `(function () {\n${frameworkCode}\nglobalThis.__nitroUIFramework = { id: ${id}, start: start }\n})()\n`,
    frameworkId: fingerprint,
    frameworkSpecifiers: [],
    app: wrapped.app,
  }
}
