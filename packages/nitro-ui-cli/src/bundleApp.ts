import { rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { bundle } from 'nitro-ui-bundler'
import { bundleRelease, bundleStaticFramework, sha256Hex, type StaticFrameworkReleaseResult } from 'nitro-ui-bundler/release'
import { readAppConfig } from './appConfig'
import { writeChanged } from './files'
import { computeFingerprint, type FingerprintPlatform } from './fingerprint'
import { platformSchema } from './upgrade'
import { updateXcodeSettings, xcodeEnvFile } from './xcodeSettings'

/**
 * The channel a Release build reads updates from: `NITRO_OTA_CHANNEL`, then the app.json
 * `ota.channels` entry for the build configuration, then `production`.
 */
function otaChannel(channels: Record<string, string>, buildConfiguration: string | undefined): string {
  const override = process.env.NITRO_OTA_CHANNEL
  if (override !== undefined && override !== '') return override
  if (buildConfiguration !== undefined) {
    const wanted = buildConfiguration.toLowerCase()
    for (const [name, channel] of Object.entries(channels)) {
      if (name.toLowerCase() === wanted) return channel
    }
  }
  return 'production'
}

async function writeOTAArtifacts(params: {
  root: string
  platform: FingerprintPlatform
  channel: string
  bundleOutput: string
  artifactsDirectory: string
  releaseResult: StaticFrameworkReleaseResult
}): Promise<void> {
  const { root, platform, channel, bundleOutput, artifactsDirectory, releaseResult } = params
  // Each image name hashes its entire family of scales. Font names hash the format and bytes.
  const embeddedAssetNames: string[] = []
  const embeddedSvgHashes: Array<{ name: string; sha256: string }> = []
  for (const asset of releaseResult.embeddedManifest.assets) {
    if (asset.kind === 'vector') {
      embeddedSvgHashes.push({ name: asset.name, sha256: asset.sha256 })
    } else {
      embeddedAssetNames.push(asset.name)
    }
  }
  const report = await computeFingerprint({
    root: root,
    platform: platform,
    frameworkId: releaseResult.frameworkId,
    embeddedSvgHashes: embeddedSvgHashes,
  })
  // The channel is part of the build's identity, so moving between a staging and a production
  // build of the same code clears the OTA store instead of keeping the other channel's release.
  const embeddedBuildId = sha256Hex(`${report.fingerprint}:${releaseResult.launchAssetSha256}:${channel}`)
  const builtAt = new Date().toISOString()
  const identity = {
    ...report,
    embeddedBuildId: embeddedBuildId,
    embeddedAssetNames: embeddedAssetNames,
    embeddedBaseSha256: releaseResult.launchAssetSha256,
    builtAt: builtAt,
    channel: channel,
  }
  const fingerprintPayload = `${JSON.stringify(identity, undefined, 2)}\n`
  const archivePath = join(artifactsDirectory, 'fingerprint.json')
  await writeFile(archivePath, fingerprintPayload)
  // Embed fingerprint.json next to the bundle so the native binary can read its own identity at boot.
  const bundleDir = dirname(bundleOutput)
  const fingerprintPath = join(bundleDir, 'fingerprint.json')
  await writeFile(fingerprintPath, fingerprintPayload)
}

export async function bundleApp(options: {
  root: string
  release: boolean
  output: string | undefined
  entry: string | undefined
  assetCatalog: string | undefined
  androidAssetsDirectory: string | undefined
  staticFrameworkOutput?: string
  sourceMapOutput?: string
  otaArtifactsDirectory?: string
  /** The Android variant being built, which picks its OTA channel. Xcode builds read `CONFIGURATION`. */
  buildConfiguration?: string
  platform: string | undefined
  xcode: boolean
  envFile: string | undefined
}): Promise<void> {
  const { root, release, output, entry, assetCatalog, androidAssetsDirectory, staticFrameworkOutput, sourceMapOutput, otaArtifactsDirectory, xcode, envFile } = options
  const platform = platformSchema.optional().parse(options.platform)
  const config = await readAppConfig(root)
  const entryPath = resolve(root, entry ?? config.entry)
  const { reactCompiler } = config
  const appPlugins = { root: root, entries: config.bundler.plugins }

  if (xcode) {
    const directory = process.env.TARGET_BUILD_DIR
    const resources = process.env.UNLOCALIZED_RESOURCES_FOLDER_PATH
    const derivedFiles = process.env.DERIVED_FILE_DIR
    if (directory === undefined || resources === undefined || derivedFiles === undefined) throw new Error('The --xcode option requires an Xcode build environment.')
    if (staticFrameworkOutput !== undefined) throw new Error('Xcode sets the native framework output in DERIVED_FILE_DIR.')
    if (sourceMapOutput !== undefined) throw new Error('Xcode sets the source map output in DERIVED_FILE_DIR.')
    if (androidAssetsDirectory !== undefined) throw new Error('Select one native asset output: --asset-catalog or --android-assets-dir.')
    const frameworkSource = join(derivedFiles, 'NitroUIFramework.c')
    const assetCatalogPath = join(derivedFiles, 'NitroUIImages.xcassets')
    const selectedEnvFile = envFile ?? xcodeEnvFile(process.env)
    await updateXcodeSettings(root, selectedEnvFile, process.env)
    if (process.env.CONFIGURATION === 'Debug') {
      const destination = join(directory, resources, 'main.js')
      await writeChanged(frameworkSource, '')
      await bundle(entryPath, destination, { assetCatalog: assetCatalogPath, platform: 'ios', reactCompiler: reactCompiler, appPlugins: appPlugins, envFile: selectedEnvFile })
    } else {
      const destination = join(directory, resources, 'main.hbc')
      let otaDir: string | undefined
      if (otaArtifactsDirectory !== undefined) {
        otaDir = resolve(root, otaArtifactsDirectory)
      } else if (config.ota.enabled) {
        otaDir = join(derivedFiles, 'ota')
      }
      const sourceMap = join(derivedFiles, 'main.hbc.map')
      const releaseResult = await bundleStaticFramework(
        entryPath,
        destination,
        frameworkSource,
        assetCatalogPath,
        'ios',
        reactCompiler,
        appPlugins,
        sourceMap,
        selectedEnvFile,
        otaDir,
      )
      if (otaDir !== undefined && releaseResult !== undefined) {
        await writeOTAArtifacts({
          root: root,
          platform: 'ios',
          channel: otaChannel(config.ota.channels, process.env.CONFIGURATION),
          bundleOutput: destination,
          artifactsDirectory: otaDir,
          releaseResult: releaseResult,
        })
      } else {
        const fingerprint = join(directory, resources, 'fingerprint.json')
        await rm(fingerprint, { force: true })
      }
    }
    return
  }

  if (sourceMapOutput !== undefined && (release === false || staticFrameworkOutput === undefined)) throw new Error('--sourcemap-output requires a Release bundle with --static-framework-output.')
  if (output === undefined) throw new Error('Specify --output or --xcode.')
  const destination = resolve(root, output)
  let assetCatalogPath: string | undefined
  if (assetCatalog !== undefined) assetCatalogPath = resolve(root, assetCatalog)
  let androidAssetsPath: string | undefined
  if (androidAssetsDirectory !== undefined) androidAssetsPath = resolve(root, androidAssetsDirectory)
  if (staticFrameworkOutput !== undefined) {
    if (release === false || platform !== 'android' || androidAssetsPath === undefined || assetCatalogPath !== undefined) {
      throw new Error('--static-framework-output requires an Android Release bundle with --android-assets-dir.')
    }
    const frameworkSource = resolve(root, staticFrameworkOutput)
    let otaDir: string | undefined
    if (otaArtifactsDirectory !== undefined) {
      otaDir = resolve(root, otaArtifactsDirectory)
    } else if (config.ota.enabled) {
      const frameworkDir = dirname(frameworkSource)
      otaDir = join(frameworkDir, 'ota')
    }
    let resolvedSourceMapOutput: string | undefined
    if (sourceMapOutput !== undefined) {
      resolvedSourceMapOutput = resolve(root, sourceMapOutput)
    }
    const releaseResult = await bundleStaticFramework(
      entryPath,
      destination,
      frameworkSource,
      androidAssetsPath,
      'android',
      reactCompiler,
      appPlugins,
      resolvedSourceMapOutput,
      envFile,
      otaDir,
    )
    if (otaDir !== undefined && releaseResult !== undefined) {
      await writeOTAArtifacts({
        root: root,
        platform: 'android',
        channel: otaChannel(config.ota.channels, options.buildConfiguration),
        bundleOutput: destination,
        artifactsDirectory: otaDir,
        releaseResult: releaseResult,
      })
    } else {
      const bundleDir = dirname(destination)
      const fingerprint = join(bundleDir, 'fingerprint.json')
      await rm(fingerprint, { force: true })
    }
  } else if (release) {
    await bundleRelease(entryPath, destination, assetCatalogPath, androidAssetsPath, platform, reactCompiler, appPlugins, envFile)
  } else {
    await bundle(entryPath, destination, { assetCatalog: assetCatalogPath, androidAssetsDirectory: androidAssetsPath, platform: platform, reactCompiler: reactCompiler, appPlugins: appPlugins, envFile: envFile })
  }
}
