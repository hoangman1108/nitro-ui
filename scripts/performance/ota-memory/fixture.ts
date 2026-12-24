import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { applyBsdiffPatch, createBsdiffPatch } from '../../../packages/bundler/src/bsdiff'
import { compilerFlags, sha256Hex } from '../../../packages/bundler/src/release'
import { hermescPath } from '../../../packages/nitro-hermes/src/index'

async function compile(directory: string, value: string) {
  const js = join(directory, 'main.js')
  const hbc = join(directory, 'main.hbc')
  await writeFile(js, `globalThis.fixture = "${value}"`)
  const proc = Bun.spawn([hermescPath, ...compilerFlags, '-emit-binary', '-out', hbc, js], { stderr: 'inherit' })
  const code = await proc.exited
  if (code !== 0) throw new Error(`hermesc exited with ${code}`)
  return readFile(hbc)
}

export async function makeFixture() {
  const root = tmpdir()
  const prefix = join(root, 'ota-memory-')
  const directory = await mkdtemp(prefix)
  try {
    // Half the target string is unchanged. Pseudorandom bytes keep both transfers large after compression.
    const bytes = Buffer.alloc(12 * 1024 * 1024)
    let seed = 42
    for (let i = 0; i < bytes.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      bytes[i] = seed >>> 24
    }
    const value = bytes.toString('base64')
    const prefixValue = value.slice(0, value.length / 2)
    const base = await compile(directory, prefixValue)
    const target = await compile(directory, value)
    const full = gzipSync(target, { level: 9 })
    const patch = createBsdiffPatch(base, target)
    const reconstructed = applyBsdiffPatch(base, patch)
    if (!target.equals(reconstructed)) throw new Error('OTA fixture patch failed round trip')
    const metadata = {
      base: sha256Hex(base), target: sha256Hex(target),
      rawBytes: target.length, gzipBytes: full.length, patchBytes: patch.length,
    }
    return { base: base, full: full, patch: patch, metadata: metadata }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
