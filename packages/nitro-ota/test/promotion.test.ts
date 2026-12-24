import { expect, mock, test } from 'bun:test'
import { spawn } from 'bun'
import { compileCore } from './compileCore'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { bundleOTA } from 'nitro-ui-bundler/release'
import { z } from 'zod'
import type { OTANativeBridge } from '../src/types'
import { createTestCDN, makeSimulatedDevice } from './fixtures'

mock.module('../src/specs/OTANative.nitro', () => ({ OTANative: {} }))

const { CallstackOTADriver } = await import('../src/callstackDriver')
const { OTAClient } = await import('../src/otaClient')

const example = resolve(import.meta.dir, '../../../apps/example')
const cli = resolve(import.meta.dir, '../../nitro-ui-cli/src/cli.ts')
const projectId = 'com.callstack.demo'
const stagingSource = `
  import image from '../src/assets/images/landscape.png'
  import font from '../src/assets/fonts/Abel-Regular.ttf'
  console.log(image, font)
`

const identitySchema = z.object({
  embeddedBuildId: z.string(),
  embeddedBaseSha256: z.string(),
  embeddedAssetNames: z.array(z.string()),
  builtAt: z.string(),
  fingerprint: z.string(),
  frameworkId: z.string(),
  hbcVersion: z.number(),
  channel: z.string(),
})

async function buildRelease(root: string, variant: string, source: string) {
  const entry = join(root, 'index.js')
  await writeFile(entry, source)
  const output = join(root, variant, 'main.hbc')
  const bundle = spawn([
    process.execPath, cli, 'bundle', '--platform', 'android', '--release',
    '--build-configuration', variant,
    '--output', output,
    '--static-framework-output', `${variant}/framework.c`,
    '--android-assets-dir', `${variant}/images`,
  ], {
    cwd: root,
    env: { ...process.env, NITRO_OTA_CHANNEL: '' },
    stdout: 'inherit',
    stderr: 'inherit',
  })
  const status = await bundle.exited
  expect(status).toBe(0)
  const reportPath = join(root, variant, 'fingerprint.json')
  const report = Bun.file(reportPath)
  const json: unknown = await report.json()
  const identity = identitySchema.parse(json)
  const bytecode = await readFile(output)
  const device = makeSimulatedDevice(bytecode, identity.fingerprint, identity.frameworkId)
  expect(device.state.embeddedBaseSha256).toBe(identity.embeddedBaseSha256)
  device.state.embeddedBuildId = identity.embeddedBuildId
  device.state.embeddedChannel = identity.channel
  device.state.embeddedAssetNames = identity.embeddedAssetNames
  device.state.embeddedBuiltAt = identity.builtAt
  device.state.hbcVersion = identity.hbcVersion
  return device
}

function clientFor(native: OTANativeBridge, cdn: ReturnType<typeof createTestCDN>) {
  const driver = new CallstackOTADriver({
    projectId: projectId,
    catalogBaseUrl: cdn.baseUrl,
    publicKeys: cdn.publicKeys,
    fetchImpl: cdn.fetch,
    nativeBridge: native,
  })
  const client = new OTAClient()
  client.configure({ driver: driver, platform: 'android', fetchImpl: cdn.fetch, nativeBridge: native })
  return client
}

test('production can load staging-only Android images and fonts after promotion and restart', async () => {
  const prefix = join(example, '.ota-promotion-')
  const root = await mkdtemp(prefix)
  try {
    const config = JSON.stringify({
      name: 'PromotionTest',
      entry: 'index.js',
      ota: { enabled: true, channels: { StagingRelease: 'staging', Release: 'production' } },
    })
    const configPath = join(root, 'app.json')
    await writeFile(configPath, config)
    const packagePath = join(root, 'package.json')
    await writeFile(packagePath, '{}')
    const production = await buildRelease(root, 'Release', `import image from '../src/assets/images/landscape.jpg'; console.log(image)`)
    const staging = await buildRelease(root, 'StagingRelease', stagingSource)
    expect(production.state.embeddedChannel).toBe('production')
    expect(staging.state.embeddedChannel).toBe('staging')
    expect(staging.state.embeddedBuildId).not.toBe(production.state.embeddedBuildId)
    expect(staging.state.fingerprint).toBe(production.state.fingerprint)
    expect(staging.state.embeddedAssetNames).toHaveLength(2)
    expect(production.state.embeddedAssetNames).toHaveLength(1)

    const entry = join(root, 'index.js')
    await writeFile(entry, stagingSource + "\nconsole.log('OTA update')\n")
    const output = join(root, 'update')
    const fingerprint = staging.state.fingerprint
    const release = await bundleOTA({
      entry: entry,
      platform: 'android',
      baseDirectory: join(root, 'StagingRelease/ota'),
      outputDirectory: output,
      fingerprint: fingerprint,
      releaseId: 'promotion',
    })
    const cdn = createTestCDN({ projectId: projectId, channel: 'staging', fingerprint: fingerprint })
    const published = new Date()
    const timestamp = published.toISOString()
    await cdn.publish(output, release.manifest, timestamp)
    const stagingClient = clientFor(staging.bridge, cdn)
    const stagingPlan = await stagingClient.checkForUpdate()
    const staged = await stagingClient.downloadAndStage(stagingPlan)
    expect(staged.applied).toBe(true)
    expect(staged.reusedAssets).toBe(4)

    const productionClient = clientFor(production.bridge, cdn)
    const before = await productionClient.checkForUpdate()
    expect(before.kind).toBe('noop')
    cdn.promote('production')
    const plan = await productionClient.checkForUpdate()
    expect(plan.kind).toBe('update')
    const installed = await productionClient.downloadAndStage(plan)
    expect(installed.applied).toBe(true)
    expect(installed.reusedAssets).toBe(0)
    const state = production.state
    const record = production.releases.get(state.stagedReleaseId)
    if (record === undefined) throw new Error('Production did not stage the promoted release')
    expect(record.releaseId).toBe('promotion')
    expect(record.assets).toHaveLength(4)

    // Resolve through the committed release, so a download without a manifest entry also fails.
    const image = release.manifest.assets.find((asset) => asset.kind === 'bitmap')
    const font = release.manifest.assets.find((asset) => asset.kind === 'font')
    if (image === undefined || font === undefined) throw new Error('Expected both staging assets in the update')
    const expected = [
      { name: font.name, scale: 0, path: 'fonts/Abel-Regular.ttf' },
      { name: image.name, scale: 1, path: 'images/landscape.png' },
      { name: image.name, scale: 2, path: 'images/landscape@2x.png' },
      { name: image.name, scale: 3, path: 'images/landscape@3x.png' },
    ]
    for (const asset of expected) {
      const originalPath = join(example, 'src/assets', asset.path)
      const original = await readFile(originalPath)
      const bytes = new Uint8Array(original)
      const entry = record.assets.find((item) => item.name === asset.name && item.scale === asset.scale)
      if (entry === undefined) throw new Error(`Missing promoted asset ${asset.path}`)
      const downloaded = production.objects.get(entry.sha256)
      expect(downloaded).toEqual(bytes)
    }

    // Exercise the real on-disk store, including manifest reload and native scale selection.
    for (const [hash, data] of production.objects) {
      const path = join(root, hash)
      await writeFile(path, data)
    }
    const binary = join(root, 'test-promotion')
    await compileCore(binary, 'Promotion.cpp')
    const args = [
      binary, root, state.embeddedBuildId, state.embeddedBaseSha256, state.embeddedBuiltAt,
      record.fingerprint, record.frameworkId, String(state.hbcVersion), state.embeddedChannel,
      record.releaseId, record.launchAssetSha256,
    ]
    for (const asset of record.assets) {
      const scale = String(asset.scale)
      args.push(asset.name, asset.kind, scale, asset.sha256)
    }
    const native = spawn(args, { stderr: 'inherit' })
    const code = await native.exited
    expect(code).toBe(0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}, 90_000)
