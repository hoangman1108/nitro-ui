import { expect, test } from 'bun:test'
import { deflateSync } from 'node:zlib'
import { applyBsdiffPatch, createBsdiffPatch } from '../src/bsdiff'

function makePseudoRandom(length: number, seed: number): Uint8Array {
  const bytes = new Uint8Array(length)
  let state = seed >>> 0
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    bytes[i] = (state >>> 24) & 0xff
  }
  return bytes
}

test('round-trips zlib patches for empty, 1-byte, and identical buffers', () => {
  const pairs: Array<[Uint8Array, Uint8Array]> = [
    [new Uint8Array(0), new Uint8Array(0)],
    [new Uint8Array(0), Buffer.from('hello world')],
    [Buffer.from('hello world'), new Uint8Array(0)],
    [new Uint8Array([42]), new Uint8Array([99])],
    [Buffer.from('identical payload '.repeat(200)), Buffer.from('identical payload '.repeat(200))],
  ]
  for (const [oldData, newData] of pairs) {
    const patch = createBsdiffPatch(oldData, newData)
    const reconstructed = applyBsdiffPatch(oldData, patch)
    const expected = Buffer.from(newData)
    const actual = Buffer.from(reconstructed)
    expect(actual).toEqual(expected)
  }
})

test('produces compact patches for insertions, deletions, and constant offset shifts in binary data', () => {
  const base = makePseudoRandom(65536, 12345)
  const modified = new Uint8Array(base.length + 128)
  // Keep first half, insert 128 bytes in the middle, shift second half and tweak a few bytes.
  modified.set(base.subarray(0, 32768), 0)
  modified.set(makePseudoRandom(128, 999), 32768)
  modified.set(base.subarray(32768), 32768 + 128)
  modified[100] = ((modified[100] ?? 0) + 1) & 0xff
  modified[50000] = ((modified[50000] ?? 0) + 3) & 0xff

  const patch = createBsdiffPatch(base, modified)
  const fullCompressed = deflateSync(modified, { level: 9 })
  expect(patch.byteLength).toBeLessThan(fullCompressed.byteLength / 10)

  const reconstructed = applyBsdiffPatch(base, patch)
  expect(Buffer.from(reconstructed).equals(Buffer.from(modified))).toBe(true)
})

test('is deterministic across repeated calls and rejects corrupt patch headers', () => {
  const base = Buffer.from('abcdef0123456789'.repeat(500))
  const next = Buffer.from('abcdef0123456789'.repeat(250) + 'CHANGED' + 'abcdef0123456789'.repeat(250))
  const first = createBsdiffPatch(base, next)
  const second = createBsdiffPatch(base, next)
  expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true)

  expect(() => applyBsdiffPatch(base, new Uint8Array(10))).toThrow('header is truncated')
  const badMagic = Buffer.from(first)
  badMagic[0] = 0x00
  expect(() => applyBsdiffPatch(base, badMagic)).toThrow('unrecognized magic')
  const unsupported = Buffer.from(first)
  unsupported.writeUInt32LE(0, 28)
  expect(() => applyBsdiffPatch(base, unsupported)).toThrow('Unsupported OTA patch flags')
})
