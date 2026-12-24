import { existsSync } from 'node:fs'
import { appendFile, copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { spawn } from 'bun'
import { SourceMapConsumer, SourceMapGenerator } from 'source-map-js'
import { bundle, type BundleOptions } from './bundle'
import type { BundlePlatform } from './inlinePlatform'
import type { NativeAsset } from './NativeAsset'
import { buildEmbeddedManifest, readHermesBytecodeVersion, type EmbeddedManifest } from './otaManifest'
import type { AppPlugins } from './plugins'
import { splitStaticFramework } from './staticFramework'

export { applyBsdiffPatch, BSDIFF_ZLIB_ALGORITHM, createBsdiffPatch } from './bsdiff'
export { bundleOTA, type BundleOTAOptions, type BundleOTAResult, type OTAPatchAlgorithm, type OTAPatchEntry, type OTAReleaseAssetEntry, type OTAReleaseManifest } from './otaBundle'
export { buildFullSurfaceFramework, bundleAppForStaticFramework, defaultFrameworkSpecifiers, type FullSurfaceFrameworkResult, type StaticFrameworkContract } from './staticFramework'
export { buildEmbeddedManifest, readHermesBytecodeVersion, sha256Hex, toEmbeddedAssetEntries, validateOTAAssetsAgainstEmbedded, type EmbeddedAssetEntry, type EmbeddedAssetVariant, type EmbeddedManifest } from './otaManifest'

export interface StaticFrameworkReleaseResult {
  frameworkId: string
  frameworkSpecifiers: string[]
  hbcVersion: number
  launchAssetSha256: string
  embeddedManifest: EmbeddedManifest
}

/** Static Hermes and Hermes bytecode flags of a Release build. */
export const compilerFlags = ['-O', '-g0', '-Xes6-block-scoping', '-Xasync-generators']

/** Build a single optimized Hermes bytecode bundle with the matching compiler. */
export function bundleRelease(entry: string, file: string, assetCatalog?: string, androidAssetsDirectory?: string, platform?: BundlePlatform, reactCompiler?: boolean, appPlugins?: AppPlugins, envFile?: string) {
  return buildRelease(entry, file, { mode: 'production', assetCatalog: assetCatalog, androidAssetsDirectory: androidAssetsDirectory, platform: platform, reactCompiler: reactCompiler, appPlugins: appPlugins, envFile: envFile })
}

/** Like {@linkcode bundleRelease}, for bundles that need other build options, such as a JSX import source. */
export function bundleReleaseWithOptions(entry: string, file: string, options: Omit<BundleOptions, 'mode'>) {
  return buildRelease(entry, file, { ...options, mode: 'production' })
}

/** Emit application bytecode and its matching native framework for a Release build. */
export async function bundleStaticFramework(
  entry: string,
  file: string,
  frameworkSource: string,
  assetsDirectory: string,
  platform: BundlePlatform = 'ios',
  reactCompiler?: boolean,
  appPlugins?: AppPlugins,
  sourceMapOutput?: string,
  envFile?: string,
  otaArtifactsDirectory?: string,
): Promise<StaticFrameworkReleaseResult | undefined> {
  const assets = platform === 'ios' ? { assetCatalog: assetsDirectory } : { androidAssetsDirectory: assetsDirectory }
  return buildRelease(
    entry,
    file,
    { ...assets, mode: 'production', platform: platform, reactCompiler: reactCompiler, appPlugins: appPlugins, envFile: envFile },
    frameworkSource,
    sourceMapOutput,
    otaArtifactsDirectory,
  )
}

async function compile(compiler: string, flags: string[], directory: string) {
  if (!existsSync(compiler)) throw new Error(`${compiler} does not exist. Reinstall nitro-hermes to restore the matching compiler`)
  const process = spawn([compiler, ...compilerFlags, ...flags], { cwd: directory, stdout: 'inherit', stderr: 'inherit' })
  const status = await process.exited
  if (status !== 0) {
    const name = basename(compiler)
    throw new Error(`${name} exited with status ${status}`)
  }
}

async function buildRelease(
  entry: string,
  file: string,
  options: BundleOptions,
  frameworkSource?: string,
  sourceMapOutput?: string,
  otaArtifactsDirectory?: string,
): Promise<StaticFrameworkReleaseResult | undefined> {
  if (sourceMapOutput !== undefined && (resolve(sourceMapOutput) === resolve(file) || (frameworkSource !== undefined && resolve(sourceMapOutput) === resolve(frameworkSource)))) {
    throw new Error('The source map must have a different output path from the bytecode and native framework.')
  }
  const { hermescPath, shermesPath } = await import('nitro-hermes')
  const parent = dirname(file)
  await mkdir(parent, { recursive: true })
  const prefix = join(parent, '.bundle-')
  const directory = await mkdtemp(prefix)
  try {
    const source = join(directory, 'main.js')
    const bytecode = join(directory, 'main.hbc')
    const unit = join(directory, 'framework.c')
    let appMaps: Awaited<ReturnType<typeof splitStaticFramework>>['appMaps'] = []
    let frameworkId = ''
    let frameworkSpecifiers: string[] = []
    let collectedAssets: ReadonlyArray<NativeAsset> = []
    const bundleOptions = { ...options }
    if (otaArtifactsDirectory !== undefined) {
      bundleOptions.onAssets = (assets) => {
        collectedAssets = assets
        options.onAssets?.(assets)
      }
    }
    if (frameworkSource === undefined) {
      await bundle(entry, source, bundleOptions)
    } else {
      const split = await splitStaticFramework(
        entry,
        bundleOptions,
        sourceMapOutput !== undefined,
        otaArtifactsDirectory !== undefined,
      )
      appMaps = split.appMaps
      frameworkId = split.frameworkId
      frameworkSpecifiers = split.frameworkSpecifiers
      const framework = join(directory, 'framework.js')
      await writeFile(framework, split.framework)
      await writeFile(source, split.app)
      await compile(shermesPath, ['-w', '-emit-c', '-exported-unit=nitro_framework', '-o', 'framework.c', 'framework.js'], directory)
      if (options.platform === 'ios') {
        await appendFile(unit, `
#include <NitroUIRuntimeCxx/StaticFramework.h>

__attribute__((constructor)) static void registerNitroUIFramework(void) {
  NitroUIRegisterStaticFramework(sh_export_nitro_framework);
}
`)
      }
    }

    const mapFlags = sourceMapOutput === undefined ? [] : ['-output-source-map']
    await compile(hermescPath, ['-emit-binary', ...mapFlags, '-out', 'main.hbc', 'main.js'], directory)
    if (sourceMapOutput !== undefined) await composeHermesSourceMap(join(directory, 'main.hbc.map'), appMaps, sourceMapOutput, basename(file))
    if (frameworkSource !== undefined) await publishFrameworkSource(unit, frameworkSource)
    await rename(bytecode, file)

    if (otaArtifactsDirectory === undefined) return undefined
    const bytecodeBytes = await readFile(file)
    const packagePath = Bun.resolveSync('nitro-hermes/package.json', import.meta.dir)
    const nitroHermesPackage = dirname(packagePath)
    const hbcVersion = await readHermesBytecodeVersion(nitroHermesPackage)
    const platform = options.platform ?? 'ios'
    const embeddedManifest = buildEmbeddedManifest({
      platform: platform,
      frameworkId: frameworkId,
      frameworkSpecifiers: frameworkSpecifiers,
      hbcVersion: hbcVersion,
      bytecode: bytecodeBytes,
      assets: collectedAssets,
    })
    await mkdir(otaArtifactsDirectory, { recursive: true })
    const archivePath = join(otaArtifactsDirectory, 'embedded.hbc')
    const manifestPath = join(otaArtifactsDirectory, 'embedded-manifest.json')
    const manifest = JSON.stringify(embeddedManifest, undefined, 2)
    await writeFile(archivePath, bytecodeBytes)
    await writeFile(manifestPath, `${manifest}\n`)
    return {
      frameworkId: frameworkId,
      frameworkSpecifiers: frameworkSpecifiers,
      hbcVersion: hbcVersion,
      launchAssetSha256: embeddedManifest.launchAsset.sha256,
      embeddedManifest: embeddedManifest,
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

// The Xcode script runs on every build. Preserve the C file's timestamp when
// only application code changed, so Clang can reuse the compiled framework.
async function publishFrameworkSource(unit: string, destination: string) {
  if (existsSync(destination)) {
    const current = await readFile(destination)
    const generated = await readFile(unit)
    if (current.equals(generated)) return
  }
  const parent = dirname(destination)
  await mkdir(parent, { recursive: true })
  const prefix = join(parent, '.framework-')
  const directory = await mkdtemp(prefix)
  try {
    const staged = join(directory, 'framework.c')
    await copyFile(unit, staged)
    await rename(staged, destination)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

/**
 * Find the chunk that holds a one-based line of the assembled application script.
 * Chunk start lines are zero-based, so a chunk starting at line `n` owns one-based lines from `n + 1`.
 */
export function chunkAt<Chunk extends { line: number }>(chunks: Chunk[], line: number) {
  return chunks.findLast((chunk) => chunk.line < line)
}

export async function composeHermesSourceMap(
  hermesPath: string,
  appMaps: Awaited<ReturnType<typeof splitStaticFramework>>['appMaps'],
  destination: string,
  file: string,
) {
  const raw = await readFile(hermesPath, 'utf8')
  const metadata: unknown = JSON.parse(raw)
  if (typeof metadata !== 'object' || metadata === null) throw new Error('Invalid Hermes source map.')
  const hermes = new SourceMapConsumer(raw)
  const chunks = appMaps.map((chunk) => ({ line: chunk.line, map: new SourceMapConsumer(chunk.map.toString()) }))
  const result = new SourceMapGenerator({ file: file })
  hermes.eachMapping((mapping) => {
    const generated = { line: mapping.generatedLine, column: mapping.generatedColumn }
    if (mapping.originalLine === null || mapping.originalColumn === null) {
      result.addMapping({ generated: generated })
      return
    }
    const chunk = chunkAt(chunks, mapping.originalLine)
    const original = chunk?.map.originalPositionFor({ line: mapping.originalLine - chunk.line, column: mapping.originalColumn })
    if (original === undefined || original.source === null || original.line === null || original.column === null) {
      result.addMapping({ generated: generated })
      return
    }
    result.addMapping({ generated: generated, source: original.source, original: { line: original.line, column: original.column }, name: original.name })
  })
  for (const chunk of chunks) {
    for (const source of chunk.map.sources) result.setSourceContent(source, chunk.map.sourceContentFor(source, true))
  }
  const offsets = 'x_hermes_function_offsets' in metadata ? metadata.x_hermes_function_offsets : undefined
  const output = { ...result.toJSON(), x_hermes_function_offsets: offsets }
  await mkdir(dirname(destination), { recursive: true })
  await writeFile(destination, JSON.stringify(output))
}
