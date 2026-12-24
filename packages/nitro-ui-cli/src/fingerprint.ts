import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { spawn } from 'bun'
import { buildFullSurfaceFramework, compilerFlags, readHermesBytecodeVersion, sha256Hex } from 'nitro-ui-bundler/release'
import { z } from 'zod'
import { readAppConfig } from './appConfig'
import { discoverModules } from './nativeModules'
import { nativePackages } from './nativePackages'
import { packageDirectory } from './packageDirectory'

export type FingerprintPlatform = 'ios' | 'android'

export const fingerprintSourceKindSchema = z.enum([
  'config',
  'hermes',
  'framework',
  'native-package',
  'native-module',
  'native-project',
  'svg',
])

export type FingerprintSourceKind = z.infer<typeof fingerprintSourceKindSchema>

export const fingerprintSourceSchema = z.object({
  key: z.string().min(1),
  kind: fingerprintSourceKindSchema,
  hash: z.string().min(1),
})

export type FingerprintSource = z.infer<typeof fingerprintSourceSchema>

export const fingerprintReportSchema = z.object({
  schemaVersion: z.literal(1),
  platform: z.enum(['ios', 'android']),
  fingerprint: z.string().min(1),
  frameworkId: z.string().nullable(),
  hbcVersion: z.number().int(),
  sources: z.array(fingerprintSourceSchema),
})

export type FingerprintReport = z.infer<typeof fingerprintReportSchema>

export interface FingerprintDiff {
  changed: Array<{ key: string; kind: FingerprintSourceKind; before: string; after: string }>
  added: FingerprintSource[]
  removed: FingerprintSource[]
}

const packageVersionSchema = z.object({
  version: z.string().min(1),
})

const embeddedVectorManifestSchema = z.object({
  assets: z.array(
    z.object({
      kind: z.string(),
      name: z.string().optional(),
      sha256: z.string().optional(),
    }),
  ),
})

const ignoredDirectoryNames = new Set([
  '.git',
  '.gradle',
  '.cxx',
  '.kotlin',
  '.build',
  '.nitro',
  '.swiftpm',
  'DerivedData',
  'build',
  'node_modules',
  'xcuserdata',
])

const ignoredFileNames = new Set([
  '.DS_Store',
  'NitroUIFramework.c',
])

const textExtensions = new Set([
  '.c',
  '.cc',
  '.cjs',
  '.cmake',
  '.cpp',
  '.entitlements',
  '.gradle',
  '.cxx',
  '.kotlin',
  '.build',
  '.h',
  '.hpp',
  '.java',
  '.js',
  '.json',
  '.kt',
  '.kts',
  '.m',
  '.mjs',
  '.mm',
  '.pbxproj',
  '.plist',
  '.pro',
  '.resolved',
  '.svg',
  '.swift',
  '.ts',
  '.tsx',
  '.txt',
  '.xcconfig',
  '.xml',
])

function compareStrings(left: string, right: string): number {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function normalizeFileBytes(filePath: string, bytes: Buffer): Uint8Array {
  const extension = extname(filePath).toLowerCase()
  if (!textExtensions.has(extension)) return bytes
  let text = bytes.toString('utf8').replace(/\r\n/g, '\n')
  if (extension === '.pbxproj') {
    text = text.replace(/^(\s*(?:CURRENT_PROJECT_VERSION|MARKETING_VERSION)\s*=\s*)[^;]+;/gm, '$1<normalized>;')
  } else if (extension === '.gradle' || extension === '.kts') {
    // Normalize Android version bumps so binary-compatible release bumps do not alter the fingerprint.
    text = text.replace(/^(\s*versionCode\s*(?:=\s*|\s+))\d+/gm, '$1<normalized>')
    text = text.replace(/^(\s*versionName\s*(?:=\s*|\s+))["'][^"']*["']/gm, '$1"<normalized>"')
  }
  return Buffer.from(text, 'utf8')
}

async function collectFiles(root: string, filter?: (relativePath: string) => boolean): Promise<string[]> {
  if (!existsSync(root)) return []
  const collected: string[] = []
  async function walk(current: string): Promise<void> {
    const entries = await readdir(current, { withFileTypes: true })
    entries.sort((left, right) => compareStrings(left.name, right.name))
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (ignoredDirectoryNames.has(entry.name) || entry.name.endsWith('.xcassets')) continue
        await walk(join(current, entry.name))
      } else if (entry.isFile()) {
        if (ignoredFileNames.has(entry.name)) continue
        const fullPath = join(current, entry.name)
        const rel = relative(root, fullPath).split('\\').join('/')
        if (filter === undefined || filter(rel)) {
          collected.push(rel)
        }
      }
    }
  }
  await walk(root)
  collected.sort(compareStrings)
  return collected
}

async function hashDirectoryPaths(
  baseDirectory: string,
  relativePaths: ReadonlyArray<string>,
  filter?: (relativePath: string) => boolean,
): Promise<string | null> {
  const files: string[] = []
  for (const relPath of relativePaths) {
    const full = join(baseDirectory, relPath)
    if (!existsSync(full)) continue
    const stats = await Bun.file(full).stat()
    if (stats.isFile()) {
      const normalizedRel = relPath.split('\\').join('/')
      if (filter === undefined || filter(normalizedRel)) {
        files.push(normalizedRel)
      }
    } else if (stats.isDirectory()) {
      const normalizedPrefix = relPath.split('\\').join('/')
      const nested = await collectFiles(full, (child) => {
        if (filter === undefined) return true
        return filter(`${normalizedPrefix}/${child}`)
      })
      for (const child of nested) {
        files.push(`${normalizedPrefix}/${child}`)
      }
    }
  }
  const unique = Array.from(new Set(files)).sort(compareStrings)
  if (unique.length === 0) return null
  const hash = createHash('sha256')
  for (const rel of unique) {
    const full = join(baseDirectory, rel)
    const raw = await readFile(full)
    const normalized = normalizeFileBytes(full, raw)
    hash.update(rel)
    hash.update('\0')
    hash.update(normalized)
    hash.update('\0')
  }
  return hash.digest('hex')
}

async function readPackageVersion(packageDir: string): Promise<string> {
  const manifestPath = join(packageDir, 'package.json')
  if (!existsSync(manifestPath)) return 'unknown'
  const parsed: unknown = JSON.parse(await readFile(manifestPath, 'utf8'))
  const result = packageVersionSchema.safeParse(parsed)
  if (result.success) return result.data.version
  return 'unknown'
}

async function readHermescVersion(hermescPath: string): Promise<string> {
  if (!existsSync(hermescPath)) return 'missing'
  const proc = spawn([hermescPath, '--version'], { stdout: 'pipe', stderr: 'pipe' })
  const [stdout, status] = await Promise.all([new Response(proc.stdout).text(), proc.exited])
  if (status !== 0) return 'unknown'
  return stdout.replace(/\r\n/g, '\n').trim()
}

function platformPackageEntries(packageName: string, platform: FingerprintPlatform): string[] {
  if (packageName === 'nitro-hermes') {
    return ['package.json', 'Package.swift', 'Generated', 'Modules', 'hermes/include/hermes/BCGen/HBC/BytecodeVersion.h']
  }
  if (packageName === 'nitro-core') {
    if (platform === 'ios') {
      return ['package.json', 'Package.swift', 'cpp', 'ios', 'apple', 'shared', 'Sources']
    }
    return ['package.json', 'CMakeLists.txt', 'cpp', 'android', 'shared', 'Sources']
  }
  if (platform === 'ios') {
    return ['package.json', 'Package.swift', 'ios', 'cpp', 'Sources', 'Generated', 'include', 'nitrogen/generated/apple', 'nitrogen/generated/shared', 'third-party']
  }
  // Android CMake compiles shared C++ from Sources/ (e.g. MappedFileBuffer, NitroUIURL).
  return ['package.json', 'CMakeLists.txt', 'android', 'cpp', 'Sources', 'Generated', 'include', 'nitrogen/generated/android', 'nitrogen/generated/shared', 'third-party']
}

async function hashIOSProjectFiles(root: string, projectPath: string): Promise<string | null> {
  const projectFull = resolve(root, projectPath)
  const parentDir = resolve(projectFull, '..')
  const files = await collectFiles(parentDir, (rel) => {
    if (rel.startsWith('android/') || rel.startsWith('src/') || rel.startsWith('__tests__/') || rel.startsWith('test-server/')) return false
    const ext = extname(rel).toLowerCase()
    return (
      rel.endsWith('project.pbxproj') ||
      rel.endsWith('Info.plist') ||
      rel.endsWith('Package.resolved') ||
      ext === '.entitlements' ||
      ext === '.swift' ||
      ext === '.m' ||
      ext === '.mm' ||
      ext === '.h' ||
      ext === '.hpp' ||
      ext === '.c' ||
      ext === '.cpp'
    )
  })
  // Also include SwiftPM Package.resolved inside .nitro/app if generated.
  const nitroPackageResolved = join(root, '.nitro/app/Package.resolved')
  const baseHash = await hashDirectoryPaths(parentDir, files)
  if (!existsSync(nitroPackageResolved)) return baseHash
  const resolvedBytes = normalizeFileBytes(nitroPackageResolved, await readFile(nitroPackageResolved))
  const combined = createHash('sha256')
  if (baseHash !== null) {
    combined.update(baseHash)
    combined.update('\0')
  }
  combined.update('.nitro/app/Package.resolved\0')
  combined.update(resolvedBytes)
  return combined.digest('hex')
}

async function hashAndroidProjectFiles(root: string, androidProject: string): Promise<string | null> {
  const androidDir = resolve(root, androidProject)
  const files = await collectFiles(androidDir, (rel) => {
    const ext = extname(rel).toLowerCase()
    return (
      rel === 'build.gradle' ||
      rel === 'build.gradle.kts' ||
      rel === 'settings.gradle' ||
      rel === 'settings.gradle.kts' ||
      rel === 'gradle.properties' ||
      rel.endsWith('/build.gradle') ||
      rel.endsWith('/build.gradle.kts') ||
      rel.endsWith('/proguard-rules.pro') ||
      rel.endsWith('/AndroidManifest.xml') ||
      ext === '.kt' ||
      ext === '.java' ||
      ext === '.c' ||
      ext === '.cpp' ||
      ext === '.h' ||
      ext === '.hpp' ||
      ext === '.cmake' ||
      rel.endsWith('CMakeLists.txt')
    )
  })
  return hashDirectoryPaths(androidDir, files)
}

async function discoverAppSvgs(root: string): Promise<Array<{ name: string; sha256: string }>> {
  const svgFiles = await collectFiles(root, (rel) => {
    if (
      rel.startsWith('android/') ||
      rel.startsWith('ios/') ||
      rel.startsWith('app-icon/') ||
      rel.startsWith('splash/') ||
      rel.startsWith('__tests__/') ||
      rel.startsWith('test/') ||
      rel.startsWith('tests/') ||
      rel.startsWith('test-server/')
    ) {
      return false
    }
    return extname(rel).toLowerCase() === '.svg'
  })
  const entries: Array<{ name: string; sha256: string }> = []
  for (const rel of svgFiles) {
    const data = await readFile(join(root, rel))
    const hash = createHash('sha256')
    hash.update('svg')
    hash.update(data)
    const digest = hash.digest('hex')
    entries.push({ name: `nitro_image_${digest}`, sha256: sha256Hex(data) })
  }
  entries.sort((left, right) => compareStrings(left.name, right.name))
  return entries
}

async function loadEmbeddedSvgHashes(manifestPath: string): Promise<Array<{ name: string; sha256: string }>> {
  const parsed: unknown = JSON.parse(await readFile(manifestPath, 'utf8'))
  const manifest = embeddedVectorManifestSchema.parse(parsed)
  const vectors: Array<{ name: string; sha256: string }> = []
  for (const asset of manifest.assets) {
    if (asset.kind === 'vector' && asset.name !== undefined && asset.sha256 !== undefined) {
      vectors.push({ name: asset.name, sha256: asset.sha256 })
    }
  }
  vectors.sort((left, right) => compareStrings(left.name, right.name))
  return vectors
}

export interface ComputeFingerprintOptions {
  root: string
  platform: FingerprintPlatform
  frameworkId?: string
  embeddedSvgHashes?: ReadonlyArray<{ name: string; sha256: string }>
  embeddedManifestPath?: string
}

export async function computeFingerprint(options: ComputeFingerprintOptions): Promise<FingerprintReport> {
  const { root, platform } = options
  const config = await readAppConfig(root)
  const frameworkDirectory = resolve(import.meta.dir, '..')
  const sources: FingerprintSource[] = []

  // 1. Bundle-shaping app config
  const providerName = config.layoutEngine ?? 'nitro-ui-layout-starlight'
  const configPayload = JSON.stringify({
    platform: platform,
    layoutEngine: providerName,
    reactCompiler: config.reactCompiler,
    bundlerPlugins: config.bundler.plugins,
    otaEnabled: config.ota.enabled,
  })
  sources.push({ key: 'config:app', kind: 'config', hash: sha256Hex(configPayload) })

  // 2. Hermes compiler, HBC bytecode version, compiler flags, and Rolldown version
  const nitroHermesDir = packageDirectory('nitro-hermes', frameworkDirectory)
  const { hermescPath } = await import('nitro-hermes')
  const [hbcVersion, hermescVersion, nitroHermesVersion] = await Promise.all([
    readHermesBytecodeVersion(nitroHermesDir),
    readHermescVersion(hermescPath),
    readPackageVersion(nitroHermesDir),
  ])
  const bundlerDir = packageDirectory('nitro-ui-bundler', frameworkDirectory)
  const rolldownDir = packageDirectory('rolldown', bundlerDir)
  const rolldownVersion = await readPackageVersion(rolldownDir)
  sources.push({
    key: 'hermes:toolchain',
    kind: 'hermes',
    hash: sha256Hex(
      JSON.stringify({
        hbcVersion: hbcVersion,
        hermescVersion: hermescVersion,
        nitroHermesVersion: nitroHermesVersion,
        compilerFlags: compilerFlags,
        rolldownVersion: rolldownVersion,
      }),
    ),
  })

  // 3. Static Hermes framework id (computed directly when OTA full-surface mode is enabled)
  let resolvedFrameworkId: string | null
  if (options.frameworkId !== undefined) {
    resolvedFrameworkId = options.frameworkId
  } else if (config.ota.enabled) {
    const entryPath = resolve(root, config.entry)
    const frameworkResult = await buildFullSurfaceFramework(entryPath, {
      mode: 'production',
      platform: platform,
      reactCompiler: config.reactCompiler,
      appPlugins: { root: root, entries: config.bundler.plugins },
    })
    resolvedFrameworkId = frameworkResult.frameworkId
  } else {
    resolvedFrameworkId = null
  }
  if (resolvedFrameworkId !== null) {
    sources.push({ key: 'framework:static-unit', kind: 'framework', hash: resolvedFrameworkId })
  }

  // 4. Native framework packages (excluding debug-only nitro-ui-dev) + layout provider + nitro-core
  const nitroCoreDir = packageDirectory('nitro-core', frameworkDirectory)
  const nitroCoreDigest = await hashDirectoryPaths(nitroCoreDir, platformPackageEntries('nitro-core', platform))
  if (nitroCoreDigest !== null) {
    sources.push({ key: 'native-package:nitro-core', kind: 'native-package', hash: nitroCoreDigest })
  } else {
    sources.push({
      key: 'native-package:nitro-core',
      kind: 'native-package',
      hash: sha256Hex(await readPackageVersion(nitroCoreDir)),
    })
  }
  for (const pkg of nativePackages) {
    if (pkg.name === 'nitro-ui-dev') continue
    const pkgDir = packageDirectory(pkg.name, frameworkDirectory)
    const digest = await hashDirectoryPaths(pkgDir, platformPackageEntries(pkg.name, platform))
    if (digest !== null) {
      sources.push({ key: `native-package:${pkg.name}`, kind: 'native-package', hash: digest })
    }
  }
  const providerRoot = config.layoutEngine === undefined ? frameworkDirectory : root
  const layoutProviderDir = packageDirectory(providerName, providerRoot)
  const layoutDigest = await hashDirectoryPaths(layoutProviderDir, platformPackageEntries(providerName, platform))
  if (layoutDigest !== null) {
    sources.push({ key: `native-package:${providerName}`, kind: 'native-package', hash: layoutDigest })
  }

  // 5. App-local native Nitro modules (only native files + *.nitro.ts specs, never pure JS/TS helpers)
  const modules = await discoverModules(root, config.modules)
  const sortedModules = [...modules].sort((left, right) => compareStrings(left.name, right.name))
  for (const module of sortedModules) {
    let entries: string[]
    if (platform === 'ios') {
      entries = ['nitro.json', 'package.json', 'Package.swift', 'ios', 'cpp', 'Sources', 'nitrogen/generated/apple', 'nitrogen/generated/shared', 'src']
    } else {
      entries = ['nitro.json', 'package.json', 'android', 'cpp', 'Sources', 'nitrogen/generated/android', 'nitrogen/generated/shared', 'src']
    }
    const digest = await hashDirectoryPaths(module.directory, entries, (rel) => {
      if (rel.startsWith('src/')) {
        return rel.endsWith('.nitro.ts')
      }
      return true
    })
    if (digest !== null) {
      sources.push({ key: `native-module:${module.name}`, kind: 'native-module', hash: digest })
    }
  }

  // 6. Native app project files
  let projectHash: string | null
  if (platform === 'ios') {
    projectHash = await hashIOSProjectFiles(root, config.ios.project)
  } else {
    projectHash = await hashAndroidProjectFiles(root, config.android.project)
  }
  if (projectHash !== null) {
    sources.push({ key: `native-project:${platform}`, kind: 'native-project', hash: projectHash })
  }

  // 7. Embedded SVGs (Decision 2A)
  let svgHashes: ReadonlyArray<{ name: string; sha256: string }>
  if (options.embeddedSvgHashes !== undefined) {
    svgHashes = options.embeddedSvgHashes
  } else if (options.embeddedManifestPath !== undefined) {
    svgHashes = await loadEmbeddedSvgHashes(options.embeddedManifestPath)
  } else {
    svgHashes = await discoverAppSvgs(root)
  }
  const sortedSvgs = [...svgHashes].sort((left, right) => compareStrings(left.name, right.name))
  if (sortedSvgs.length > 0) {
    sources.push({
      key: 'svg:embedded',
      kind: 'svg',
      hash: sha256Hex(JSON.stringify(sortedSvgs)),
    })
  }

  sources.sort((left, right) => compareStrings(left.key, right.key))
  const finalHash = createHash('sha256')
  for (const source of sources) {
    finalHash.update(`${source.key}:${source.kind}:${source.hash}\n`)
  }
  return {
    schemaVersion: 1,
    platform: platform,
    fingerprint: finalHash.digest('hex'),
    frameworkId: resolvedFrameworkId,
    hbcVersion: hbcVersion,
    sources: sources,
  }
}

export function diffFingerprints(previous: FingerprintReport, current: FingerprintReport): FingerprintDiff {
  const previousMap = new Map<string, FingerprintSource>()
  for (const source of previous.sources) previousMap.set(source.key, source)
  const currentMap = new Map<string, FingerprintSource>()
  for (const source of current.sources) currentMap.set(source.key, source)

  const changed: FingerprintDiff['changed'] = []
  const added: FingerprintSource[] = []
  const removed: FingerprintSource[] = []

  for (const [key, currentSource] of currentMap) {
    const previousSource = previousMap.get(key)
    if (previousSource === undefined) {
      added.push(currentSource)
    } else if (previousSource.hash !== currentSource.hash) {
      changed.push({
        key: key,
        kind: currentSource.kind,
        before: previousSource.hash,
        after: currentSource.hash,
      })
    }
  }
  for (const [key, previousSource] of previousMap) {
    if (!currentMap.has(key)) removed.push(previousSource)
  }

  changed.sort((left, right) => compareStrings(left.key, right.key))
  added.sort((left, right) => compareStrings(left.key, right.key))
  removed.sort((left, right) => compareStrings(left.key, right.key))
  return { changed: changed, added: added, removed: removed }
}

export async function runFingerprintCommand(options: {
  root: string
  platform: string | undefined
  explain: boolean
  json: boolean
  comparePath?: string
}): Promise<void> {
  if (options.platform !== undefined && options.platform !== 'ios' && options.platform !== 'android') {
    throw new Error(`Unsupported platform ${JSON.stringify(options.platform)}. Use "ios" or "android".`)
  }
  const platform: FingerprintPlatform = options.platform === 'android' ? 'android' : 'ios'
  let previousReport: FingerprintReport | undefined
  let embeddedManifestPath: string | undefined
  if (options.comparePath !== undefined) {
    const comparePath = resolve(options.root, options.comparePath)
    const raw = await readFile(comparePath, 'utf8')
    const parsed: unknown = JSON.parse(raw)
    const reportSchema = fingerprintReportSchema.extend({ embeddedBuildId: z.string().optional() })
    const previous = reportSchema.parse(parsed)
    previousReport = previous
    // Only the archive records which vectors survived tree shaking, including package imports.
    const directory = dirname(comparePath)
    const manifest = join(directory, 'embedded-manifest.json')
    if (previous.embeddedBuildId !== undefined || existsSync(manifest)) embeddedManifestPath = manifest
  }
  const report = await computeFingerprint({ root: options.root, platform: platform, embeddedManifestPath: embeddedManifestPath })
  if (previousReport !== undefined) {
    const diff = diffFingerprints(previousReport, report)
    if (options.json) {
      console.log(JSON.stringify({ report: report, diff: diff }, undefined, 2))
      return
    }
    console.log(`${platform} fingerprint: ${report.fingerprint}`)
    if (diff.changed.length === 0 && diff.added.length === 0 && diff.removed.length === 0) {
      console.log('No fingerprint differences.')
      return
    }
    for (const item of diff.changed) console.log(`  changed ${item.key}: ${item.before.slice(0, 12)} -> ${item.after.slice(0, 12)}`)
    for (const item of diff.added) console.log(`  added   ${item.key}: ${item.hash.slice(0, 12)}`)
    for (const item of diff.removed) console.log(`  removed ${item.key}: ${item.hash.slice(0, 12)}`)
    return
  }

  if (options.json) {
    console.log(JSON.stringify(report, undefined, 2))
    return
  }
  console.log(`${platform} fingerprint: ${report.fingerprint}`)
  if (options.explain) {
    for (const source of report.sources) {
      console.log(`  ${source.key} (${source.kind}): ${source.hash.slice(0, 12)}`)
    }
  }
}
