import { expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { prepareAndroid } from '../src/prepareAndroid'
import { computeFingerprint, diffFingerprints, type FingerprintReport } from '../src/fingerprint'

const exampleRoot = resolve(import.meta.dir, '../../../apps/example')

test('computeFingerprint is deterministic and distinct per platform', async () => {
  const iosFirst = await computeFingerprint({ root: exampleRoot, platform: 'ios' })
  const iosSecond = await computeFingerprint({ root: exampleRoot, platform: 'ios' })
  const android = await computeFingerprint({ root: exampleRoot, platform: 'android' })

  expect(iosFirst.fingerprint).toBe(iosSecond.fingerprint)
  expect(iosFirst.sources).toEqual(iosSecond.sources)
  expect(iosFirst.fingerprint).not.toBe(android.fingerprint)
  expect(iosFirst.hbcVersion).toBe(100)
  expect(android.hbcVersion).toBe(100)

  const iosKeys = iosFirst.sources.map((source) => source.key)
  expect(iosKeys).toContain('config:app')
  expect(iosKeys).toContain('hermes:toolchain')
  expect(iosKeys).toContain('native-package:nitro-ui-runtime')
  expect(iosKeys).toContain('native-project:ios')
  expect(iosKeys).not.toContain('native-package:nitro-ui-dev')

  const androidKeys = android.sources.map((source) => source.key)
  expect(androidKeys).toContain('native-project:android')
}, 30_000)

test('diffFingerprints reports changed, added, and removed sources accurately', () => {
  const before: FingerprintReport = {
    schemaVersion: 1,
    platform: 'ios',
    fingerprint: 'aaa',
    frameworkId: 'fw1',
    hbcVersion: 100,
    sources: [
      { key: 'config:app', kind: 'config', hash: 'h1' },
      { key: 'framework:static-unit', kind: 'framework', hash: 'fw1' },
      { key: 'svg:embedded', kind: 'svg', hash: 'svg1' },
    ],
  }
  const after: FingerprintReport = {
    schemaVersion: 1,
    platform: 'ios',
    fingerprint: 'bbb',
    frameworkId: 'fw2',
    hbcVersion: 100,
    sources: [
      { key: 'config:app', kind: 'config', hash: 'h1' },
      { key: 'framework:static-unit', kind: 'framework', hash: 'fw2' },
      { key: 'native-module:Greeter', kind: 'native-module', hash: 'mod1' },
    ],
  }

  expect(diffFingerprints(before, before)).toEqual({ changed: [], added: [], removed: [] })
  expect(diffFingerprints(before, after)).toEqual({
    changed: [{ key: 'framework:static-unit', kind: 'framework', before: 'fw1', after: 'fw2' }],
    added: [{ key: 'native-module:Greeter', kind: 'native-module', hash: 'mod1' }],
    removed: [{ key: 'svg:embedded', kind: 'svg', hash: 'svg1' }],
  })
})

test('Gradle receives the OTA opt-in and the configured Android project for its native inputs', async () => {
  const prefix = join(tmpdir(), 'nitro-gradle-ota-')
  const root = await mkdtemp(prefix)
  try {
    const framework = resolve(import.meta.dir, '..')
    const android = join(root, 'mobile')
    const layout = join(root, 'layout')
    const metadata = join(root, '.nitro/android/packages.json')
    const file = Bun.file(metadata)
    const shape = z.object({ otaEnabled: z.boolean(), androidProject: z.string() })
    for (const enabled of [true, false]) {
      await prepareAndroid(root, framework, [], layout, undefined, android, enabled)
      const json: unknown = await file.json()
      const inputs = shape.parse(json)
      expect(inputs).toEqual({ otaEnabled: enabled, androidProject: android })
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('fingerprint --compare hashes only the archived vectors, including SVGs imported from packages', async () => {
  const temp = tmpdir()
  const prefix = join(temp, 'nitro-ota-compare-')
  const archive = await mkdtemp(prefix)
  try {
    const vector = { name: 'nitro_image_from_dependency', sha256: 'external-vector-hash' }
    const report = await computeFingerprint({ root: exampleRoot, platform: 'android', embeddedSvgHashes: [vector] })
    const previous = JSON.stringify({ ...report, embeddedBuildId: 'native-build' })
    const manifest = JSON.stringify({ assets: [{ kind: 'vector', ...vector }, { kind: 'font', name: 'title' }] })
    const compare = join(archive, 'fingerprint.json')
    const assets = join(archive, 'embedded-manifest.json')
    await writeFile(compare, previous)
    await writeFile(assets, manifest)
    const cli = join(import.meta.dir, '../src/cli.ts')
    const command = Bun.spawn([process.execPath, cli, 'fingerprint', '--root', exampleRoot, '--platform', 'android', '--compare', compare], {
      stdout: 'pipe', stderr: 'inherit',
    })
    const output = new Response(command.stdout)
    const text = await output.text()
    const status = await command.exited
    expect(status).toBe(0)
    expect(text).toContain('No fingerprint differences.')
  } finally {
    await rm(archive, { recursive: true, force: true })
  }
}, 30_000)
