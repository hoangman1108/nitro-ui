import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { buildFullSurfaceFramework, bundleOTA } from 'nitro-ui-bundler/release'
import { z } from 'zod'
import { readAppConfig } from './appConfig'
import { computeFingerprint, diffFingerprints, fingerprintReportSchema } from './fingerprint'
import { platformSchema } from './upgrade'

const embeddedFrameworkHeaderSchema = z.object({
  frameworkId: z.string().min(1),
  frameworkSpecifiers: z.array(z.string().min(1)),
})

export async function runBundleOTACommand(options: {
  root: string
  envFile?: string
  platform: string | undefined
  entry: string | undefined
  baseDirectory: string | undefined
  outputDirectory: string | undefined
  releaseId: string | undefined
  previousBundles: ReadonlyArray<string>
  noSourceMap: boolean
  json: boolean
}): Promise<void> {
  const platform = platformSchema.parse(options.platform)
  if (options.baseDirectory === undefined) {
    throw new Error('Specify --base-dir pointing to the archived native build artifacts (fingerprint.json, embedded.hbc and embedded-manifest.json).')
  }
  if (options.outputDirectory === undefined) {
    throw new Error('Specify --output-dir for the generated OTA release artifacts.')
  }
  const baseDirectory = resolve(options.root, options.baseDirectory)
  for (const artifact of ['fingerprint.json', 'embedded-manifest.json', 'embedded.hbc']) {
    const path = join(baseDirectory, artifact)
    if (!existsSync(path)) {
      throw new Error(`Incomplete OTA archive: missing ${artifact} in ${baseDirectory}. Use all three files from the same native build.`)
    }
  }

  const fingerprintPath = join(baseDirectory, 'fingerprint.json')
  const fingerprintText = await readFile(fingerprintPath, 'utf8')
  const fingerprint: unknown = JSON.parse(fingerprintText)
  const baseReport = fingerprintReportSchema.parse(fingerprint)
  if (baseReport.platform !== platform) {
    throw new Error(`Fingerprint platform mismatch: ${fingerprintPath} is for ${baseReport.platform}, not ${platform}.`)
  }
  const embeddedManifestPath = join(baseDirectory, 'embedded-manifest.json')
  const manifestText = await readFile(embeddedManifestPath, 'utf8')
  const manifest: unknown = JSON.parse(manifestText)
  const manifestHeader = embeddedFrameworkHeaderSchema.parse(manifest)
  if (baseReport.frameworkId !== manifestHeader.frameworkId) {
    throw new Error('The framework IDs in fingerprint.json and embedded-manifest.json must match.')
  }

  const config = await readAppConfig(options.root)
  const entryPath = resolve(options.root, options.entry ?? config.entry)
  const currentFramework = await buildFullSurfaceFramework(
    entryPath,
    {
      mode: 'production',
      platform: platform,
      reactCompiler: config.reactCompiler,
      appPlugins: { root: options.root, entries: config.bundler.plugins },
    },
    manifestHeader.frameworkSpecifiers,
  )
  if (currentFramework.frameworkId !== manifestHeader.frameworkId) {
    throw new Error(
      `Static framework mismatch: current workspace frameworkId (${currentFramework.frameworkId}) does not match archived binary (${manifestHeader.frameworkId}). Ship a new native binary instead of an OTA update.`,
    )
  }

  const currentReport = await computeFingerprint({
    root: options.root,
    platform: platform,
    frameworkId: currentFramework.frameworkId,
    embeddedManifestPath: embeddedManifestPath,
  })
  if (currentReport.fingerprint !== baseReport.fingerprint) {
    const diff = diffFingerprints(baseReport, currentReport)
    const changedKeys = [
      ...diff.changed.map((item) => `changed:${item.key}`),
      ...diff.added.map((item) => `added:${item.key}`),
      ...diff.removed.map((item) => `removed:${item.key}`),
    ]
    throw new Error(
      `Native fingerprint mismatch (${currentReport.fingerprint} != ${baseReport.fingerprint}). Changed inputs: ${changedKeys.join(', ')}. Ship a new native binary.`,
    )
  }

  const result = await bundleOTA({
    envFile: options.envFile,
    entry: entryPath,
    platform: platform,
    baseDirectory: baseDirectory,
    outputDirectory: resolve(options.root, options.outputDirectory),
    fingerprint: baseReport.fingerprint,
    releaseId: options.releaseId,
    previousBundles: options.previousBundles.map((file) => resolve(options.root, file)),
    reactCompiler: config.reactCompiler,
    appPlugins: { root: options.root, entries: config.bundler.plugins },
    sourceMap: !options.noSourceMap,
  })

  if (options.json) {
    console.log(JSON.stringify(result, undefined, 2))
    return
  }

  const { launchAsset } = result.manifest
  console.log(`Bundled OTA release ${result.manifest.releaseId} (${platform})`)
  console.log(
    `  launchAsset: ${launchAsset.rawSize} B raw -> ${launchAsset.compressedSize} B ${launchAsset.encoding} (${launchAsset.sha256.slice(0, 12)})`,
  )
  for (const patch of launchAsset.patches) {
    const savings = Math.round((1 - patch.size / launchAsset.compressedSize) * 100)
    console.log(
      `  patch (${patch.algorithm}) from ${patch.fromSha256.slice(0, 12)}: ${patch.size} B (${savings}% smaller than full ${launchAsset.encoding})`,
    )
  }
  console.log(`  assets: ${result.reusedAssetCount} embedded vectors, ${result.uploadedAssetCount} packaged font and bitmap objects`)
}
