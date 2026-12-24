import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { spawn } from 'bun'
import { z } from 'zod'
import { applyBsdiffPatch, BSDIFF_ZLIB_ALGORITHM, createBsdiffPatch } from './bsdiff'
import type { BundlePlatform } from './inlinePlatform'
import type { NativeAsset } from './NativeAsset'
import { readHermesBytecodeVersion, sha256Hex, validateOTAAssetsAgainstEmbedded, type EmbeddedManifest } from './otaManifest'
import type { AppPlugins } from './plugins'
import { compilerFlags, composeHermesSourceMap } from './release'
import { bundleAppForStaticFramework } from './staticFramework'

/** NOTAPAT1 with zlib-compressed streams. */
export type OTAPatchAlgorithm = typeof BSDIFF_ZLIB_ALGORITHM

export interface OTAPatchEntry {
  algorithm: OTAPatchAlgorithm
  fromSha256: string
  toSha256: string
  objectPath: string
  size: number
}

export interface OTAReleaseAssetVariant {
  sha256: string
  size: number
  objectPath: string
  embedded: boolean
}

export type OTAReleaseAssetEntry =
  | {
      kind: 'bitmap'
      name: string
      format: 'png' | 'jpg' | 'webp'
      variants: Partial<Record<'1' | '2' | '3', OTAReleaseAssetVariant>>
    }
  | {
      kind: 'font'
      name: string
      format: 'ttf' | 'otf'
      sha256: string
      size: number
      objectPath: string
      embedded: boolean
    }

export interface OTAReleaseManifest {
  schemaVersion: 1
  releaseId: string
  platform: BundlePlatform
  fingerprint?: string
  frameworkId: string
  hbcVersion: number
  embeddedBaseSha256: string
  launchAsset: {
    sha256: string
    rawSize: number
    compressedSize: number
    encoding: 'gzip'
    objectPath: string
    sourceURL: 'app:///main.hbc'
    patches: OTAPatchEntry[]
  }
  assets: OTAReleaseAssetEntry[]
}

export interface BundleOTAOptions {
  /** Application entry file path. */
  entry: string
  /** Optional environment file used for the app bundle. */
  envFile?: string
  /** Target platform (`ios` or `android`). */
  platform: BundlePlatform
  /** Directory containing archived `embedded-manifest.json` and `embedded.hbc` from the native build. */
  baseDirectory: string
  /** Directory where content-addressed objects, patches, `release-manifest.json`, `main.hbc`, and `main.hbc.map` are written. */
  outputDirectory: string
  /** Verified binary fingerprint for the target native build, recorded in `release-manifest.json`. */
  fingerprint?: string
  /** Unique release identifier (defaults to `ota-<short-sha256>`). */
  releaseId?: string
  /** Optional paths to previous `.hbc` releases on this fingerprint to generate sibling patches from. */
  previousBundles?: ReadonlyArray<string>
  /** Runs the React Compiler on the app's own code. Defaults to true. */
  reactCompiler?: boolean
  /** The app's own bundler plugins. */
  appPlugins?: AppPlugins
  /** Emit a composed `main.hbc.map` alongside `main.hbc`. Defaults to true. */
  sourceMap?: boolean
  /** Maximum ratio of patch size to compressed full bundle size to advertise a patch. Defaults to 0.75. */
  maxPatchRatio?: number
}

export interface BundleOTAResult {
  manifest: OTAReleaseManifest
  bytecodePath: string
  sourceMapPath: string | null
  manifestPath: string
  reusedAssetCount: number
  uploadedAssetCount: number
}

const embeddedVariantSchema = z.object({
  sha256: z.string().min(1),
  size: z.number().int().nonnegative(),
})

const embeddedAssetSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('vector'),
    name: z.string().min(1),
    sha256: z.string().min(1),
    size: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal('font'),
    name: z.string().min(1),
    format: z.enum(['ttf', 'otf']),
    sha256: z.string().min(1),
    size: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal('bitmap'),
    name: z.string().min(1),
    format: z.enum(['png', 'jpg', 'webp']),
    variants: z.partialRecord(z.enum(['1', '2', '3']), embeddedVariantSchema),
  }),
])

const embeddedManifestSchema = z.object({
  schemaVersion: z.literal(1),
  platform: z.enum(['ios', 'android']),
  frameworkId: z.string().min(1),
  frameworkSpecifiers: z.array(z.string().min(1)),
  hbcVersion: z.number().int().positive(),
  launchAsset: z.object({
    sha256: z.string().min(1),
    size: z.number().int().nonnegative(),
  }),
  assets: z.array(embeddedAssetSchema),
})

function compareStrings(left: string, right: string): number {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function parseEmbeddedManifest(raw: unknown): EmbeddedManifest {
  return embeddedManifestSchema.parse(raw)
}

async function runHermesc(compiler: string, flags: string[], directory: string): Promise<void> {
  if (!existsSync(compiler)) {
    throw new Error(`${compiler} does not exist. Reinstall nitro-hermes to restore the matching compiler.`)
  }
  const proc = spawn([compiler, ...compilerFlags, ...flags], { cwd: directory, stdout: 'inherit', stderr: 'inherit' })
  const status = await proc.exited
  if (status !== 0) {
    throw new Error(`${basename(compiler)} exited with status ${status}`)
  }
}

// Binaries with the same fingerprint can contain different images and fonts.
// The receiving binary decides which objects it already has.
async function writeAssetObject(outputDirectory: string, data: Buffer): Promise<OTAReleaseAssetVariant> {
  const sha256 = sha256Hex(data)
  const objectPath = `objects/${sha256}`
  const absolutePath = join(outputDirectory, objectPath)
  await writeFile(absolutePath, data)
  return { sha256: sha256, size: data.byteLength, objectPath: objectPath, embedded: false }
}

/**
 * Compiles an OTA release against an archived native build:
 * - Verifies pinned Hermes bytecode version matches `embedded-manifest.json`
 * - Links app JS against the native binary's exact full-surface static framework contract
 * - Rejects new or modified `.svg` assets
 * - Compiles `main.hbc` once with `hermesc -base-bytecode=<embedded.hbc>` for a single canonical hash
 * - Composes `main.hbc.map` for canonical `app:///main.hbc`
 * - Generates and round-trip verifies `bsdiff-zlib` patches from `embedded.hbc` and previous releases
 * - Writes content-addressed objects for every font and bitmap variant
 */
export async function bundleOTA(options: BundleOTAOptions): Promise<BundleOTAResult> {
  const baseDirectory = resolve(options.baseDirectory)
  const outputDirectory = resolve(options.outputDirectory)
  const embeddedManifestPath = join(baseDirectory, 'embedded-manifest.json')
  const embeddedBytecodePath = join(baseDirectory, 'embedded.hbc')
  if (!existsSync(embeddedManifestPath) || !existsSync(embeddedBytecodePath)) {
    throw new Error(`Missing embedded-manifest.json or embedded.hbc in ${baseDirectory}. Build the native binary with OTA artifacts enabled first.`)
  }

  const text = await readFile(embeddedManifestPath, 'utf8')
  const parsed: unknown = JSON.parse(text)
  const embeddedManifest = parseEmbeddedManifest(parsed)
  if (embeddedManifest.platform !== options.platform) {
    throw new Error(`Platform mismatch: embedded manifest is for ${embeddedManifest.platform}, but OTA target is ${options.platform}.`)
  }
  if (embeddedManifest.frameworkSpecifiers.length === 0) {
    throw new Error('The archived native build was not compiled with full-surface static framework mode (`ota.enabled: true`).')
  }

  const requireFromHere = createRequire(import.meta.url)
  const nitroHermesDir = dirname(requireFromHere.resolve('nitro-hermes/package.json'))
  const currentHbcVersion = await readHermesBytecodeVersion(nitroHermesDir)
  if (currentHbcVersion !== embeddedManifest.hbcVersion) {
    throw new Error(
      `Hermes bytecode version mismatch: current nitro-hermes emits HBC v${currentHbcVersion}, but embedded-manifest.json expects v${embeddedManifest.hbcVersion}.`,
    )
  }

  const embeddedBytes = await readFile(embeddedBytecodePath)
  const embeddedSha256 = sha256Hex(embeddedBytes)
  if (embeddedSha256 !== embeddedManifest.launchAsset.sha256) {
    throw new Error(`Archived embedded.hbc SHA-256 (${embeddedSha256}) does not match embedded-manifest.json (${embeddedManifest.launchAsset.sha256}).`)
  }

  const collectedAssets: NativeAsset[] = []
  const emitSourceMap = options.sourceMap !== false
  const appResult = await bundleAppForStaticFramework(
    resolve(options.entry),
    {
      mode: 'production',
      platform: options.platform,
      reactCompiler: options.reactCompiler,
      appPlugins: options.appPlugins,
      envFile: options.envFile,
      otaAssets: collectedAssets,
    },
    { frameworkId: embeddedManifest.frameworkId, specifiers: embeddedManifest.frameworkSpecifiers },
    emitSourceMap,
  )

  validateOTAAssetsAgainstEmbedded(collectedAssets, embeddedManifest)

  await mkdir(outputDirectory, { recursive: true })
  const objectsDir = join(outputDirectory, 'objects')
  const patchesDir = join(outputDirectory, 'patches')
  await mkdir(objectsDir, { recursive: true })
  await mkdir(patchesDir, { recursive: true })

  const { hermescPath } = await import('nitro-hermes')
  const workDir = await mkdtemp(join(outputDirectory, '.ota-bundle-'))
  try {
    const sourcePath = join(workDir, 'main.js')
    const rawHbcPath = join(workDir, 'main.hbc')
    await writeFile(sourcePath, appResult.app)
    const mapFlags = emitSourceMap ? ['-output-source-map'] : []
    await runHermesc(
      hermescPath,
      ['-emit-binary', `-base-bytecode=${embeddedBytecodePath}`, ...mapFlags, '-out', 'main.hbc', 'main.js'],
      workDir,
    )

    const bytecodeBytes = await readFile(rawHbcPath)
    const targetSha256 = sha256Hex(bytecodeBytes)
    const bytecodePath = join(outputDirectory, 'main.hbc')
    await writeFile(bytecodePath, bytecodeBytes)

    let sourceMapPath: string | null = null
    if (emitSourceMap) {
      sourceMapPath = join(outputDirectory, 'main.hbc.map')
      await composeHermesSourceMap(join(workDir, 'main.hbc.map'), appResult.appMaps, sourceMapPath, 'main.hbc')
    }

    const compressedLaunch = gzipSync(bytecodeBytes, { level: 9 })
    const launchObjectPath = `objects/${targetSha256}.gz`
    await writeFile(join(outputDirectory, launchObjectPath), compressedLaunch)

    // Collect deduplicated candidate patch bases: embedded R0 + supplied previous releases.
    const patchBases = new Map<string, Uint8Array>()
    if (embeddedSha256 !== targetSha256) {
      patchBases.set(embeddedSha256, embeddedBytes)
    }
    for (const previousPath of options.previousBundles ?? []) {
      const previousBytes = await readFile(resolve(previousPath))
      const previousSha256 = sha256Hex(previousBytes)
      if (previousSha256 !== targetSha256 && !patchBases.has(previousSha256)) {
        patchBases.set(previousSha256, previousBytes)
      }
    }

    const maxPatchRatio = options.maxPatchRatio ?? 0.75
    const maxPatchBytes = Math.floor(compressedLaunch.byteLength * maxPatchRatio)
    const patches: OTAPatchEntry[] = []
    for (const [fromSha256, baseBytes] of [...patchBases.entries()].sort((a, b) => compareStrings(a[0], b[0]))) {
      const patchBytes = createBsdiffPatch(baseBytes, bytecodeBytes)
      // Always verify round-trip integrity before publishing any patch.
      const reconstructed = applyBsdiffPatch(baseBytes, patchBytes)
      if (sha256Hex(reconstructed) !== targetSha256) {
        throw new Error(`Patch verification failed for base ${fromSha256} -> ${targetSha256}.`)
      }
      if (patchBytes.byteLength < maxPatchBytes) {
        const objectPath = `patches/${fromSha256}_${targetSha256}.notapat1`
        await writeFile(join(outputDirectory, objectPath), patchBytes)
        patches.push({
          algorithm: BSDIFF_ZLIB_ALGORITHM,
          fromSha256: fromSha256,
          toSha256: targetSha256,
          objectPath: objectPath,
          size: patchBytes.byteLength,
        })
      }
    }

    const releaseAssets: OTAReleaseAssetEntry[] = []
    let reusedAssetCount = 0
    let uploadedAssetCount = 0

    for (const asset of [...collectedAssets].sort((a, b) => compareStrings(a.name, b.name))) {
      if (asset.kind === 'vector') {
        // Verified present in embedded binary above; nothing to upload.
        reusedAssetCount += 1
        continue
      }
      if (asset.kind === 'font') {
        const object = await writeAssetObject(outputDirectory, asset.data)
        releaseAssets.push({ kind: 'font', name: asset.name, format: asset.format, ...object })
        uploadedAssetCount += 1
        continue
      }
      const variants: Partial<Record<'1' | '2' | '3', OTAReleaseAssetVariant>> = {}
      for (const variant of [...asset.variants].sort((a, b) => a.scale - b.scale)) {
        variants[variant.scale] = await writeAssetObject(outputDirectory, variant.data)
        uploadedAssetCount += 1
      }
      releaseAssets.push({
        kind: 'bitmap',
        name: asset.name,
        format: asset.format,
        variants: variants,
      })
    }

    const manifest: OTAReleaseManifest = {
      schemaVersion: 1,
      releaseId: options.releaseId ?? `ota-${targetSha256.slice(0, 12)}`,
      platform: options.platform,
      ...(options.fingerprint !== undefined ? { fingerprint: options.fingerprint } : {}),
      frameworkId: embeddedManifest.frameworkId,
      hbcVersion: embeddedManifest.hbcVersion,
      embeddedBaseSha256: embeddedSha256,
      launchAsset: {
        sha256: targetSha256,
        rawSize: bytecodeBytes.byteLength,
        compressedSize: compressedLaunch.byteLength,
        encoding: 'gzip',
        objectPath: launchObjectPath,
        sourceURL: 'app:///main.hbc',
        patches: patches,
      },
      assets: releaseAssets,
    }
    const manifestPath = join(outputDirectory, 'release-manifest.json')
    await writeFile(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`)

    return {
      manifest: manifest,
      bytecodePath: bytecodePath,
      sourceMapPath: sourceMapPath,
      manifestPath: manifestPath,
      reusedAssetCount: reusedAssetCount,
      uploadedAssetCount: uploadedAssetCount,
    }
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}
