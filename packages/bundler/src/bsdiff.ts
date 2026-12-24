import { deflateSync, inflateSync } from 'node:zlib'

const PATCH_MAGIC = Buffer.from('NOTAPAT1', 'ascii')
const HEADER_SIZE = 32
const FLAG_ZLIB = 1
const MAX_PATCH_OUTPUT_BYTES = 256 * 1024 * 1024

export const BSDIFF_ZLIB_ALGORITHM = 'bsdiff-zlib' as const

function split(
  suffixes: Int32Array,
  ranks: Int32Array,
  start: number,
  len: number,
  step: number,
): void {
  if (len < 16) {
    for (let k = start; k < start + len; ) {
      let j = 1
      let pivot = ranks[(suffixes[k] ?? 0) + step] ?? -1
      for (let i = 1; k + i < start + len; i++) {
        const value = ranks[(suffixes[k + i] ?? 0) + step] ?? -1
        if (value < pivot) {
          pivot = value
          j = 0
        }
        if (value === pivot) {
          const temp = suffixes[k + j] ?? 0
          suffixes[k + j] = suffixes[k + i] ?? 0
          suffixes[k + i] = temp
          j++
        }
      }
      for (let i = 0; i < j; i++) {
        ranks[suffixes[k + i] ?? 0] = k + j - 1
      }
      if (j === 1) {
        suffixes[k] = -1
      }
      k += j
    }
    return
  }

  const pivot = ranks[(suffixes[start + (len >> 1)] ?? 0) + step] ?? -1
  let jj = 0
  let kk = 0
  for (let i = start; i < start + len; i++) {
    const value = ranks[(suffixes[i] ?? 0) + step] ?? -1
    if (value < pivot) jj++
    if (value === pivot) kk++
  }
  jj += start
  kk += jj

  let i = start
  let j = 0
  let k = 0
  while (i < jj) {
    const value = ranks[(suffixes[i] ?? 0) + step] ?? -1
    if (value < pivot) {
      i++
    } else if (value === pivot) {
      const temp = suffixes[i] ?? 0
      suffixes[i] = suffixes[jj + j] ?? 0
      suffixes[jj + j] = temp
      j++
    } else {
      const temp = suffixes[i] ?? 0
      suffixes[i] = suffixes[kk + k] ?? 0
      suffixes[kk + k] = temp
      k++
    }
  }

  while (jj + j < kk) {
    const value = ranks[(suffixes[jj + j] ?? 0) + step] ?? -1
    if (value === pivot) {
      j++
    } else {
      const temp = suffixes[jj + j] ?? 0
      suffixes[jj + j] = suffixes[kk + k] ?? 0
      suffixes[kk + k] = temp
      k++
    }
  }

  if (jj > start) split(suffixes, ranks, start, jj - start, step)
  for (let idx = 0; idx < kk - jj; idx++) {
    ranks[suffixes[jj + idx] ?? 0] = kk - 1
  }
  if (jj === kk - 1) suffixes[jj] = -1
  if (start + len > kk) split(suffixes, ranks, kk, start + len - kk, step)
}

/** Builds a suffix array over `oldData` using Larsson-Sadakane qsufsort. */
function buildSuffixArray(oldData: Uint8Array): Int32Array {
  const size = oldData.length
  const suffixes = new Int32Array(size + 1)
  const ranks = new Int32Array(size + 1)
  const buckets = new Int32Array(256)

  for (let i = 0; i < size; i++) {
    const byte = oldData[i] ?? 0
    buckets[byte] = (buckets[byte] ?? 0) + 1
  }
  for (let i = 1; i < 256; i++) {
    buckets[i] = (buckets[i] ?? 0) + (buckets[i - 1] ?? 0)
  }
  for (let i = 255; i > 0; i--) {
    buckets[i] = buckets[i - 1] ?? 0
  }
  buckets[0] = 0

  for (let i = 0; i < size; i++) {
    const byte = oldData[i] ?? 0
    const slot = (buckets[byte] ?? 0) + 1
    buckets[byte] = slot
    suffixes[slot] = i
  }
  suffixes[0] = size

  for (let i = 0; i < size; i++) {
    const byte = oldData[i] ?? 0
    ranks[i] = buckets[byte] ?? 0
  }
  ranks[size] = 0

  for (let i = 1; i < 256; i++) {
    if ((buckets[i] ?? 0) === (buckets[i - 1] ?? 0) + 1) {
      suffixes[buckets[i] ?? 0] = -1
    }
  }
  suffixes[0] = -1

  for (let step = 1; (suffixes[0] ?? 0) !== -(size + 1); step += step) {
    let run = 0
    let i = 0
    while (i < size + 1) {
      const value = suffixes[i] ?? 0
      if (value < 0) {
        i -= value
        run += value
      } else {
        if (run !== 0) suffixes[i + run] = run
        const groupEnd = (ranks[value] ?? 0) + 1 - i
        split(suffixes, ranks, i, groupEnd, step)
        i += groupEnd
        run = 0
      }
    }
    if (run !== 0) suffixes[i + run] = run
  }

  for (let i = 0; i < size + 1; i++) {
    suffixes[ranks[i] ?? 0] = i
  }
  return suffixes
}

function matchLength(
  oldData: Uint8Array,
  oldOffset: number,
  newData: Uint8Array,
  newOffset: number,
): number {
  const maxLen = Math.min(oldData.length - oldOffset, newData.length - newOffset)
  let length = 0
  while (length < maxLen && oldData[oldOffset + length] === newData[newOffset + length]) {
    length++
  }
  return length
}

function compareBytes(
  oldData: Uint8Array,
  oldOffset: number,
  newData: Uint8Array,
  newOffset: number,
): number {
  const maxLen = Math.min(oldData.length - oldOffset, newData.length - newOffset)
  for (let i = 0; i < maxLen; i++) {
    const a = oldData[oldOffset + i] ?? 0
    const b = newData[newOffset + i] ?? 0
    if (a !== b) return a - b
  }
  return (oldData.length - oldOffset) - (newData.length - newOffset)
}

function searchSuffix(
  suffixes: Int32Array,
  oldData: Uint8Array,
  newData: Uint8Array,
  newOffset: number,
): { position: number; length: number } {
  let lo = 0
  let hi = oldData.length
  while (hi - lo >= 2) {
    const mid = lo + ((hi - lo) >> 1)
    const suffixPos = suffixes[mid] ?? 0
    if (compareBytes(oldData, suffixPos, newData, newOffset) < 0) {
      lo = mid
    } else {
      hi = mid
    }
  }
  const loPos = suffixes[lo] ?? 0
  const hiPos = suffixes[hi] ?? 0
  const loLen = matchLength(oldData, loPos, newData, newOffset)
  const hiLen = matchLength(oldData, hiPos, newData, newOffset)
  if (loLen > hiLen) return { position: loPos, length: loLen }
  return { position: hiPos, length: hiLen }
}

/**
 * Generates a deterministic `NOTAPAT1` (`bsdiff-zlib`) binary patch transforming `oldData` into `newData`.
 *
 * Wire layout:
 * - 8 bytes ASCII magic: `NOTAPAT1`
 * - uint64le `targetSize`
 * - uint32le `ctrlCompressedSize`
 * - uint32le `diffCompressedSize`
 * - uint32le `extraCompressedSize`
 * - uint32le `flags` (1 = zlib)
 * - Compressed control tuples: `(addLen: uint32le, copyLen: uint32le, seekOffset: int32le)`
 * - Compressed diff residual bytes: `(newByte - oldByte) & 0xff`
 * - Compressed extra literal bytes
 */
export function createBsdiffPatch(
  oldData: Uint8Array,
  newData: Uint8Array,
): Uint8Array {
  const oldSize = oldData.length
  const newSize = newData.length
  if (oldSize > MAX_PATCH_OUTPUT_BYTES || newSize > MAX_PATCH_OUTPUT_BYTES) {
    throw new Error(`OTA patch input exceeds safety limit of ${MAX_PATCH_OUTPUT_BYTES} bytes.`)
  }
  const suffixes = buildSuffixArray(oldData)

  const ctrlRecords: number[] = []
  const diffBytes = new Uint8Array(newSize)
  const extraBytes = new Uint8Array(newSize)
  let diffLength = 0
  let extraLength = 0

  let scan = 0
  let matchLen = 0
  let matchPos = 0
  let lastScan = 0
  let lastPos = 0
  let lastOffset = 0

  while (scan < newSize) {
    let oldScore = 0
    for (let scsc = (scan += matchLen); scan < newSize; scan++) {
      const found = searchSuffix(suffixes, oldData, newData, scan)
      matchPos = found.position
      matchLen = found.length

      for (; scsc < scan + matchLen; scsc++) {
        if (scsc + lastOffset >= 0 && scsc + lastOffset < oldSize && oldData[scsc + lastOffset] === newData[scsc]) {
          oldScore++
        }
      }
      if ((matchLen === oldScore && matchLen !== 0) || matchLen > oldScore + 8) break
      if (scan + lastOffset >= 0 && scan + lastOffset < oldSize && oldData[scan + lastOffset] === newData[scan]) {
        oldScore--
      }
    }

    if (matchLen !== oldScore || scan === newSize) {
      let s = 0
      let sf = 0
      let lenf = 0
      for (let i = 0; lastScan + i < scan && lastPos + i < oldSize; ) {
        if (oldData[lastPos + i] === newData[lastScan + i]) s++
        i++
        if (s * 2 - i > sf * 2 - lenf) {
          sf = s
          lenf = i
        }
      }

      let lenb = 0
      if (scan < newSize) {
        let sb = 0
        let sBack = 0
        for (let i = 1; scan >= lastScan + i && matchPos >= i; i++) {
          if (oldData[matchPos - i] === newData[scan - i]) sBack++
          if (sBack * 2 - i > sb * 2 - lenb) {
            sb = sBack
            lenb = i
          }
        }
      }

      if (lastScan + lenf > scan - lenb) {
        const overlap = lastScan + lenf - (scan - lenb)
        let sOverlap = 0
        let ss = 0
        let lens = 0
        for (let i = 0; i < overlap; i++) {
          if (newData[lastScan + lenf - overlap + i] === oldData[lastPos + lenf - overlap + i]) {
            sOverlap++
          }
          if (newData[scan - lenb + i] === oldData[matchPos - lenb + i]) {
            sOverlap--
          }
          if (sOverlap > ss) {
            ss = sOverlap
            lens = i + 1
          }
        }
        lenf += lens - overlap
        lenb -= lens
      }

      for (let i = 0; i < lenf; i++) {
        diffBytes[diffLength++] = ((newData[lastScan + i] ?? 0) - (oldData[lastPos + i] ?? 0)) & 0xff
      }
      const copyLen = scan - lenb - (lastScan + lenf)
      for (let i = 0; i < copyLen; i++) {
        extraBytes[extraLength++] = newData[lastScan + lenf + i] ?? 0
      }

      const seekOffset = matchPos - lenb - (lastPos + lenf)
      ctrlRecords.push(lenf, copyLen, seekOffset)

      lastScan = scan - lenb
      lastPos = matchPos - lenb
      lastOffset = matchPos - scan
    }
  }

  const ctrlBuffer = Buffer.alloc(ctrlRecords.length * 4)
  for (let i = 0; i < ctrlRecords.length; i += 3) {
    ctrlBuffer.writeUInt32LE(ctrlRecords[i] ?? 0, i * 4)
    ctrlBuffer.writeUInt32LE(ctrlRecords[i + 1] ?? 0, (i + 1) * 4)
    ctrlBuffer.writeInt32LE(ctrlRecords[i + 2] ?? 0, (i + 2) * 4)
  }

  const diff = diffBytes.subarray(0, diffLength)
  const extra = extraBytes.subarray(0, extraLength)
  const ctrlCompressed = deflateSync(ctrlBuffer, { level: 9 })
  const diffCompressed = deflateSync(diff, { level: 9 })
  const extraCompressed = deflateSync(extra, { level: 9 })

  const header = Buffer.alloc(HEADER_SIZE)
  PATCH_MAGIC.copy(header, 0)
  header.writeBigUInt64LE(BigInt(newSize), 8)
  header.writeUInt32LE(ctrlCompressed.byteLength, 16)
  header.writeUInt32LE(diffCompressed.byteLength, 20)
  header.writeUInt32LE(extraCompressed.byteLength, 24)
  header.writeUInt32LE(FLAG_ZLIB, 28)

  return Buffer.concat([header, ctrlCompressed, diffCompressed, extraCompressed])
}

/** Applies a `NOTAPAT1` (`bsdiff-zlib`) binary patch to `oldData` and returns the reconstructed bytes. */
export function applyBsdiffPatch(oldData: Uint8Array, patchData: Uint8Array): Uint8Array {
  if (patchData.byteLength < HEADER_SIZE) {
    throw new Error('Invalid OTA patch: header is truncated.')
  }
  const patchBuffer = Buffer.from(patchData.buffer, patchData.byteOffset, patchData.byteLength)
  if (!patchBuffer.subarray(0, 8).equals(PATCH_MAGIC)) {
    throw new Error('Invalid OTA patch: unrecognized magic header.')
  }
  const targetSizeBig = patchBuffer.readBigUInt64LE(8)
  if (targetSizeBig > BigInt(MAX_PATCH_OUTPUT_BYTES)) {
    throw new Error(`Invalid OTA patch: target size ${targetSizeBig.toString()} exceeds safety limit.`)
  }
  const targetSize = Number(targetSizeBig)
  const ctrlSize = patchBuffer.readUInt32LE(16)
  const diffSize = patchBuffer.readUInt32LE(20)
  const extraSize = patchBuffer.readUInt32LE(24)
  const flags = patchBuffer.readUInt32LE(28)
  if (flags !== FLAG_ZLIB) {
    throw new Error(`Unsupported OTA patch flags: ${flags}.`)
  }
  const expectedLength = HEADER_SIZE + ctrlSize + diffSize + extraSize
  if (patchBuffer.byteLength !== expectedLength) {
    throw new Error(`Invalid OTA patch: expected ${expectedLength} bytes, got ${patchBuffer.byteLength}.`)
  }

  let cursor = HEADER_SIZE
  const ctrlSlice = patchBuffer.subarray(cursor, cursor + ctrlSize)
  cursor += ctrlSize
  const diffSlice = patchBuffer.subarray(cursor, cursor + diffSize)
  cursor += diffSize
  const extraSlice = patchBuffer.subarray(cursor, cursor + extraSize)

  const ctrlRaw = inflateSync(ctrlSlice, { maxOutputLength: MAX_PATCH_OUTPUT_BYTES })
  const diffRaw = inflateSync(diffSlice, { maxOutputLength: MAX_PATCH_OUTPUT_BYTES })
  const extraRaw = inflateSync(extraSlice, { maxOutputLength: MAX_PATCH_OUTPUT_BYTES })

  if (ctrlRaw.byteLength % 12 !== 0) {
    throw new Error('Invalid OTA patch: control stream is not aligned to 12-byte records.')
  }
  if (diffRaw.byteLength > targetSize || extraRaw.byteLength > targetSize) {
    throw new Error('Invalid OTA patch: diff or extra stream exceeds target size.')
  }

  const output = new Uint8Array(targetSize)
  let oldPos = 0
  let newPos = 0
  let diffPos = 0
  let extraPos = 0

  let consecutiveZeroProgress = 0
  for (let offset = 0; offset < ctrlRaw.byteLength; offset += 12) {
    const addLen = ctrlRaw.readUInt32LE(offset)
    const copyLen = ctrlRaw.readUInt32LE(offset + 4)
    const seekOffset = ctrlRaw.readInt32LE(offset + 8)
    if (addLen === 0 && copyLen === 0) {
      consecutiveZeroProgress += 1
      if (seekOffset === 0 || consecutiveZeroProgress > 1) {
        throw new Error('Invalid OTA patch: redundant zero-progress control tuple.')
      }
    } else {
      consecutiveZeroProgress = 0
    }

    if (newPos + addLen > targetSize || diffPos + addLen > diffRaw.byteLength) {
      throw new Error('Invalid OTA patch: diff segment overflows target or diff stream.')
    }
    for (let i = 0; i < addLen; i++) {
      const baseIndex = oldPos + i
      const baseByte = baseIndex >= 0 && baseIndex < oldData.length ? (oldData[baseIndex] ?? 0) : 0
      output[newPos + i] = (baseByte + (diffRaw[diffPos + i] ?? 0)) & 0xff
    }
    newPos += addLen
    oldPos += addLen
    diffPos += addLen

    if (newPos + copyLen > targetSize || extraPos + copyLen > extraRaw.byteLength) {
      throw new Error('Invalid OTA patch: extra segment overflows target or extra stream.')
    }
    output.set(extraRaw.subarray(extraPos, extraPos + copyLen), newPos)
    newPos += copyLen
    extraPos += copyLen
    oldPos += seekOffset
    if (!Number.isSafeInteger(oldPos)) {
      throw new Error('Invalid OTA patch: base cursor overflow.')
    }
  }

  if (newPos !== targetSize || diffPos !== diffRaw.byteLength || extraPos !== extraRaw.byteLength) {
    throw new Error('Invalid OTA patch: output size or stream lengths did not match.')
  }
  return output
}
