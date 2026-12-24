import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { spawn } from 'bun'
import { applyBsdiffPatch } from '../src/bsdiff'
import type { NativeAsset } from '../src/NativeAsset'
import { bundleOTA } from '../src/otaBundle'
import { buildEmbeddedManifest, readHermesBytecodeVersion, sha256Hex } from '../src/otaManifest'
import { compilerFlags } from '../src/release'
import { splitStaticFramework } from '../src/staticFramework'

const fixtureDir = resolve(import.meta.dir, 'fixtures/staticFramework')

const FONT = Buffer.from('embedded font fixture')

// Minimal valid 1x1 PNG bytes for asset packaging tests.
const PNG_ONE = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
)
const PNG_TWO = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8cfc000000301010018dd8db00000000049454e44ae426082',
  'hex',
)

function largeAppBody(banner: string, extraFn = ''): string {
  const fillers: string[] = []
  for (let i = 0; i < 60; i++) {
    fillers.push(`export function feature_${i}(x: number) { return greet('item_${i}_' + (x + ${i})) }`)
  }
  return `import { greet } from 'nitro-ui-core/fixture'
import logo from './logo.png'
import icon from './icon.svg'
import font from './title.ttf'
export const banner = ${JSON.stringify(banner)}
export const assets = [logo, icon, font]
${fillers.join('\n')}
${extraFn}
`
}

test('bundleOTA compiles against canonical embedded base, packages every font and bitmap, patches sibling releases, and blocks new SVGs', async () => {
  const scratchDir = await mkdtemp(join(fixtureDir, '.ota-e2e-'))
  try {
    const appDir = join(scratchDir, 'app')
    const baseDir = join(scratchDir, 'base')
    const outR1 = join(scratchDir, 'r1')
    const outR2 = join(scratchDir, 'r2')
    const outR3 = join(scratchDir, 'r3')
    await mkdir(appDir, { recursive: true })
    await mkdir(baseDir, { recursive: true })

    const fontPath = join(appDir, 'title.ttf')
    await writeFile(fontPath, FONT)
    await writeFile(join(appDir, 'logo.png'), PNG_ONE)
    await writeFile(join(appDir, 'extra.png'), PNG_TWO)
    await writeFile(join(appDir, 'icon.svg'), '<svg viewBox="0 0 24 24"><rect width="24" height="24"/></svg>')
    await writeFile(join(appDir, 'new-icon.svg'), '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="8"/></svg>')

    // Build archived embedded R0.hbc + embedded-manifest.json
    const entryR0 = join(appDir, 'index.ts')
    await writeFile(entryR0, largeAppBody('Welcome v0'))
    let embeddedAssets: ReadonlyArray<NativeAsset> = []
    const r0Split = await splitStaticFramework(
      entryR0,
      {
        mode: 'production',
        platform: 'ios',
        assetCatalog: join(baseDir, 'Assets.xcassets'),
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
    const proc = spawn([hermescPath, ...compilerFlags, '-emit-binary', '-out', r0Hbc, r0Js], { cwd: baseDir })
    expect(await proc.exited).toBe(0)
    const r0Bytes = await readFile(r0Hbc)
    const nitroHermesDir = dirname(Bun.resolveSync('nitro-hermes/package.json', import.meta.dir))
    const hbcVersion = await readHermesBytecodeVersion(nitroHermesDir)
    const embeddedManifest = buildEmbeddedManifest({
      platform: 'ios',
      frameworkId: r0Split.frameworkId,
      frameworkSpecifiers: r0Split.frameworkSpecifiers,
      hbcVersion: hbcVersion,
      bytecode: r0Bytes,
      assets: embeddedAssets,
    })
    await writeFile(join(baseDir, 'embedded-manifest.json'), `${JSON.stringify(embeddedManifest, undefined, 2)}\n`)

    // OTA R1: 1-line string change, same PNG, font and SVG.
    const envFile = join(appDir, '.env.ota')
    await writeFile(envFile, 'NITRO_PUBLIC_RELEASE=ota-env-fixture')
    const appR1 = largeAppBody('Welcome v1', 'export const release = process.env.NITRO_PUBLIC_RELEASE')
    await writeFile(entryR0, appR1)
    const r1 = await bundleOTA({
      entry: entryR0,
      platform: 'ios',
      baseDirectory: baseDir,
      outputDirectory: outR1,
      envFile: envFile,
      fingerprint: 'fp_test_ios_v1',
      releaseId: 'rel_001',
    })
    expect(r1.manifest.releaseId).toBe('rel_001')
    expect(r1.manifest.fingerprint).toBe('fp_test_ios_v1')
    expect(r1.manifest.launchAsset.encoding).toBe('gzip')
    expect(r1.manifest.launchAsset.sourceURL).toBe('app:///main.hbc')
    expect(r1.sourceMapPath).not.toBeNull()
    expect(r1.sourceMapPath !== null && existsSync(r1.sourceMapPath)).toBe(true)
    expect(r1.reusedAssetCount).toBe(1) // Only the SVG must be present in every eligible binary.
    expect(r1.uploadedAssetCount).toBe(2)
    const bitmap = r1.manifest.assets.find((asset) => asset.kind === 'bitmap')
    const font = r1.manifest.assets.find((asset) => asset.kind === 'font')
    const png = bitmap?.variants['1']
    if (png === undefined || font === undefined) throw new Error('Missing image or font in OTA release.')
    expect(png.embedded).toBe(false)
    expect(font.embedded).toBe(false)
    const bitmapObject = join(outR1, png.objectPath)
    const fontObject = join(outR1, font.objectPath)
    const bitmapBytes = await readFile(bitmapObject)
    const fontBytes = await readFile(fontObject)
    expect(bitmapBytes).toEqual(PNG_ONE)
    expect(fontBytes).toEqual(FONT)
    expect(r1.manifest.launchAsset.patches.length).toBe(1)

    const r0ToR1Patch = r1.manifest.launchAsset.patches[0]
    expect(r0ToR1Patch).toBeDefined()
    if (r0ToR1Patch !== undefined) {
      expect(r0ToR1Patch.algorithm).toBe('bsdiff-zlib')
      expect(r0ToR1Patch.fromSha256).toBe(sha256Hex(r0Bytes))
      expect(r0ToR1Patch.size).toBeLessThan(r1.manifest.launchAsset.compressedSize)
      const patchBytes = await readFile(join(outR1, r0ToR1Patch.objectPath))
      const patched = applyBsdiffPatch(r0Bytes, patchBytes)
      expect(sha256Hex(patched)).toBe(r1.manifest.launchAsset.sha256)
    }

    // OTA R2: new function + new PNG, generating patches from both R0 and R1.
    await writeFile(
      entryR0,
      largeAppBody(
        'Welcome v2',
        `import extra from './extra.png'\nexport function promo() { return [extra, greet('promo')] }`,
      ),
    )
    const r2 = await bundleOTA({
      entry: entryR0,
      platform: 'ios',
      baseDirectory: baseDir,
      outputDirectory: outR2,
      releaseId: 'rel_002',
      previousBundles: [r1.bytecodePath],
    })
    expect(r2.reusedAssetCount).toBe(1)
    expect(r2.uploadedAssetCount).toBe(3) // Both PNGs and the font.
    expect(r2.manifest.launchAsset.patches.length).toBe(2)

    const r1Bytes = await readFile(r1.bytecodePath)
    const hasEnvValue = r1Bytes.includes('ota-env-fixture')
    expect(hasEnvValue).toBe(true)
    const r1Sha = sha256Hex(r1Bytes)
    const siblingPatch = r2.manifest.launchAsset.patches.find((patch) => patch.fromSha256 === r1Sha)
    expect(siblingPatch).toBeDefined()
    if (siblingPatch !== undefined) {
      const siblingBytes = await readFile(join(outR2, siblingPatch.objectPath))
      const reconstructed = applyBsdiffPatch(r1Bytes, siblingBytes)
      expect(sha256Hex(reconstructed)).toBe(r2.manifest.launchAsset.sha256)
    }

    // OTA R3 introduces a new SVG, which requires a new native binary.
    await writeFile(
      entryR0,
      largeAppBody('Welcome v3', `import newIcon from './new-icon.svg'\nexport const addedSvg = newIcon`),
    )
    await expect(
      bundleOTA({
        entry: entryR0,
        platform: 'ios',
        baseDirectory: baseDir,
        outputDirectory: outR3,
        releaseId: 'rel_003',
      }),
    ).rejects.toThrow('OTA updates cannot add or modify SVG assets')

    // OTA R4: adding a @3x variant changes the bitmap's content-derived native asset name,
    // so the unchanged 1x variant MUST NOT be marked embedded (it is missing under the new name).
    const outR4 = join(scratchDir, 'r4')
    await writeFile(join(appDir, 'logo@3x.png'), PNG_TWO)
    await writeFile(entryR0, largeAppBody('Welcome v4'))
    const r4 = await bundleOTA({
      entry: entryR0,
      platform: 'ios',
      baseDirectory: baseDir,
      outputDirectory: outR4,
      releaseId: 'rel_004',
    })
    const logoAsset = r4.manifest.assets.find((asset) => asset.kind === 'bitmap')
    expect(logoAsset).toBeDefined()
    if (logoAsset !== undefined && logoAsset.kind === 'bitmap') {
      expect(logoAsset.variants['1']?.embedded).toBe(false)
      expect(logoAsset.variants['3']?.embedded).toBe(false)
    }
    expect(r4.uploadedAssetCount).toBe(3)
  } finally {
    await rm(scratchDir, { recursive: true, force: true })
  }
})
