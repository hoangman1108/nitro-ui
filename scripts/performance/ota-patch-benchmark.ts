#!/usr/bin/env bun
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { spawn } from 'bun'
import type { NativeAsset } from '../../packages/bundler/src/NativeAsset'
import {
  applyBsdiffPatch,
  buildEmbeddedManifest,
  bundleAppForStaticFramework,
  buildFullSurfaceFramework,
  compilerFlags,
  createBsdiffPatch,
  readHermesBytecodeVersion,
  sha256Hex,
} from '../../packages/bundler/src/release'

const root = resolve(import.meta.dir, '../..')
const exampleEntry = join(root, 'apps/example/src/index.tsx')

async function compileHermes(jsCode: string, dir: string, name: string, baseBytecode?: string): Promise<Uint8Array> {
  const { hermescPath } = await import('../../packages/nitro-hermes/src/index')
  const jsPath = join(dir, `${name}.js`)
  const hbcPath = join(dir, `${name}.hbc`)
  await writeFile(jsPath, jsCode)
  const baseFlags = baseBytecode === undefined ? [] : [`-base-bytecode=${baseBytecode}`]
  const proc = spawn([hermescPath, ...compilerFlags, '-emit-binary', ...baseFlags, '-out', hbcPath, jsPath], { cwd: dir })
  const status = await proc.exited
  if (status !== 0) throw new Error(`hermesc exited with status ${status}`)
  return readFile(hbcPath)
}

function formatSavings(patchBytes: number, fullCompressed: number, baselineLabel: string): string {
  const pct = ((1 - patchBytes / fullCompressed) * 100).toFixed(1)
  return `${patchBytes.toLocaleString()} B (${pct}% smaller than full ${baselineLabel})`
}

function verifyPatch(base: Uint8Array, patch: Uint8Array, target: Uint8Array) {
  const reconstructed = applyBsdiffPatch(base, patch)
  const actual = sha256Hex(reconstructed)
  const expected = sha256Hex(target)
  if (actual !== expected) throw new Error(`Patch reconstructed ${actual} instead of ${expected}`)
}

async function main() {
  const workDir = await mkdtemp(join(tmpdir(), 'nitro-ota-patch-bench-'))
  try {
    const framework = await buildFullSurfaceFramework(exampleEntry, { mode: 'production', platform: 'ios' })
    const contract = { frameworkId: framework.frameworkId, specifiers: framework.specifiers }
    const assets: NativeAsset[] = []
    const baseApp = await bundleAppForStaticFramework(exampleEntry, { mode: 'production', platform: 'ios', otaAssets: assets }, contract)

    const r0Hbc = await compileHermes(baseApp.app, workDir, 'r0')
    const r0Path = join(workDir, 'r0.hbc')

    const nitroHermesDir = join(root, 'packages/nitro-hermes')
    const hbcVersion = await readHermesBytecodeVersion(nitroHermesDir)
    const manifest = buildEmbeddedManifest({
      platform: 'ios',
      frameworkId: framework.frameworkId,
      frameworkSpecifiers: framework.specifiers,
      hbcVersion: hbcVersion,
      bytecode: r0Hbc,
      assets: assets,
    })

    // Scenario 1: 1-line string fix in the example app bundle.
    const r1Js = baseApp.app.replace('Open another modal', 'Open another dialog')
    if (r1Js === baseApp.app) throw new Error('The one-line benchmark edit no longer matches the example app.')
    const r1NoBase = await compileHermes(r1Js, workDir, 'r1-nobase')
    const r1WithBase = await compileHermes(r1Js, workDir, 'r1-base', r0Path)

    // Scenario 2: Small feature addition (+40 lines of app logic).
    const featureCode = Array.from(
      { length: 40 },
      (_, idx) => `function __otaBenchFeature${idx}(v){return "feature_${idx}_"+(v+${idx});}`,
    ).join('\n')
    const r2Js = `${featureCode}\n${r1Js}`
    const r2NoBase = await compileHermes(r2Js, workDir, 'r2-nobase')
    const r2WithBase = await compileHermes(r2Js, workDir, 'r2-base', r0Path)

    const r1NoBaseGzip = gzipSync(r1NoBase, { level: 9 }).byteLength
    const r2NoBaseGzip = gzipSync(r2NoBase, { level: 9 }).byteLength
    const r1FullGzip = gzipSync(r1WithBase, { level: 9 }).byteLength
    const r2FullGzip = gzipSync(r2WithBase, { level: 9 }).byteLength

    const r0ToR1NoBase = createBsdiffPatch(r0Hbc, r1NoBase)
    const r0ToR1Base = createBsdiffPatch(r0Hbc, r1WithBase)
    const r0ToR2NoBase = createBsdiffPatch(r0Hbc, r2NoBase)
    const r0ToR2Base = createBsdiffPatch(r0Hbc, r2WithBase)
    const r1ToR2Sibling = createBsdiffPatch(r1WithBase, r2WithBase)

    // Verify all patches reconstruct exact target SHA-256.
    verifyPatch(r0Hbc, r0ToR1NoBase, r1NoBase)
    verifyPatch(r0Hbc, r0ToR1Base, r1WithBase)
    verifyPatch(r0Hbc, r0ToR2NoBase, r2NoBase)
    verifyPatch(r0Hbc, r0ToR2Base, r2WithBase)
    verifyPatch(r1WithBase, r1ToR2Sibling, r2WithBase)

    console.log(`NitroUI OTA Hermes Patch Benchmark (apps/example, HBC v${manifest.hbcVersion})`)
    console.log(`  Embedded R0.hbc: ${r0Hbc.byteLength.toLocaleString()} B raw | ${gzipSync(r0Hbc, { level: 9 }).byteLength.toLocaleString()} B gzip-9`)
    console.log('')
    console.log('1) 1-line string fix (R0 -> R1):')
    console.log(`  Full R1.hbc.gz:                ${r1FullGzip.toLocaleString()} B`)
    console.log(`  bsdiff-zlib (no base):         ${formatSavings(r0ToR1NoBase.byteLength, r1NoBaseGzip, 'gzip-9')}`)
    console.log(`  bsdiff-zlib (-base-bytecode):  ${formatSavings(r0ToR1Base.byteLength, r1FullGzip, 'gzip-9')}`)
    console.log('')
    console.log('2) Feature addition +40 LOC (R0 -> R2):')
    console.log(`  Full R2.hbc.gz:                ${r2FullGzip.toLocaleString()} B`)
    console.log(`  bsdiff-zlib (no base):         ${formatSavings(r0ToR2NoBase.byteLength, r2NoBaseGzip, 'gzip-9')}`)
    console.log(`  bsdiff-zlib (-base-bytecode):  ${formatSavings(r0ToR2Base.byteLength, r2FullGzip, 'gzip-9')}`)
    console.log('')
    console.log('3) Sibling patch (R1 -> R2, both compiled against canonical R0):')
    console.log(`  bsdiff-zlib (R1 -> R2):        ${formatSavings(r1ToR2Sibling.byteLength, r2FullGzip, 'gzip-9')}`)
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}

await main()
