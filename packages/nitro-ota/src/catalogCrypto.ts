import { Buffer, createHash, Ed } from 'react-native-quick-crypto'

// Buffer accepts whitespace and ignores invalid characters. Require a canonical
// RFC 4648 encoding, with either alphabet and optional complete padding.
export function decodeBase64(value: string) {
  const urlSafe = /[-_]/.test(value)
  if (urlSafe && /[+/]/.test(value)) return undefined
  const standard = value.replaceAll('-', '+').replaceAll('_', '/')
  if (/[^A-Za-z0-9+/=]/.test(standard)) return undefined
  const bytes = Buffer.from(standard, 'base64')
  const encoded = bytes.toString('base64')
  const expected = standard.endsWith('=') ? encoded : encoded.replace(/=+$/, '')
  if (standard !== expected) return undefined
  return bytes
}

// Raw Ed25519 key import does not reject small-order points. Compare the
// little-endian y coordinate without the x sign bit, as both signs have the same order.
const smallOrderY = new Set([
  '00'.repeat(32),
  '01' + '00'.repeat(31),
  '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05',
  'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a',
])

const highY = 'ff'.repeat(30) + '7f'

function validPublicKey(key: Uint8Array): boolean {
  const y = Buffer.from(key)
  const last = y.readUInt8(31)
  y[31] = last & 0x7f
  const encoded = y.toString('hex')
  if (smallOrderY.has(encoded)) return false
  // y = -1 or a non-canonical encoding at or above 2^255 - 19.
  const first = y.readUInt8(0)
  if (first >= 0xec && encoded.endsWith(highY)) return false
  return true
}

export function verifyCatalogSignature(publicKey: string, payload: string, signature: string): boolean {
  if (publicKey.length < 43 || publicKey.length > 44 || signature.length < 86 || signature.length > 88) return false
  const key = decodeBase64(publicKey)
  if (key === undefined || key.length !== 32 || !validPublicKey(key)) return false
  const bytes = decodeBase64(signature)
  if (bytes === undefined || bytes.length !== 64) return false
  const ed = new Ed('ed25519', {})
  return ed.verifySync(bytes, payload, key)
}

/** Deterministic bucket in [0, 9999] per release and installation. */
export function computeRolloutBucket(releaseId: string, installId: string): number {
  const hash = createHash('sha256')
  hash.update(`${releaseId}:${installId}`)
  const digest = hash.digest('hex')
  const prefix = digest.slice(0, 8)
  const value = Number.parseInt(prefix, 16)
  return value % 10_000
}
