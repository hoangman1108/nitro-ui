import { expect, mock, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { spawn } from 'bun'
import {
  buildEmbeddedManifest,
  bundleOTA,
  compilerFlags,
  readHermesBytecodeVersion,
} from 'nitro-ui-bundler/release'
import type { NativeAsset } from '../../bundler/src/NativeAsset'
import { splitStaticFramework } from '../../bundler/src/staticFramework'
import type { OTATelemetryEvent } from '../src/types'
import { createTestCDN, makeSimulatedDevice } from './fixtures'

// Running in host Bun without native NitroModulesProxy installed; the device is simulated below.
mock.module('../src/specs/OTANative.nitro', () => ({ OTANative: {} }))

const { CallstackOTADriver } = await import('../src/callstackDriver')
const { OTAClient } = await import('../src/otaClient')

const fixtureDir = resolve(import.meta.dir, '../../bundler/test/fixtures/staticFramework')
const PNG_ONE = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
)
const PNG_TWO = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8cfc000000301010018dd8db00000000049454e44ae426082',
  'hex',
)

function appSource(label: string, extra = ''): string {
  const fillers = Array.from(
    { length: 50 },
    (_, i) => `export function fn_${i}(n: number) { return greet('f_${i}_' + (n + ${i})) }`,
  ).join('\n')
  return `import { greet } from 'nitro-ui-core/fixture'\nimport logo from './logo.png'\nexport const label = ${JSON.stringify(label)}\nexport const logoAsset = logo\n${fillers}\n${extra}\n`
}

test('a device updates through bundled releases: patch from the embedded build, sibling patch, then back after a revoke', async () => {
  const workDir = await mkdtemp(join(tmpdir(), 'nitro-ota-e2e-'))
  try {
    const nmDir = join(workDir, 'node_modules')
    await mkdir(nmDir, { recursive: true })
    await symlink(fixtureDir, join(nmDir, 'nitro-ui-core'))
    await symlink(resolve(import.meta.dir, '../../nitro-ui-renderer'), join(nmDir, 'nitro-ui-renderer'))
    const appDir = join(workDir, 'app')
    const baseDir = join(workDir, 'base')
    const r1Dir = join(workDir, 'r1')
    const r2Dir = join(workDir, 'r2')
    await mkdir(appDir, { recursive: true })
    await mkdir(baseDir, { recursive: true })
    await writeFile(join(appDir, 'logo.png'), PNG_ONE)
    await writeFile(join(appDir, 'badge.png'), PNG_TWO)

    // 1. Build embedded R0 binary artifacts
    const entryPath = join(appDir, 'index.ts')
    await writeFile(entryPath, appSource('v0'))
    let embeddedAssets: ReadonlyArray<NativeAsset> = []
    const r0Split = await splitStaticFramework(
      entryPath,
      {
        mode: 'production',
        platform: 'ios',
        assetCatalog: join(baseDir, 'Images.xcassets'),
        onAssets: (assets) => {
          embeddedAssets = assets
        },
      },
      false,
      true,
      ['nitro-ui-core/fixture', 'nitro-ui-renderer/hybrids'],
    )
    const r0Js = join(baseDir, 'main.js')
    const r0Hbc = join(baseDir, 'embedded.hbc')
    await writeFile(r0Js, r0Split.app)
    const { hermescPath } = await import('nitro-hermes')
    expect(await spawn([hermescPath, ...compilerFlags, '-emit-binary', '-out', r0Hbc, r0Js]).exited).toBe(0)
    const r0Bytes = await readFile(r0Hbc)
    const hbcVersion = await readHermesBytecodeVersion(dirname(Bun.resolveSync('nitro-hermes/package.json', import.meta.dir)))
    const embeddedManifest = buildEmbeddedManifest({
      platform: 'ios',
      frameworkId: r0Split.frameworkId,
      frameworkSpecifiers: r0Split.frameworkSpecifiers,
      hbcVersion: hbcVersion,
      bytecode: r0Bytes,
      assets: embeddedAssets,
    })
    await writeFile(join(baseDir, 'embedded-manifest.json'), `${JSON.stringify(embeddedManifest, undefined, 2)}\n`)

    // 2. Bundle OTA R1 & R2 (canonical base R0 + sibling patch R1->R2)
    await writeFile(entryPath, appSource('v1'))
    const r1 = await bundleOTA({
      entry: entryPath,
      platform: 'ios',
      baseDirectory: baseDir,
      outputDirectory: r1Dir,
      releaseId: 'rel_100',
    })

    await writeFile(entryPath, appSource('v2', `import badge from './badge.png'\nexport const badgeAsset = badge\n`))
    const r2 = await bundleOTA({
      entry: entryPath,
      platform: 'ios',
      baseDirectory: baseDir,
      outputDirectory: r2Dir,
      releaseId: 'rel_200',
      previousBundles: [r1.bytecodePath],
    })

    // 3. Publish R1 to the channel the device reads.
    const fingerprint = 'fp-ios-e2e'
    const cdn = createTestCDN({ projectId: 'com.callstack.demo', channel: 'staging', fingerprint: fingerprint })
    await cdn.publish(r1Dir, r1.manifest, '2026-02-01T00:00:00.000Z')

    // 4. The device stages R1 with a compact bsdiff patch from its embedded bytecode.
    const device = makeSimulatedDevice(r0Bytes, fingerprint, r0Split.frameworkId)
    device.state.embeddedChannel = 'staging'
    const localAssets = embeddedManifest.assets.filter((asset) => asset.kind !== 'vector')
    device.state.embeddedAssetNames = localAssets.map((asset) => asset.name)
    const events: OTATelemetryEvent[] = []
    const client = new OTAClient()
    client.configure({
      driver: new CallstackOTADriver({
        projectId: 'com.callstack.demo',
        catalogBaseUrl: cdn.baseUrl,
        publicKeys: cdn.publicKeys,
        fetchImpl: cdn.fetch,
        nativeBridge: device.bridge,
      }),
      platform: 'ios',
      fetchImpl: cdn.fetch,
      nativeBridge: device.bridge,
      onEvent: (event) => events.push(event),
    })

    const planR1 = await client.checkForUpdate()
    expect(planR1.kind).toBe('update')
    const installR1 = await client.downloadAndStage(planR1)
    expect(installR1.applied).toBe(true)
    expect(installR1.usedPatch).toBe(true)
    expect(installR1.downloadedBytes).toBeLessThan(r1.manifest.launchAsset.compressedSize)
    expect(Buffer.from(device.objects.get(r1.manifest.launchAsset.sha256) ?? []).equals(await readFile(r1.bytecodePath))).toBe(true)

    device.simulateRebootIntoStaged()
    expect(device.state.activeReleaseId).toBe('rel_100')

    // 5. R2 reaches the device as a sibling patch from R1, with its new badge.png.
    await cdn.publish(r2Dir, r2.manifest, '2026-03-01T00:00:00.000Z')
    const planR2 = await client.checkForUpdate()
    expect(planR2.kind).toBe('update')
    const installR2 = await client.downloadAndStage(planR2)
    expect(installR2.applied).toBe(true)
    expect(installR2.usedPatch).toBe(true)
    expect(Buffer.from(device.objects.get(r2.manifest.launchAsset.sha256) ?? []).equals(await readFile(r2.bytecodePath))).toBe(true)

    device.simulateRebootIntoStaged()
    expect(device.state.activeReleaseId).toBe('rel_200')

    // 6. Revoking R2 sends the device back to R1 right away.
    cdn.revoke('rel_200')
    const revertPlan = await client.checkForUpdate()
    expect(revertPlan.kind).toBe('update')
    if (revertPlan.kind === 'update') {
      expect(revertPlan.releaseId).toBe('rel_100')
      expect(revertPlan.forceUpdate).toBe(true)
    }

    // 7. The client reported each install, which is what a backend counts adoption from.
    const staged = events.filter((event) => event.type === 'staged').map((event) => event.releaseId)
    expect(staged).toEqual(['rel_100', 'rel_200'])
    expect(events.filter((event) => event.type === 'patch_applied')).toHaveLength(2)
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
})
