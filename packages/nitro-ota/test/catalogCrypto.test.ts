import './hostCrypto'
import { expect, test } from 'bun:test'
import { emptyKey, emptySignature, identityKey, identitySignature, key, rolloutBucket, signature } from './catalogVectors'

const { computeRolloutBucket, decodeBase64, verifyCatalogSignature } = await import('../src/catalogCrypto')

test('RFC 8032 vectors and byte-exact catalog verification', () => {
  const empty = verifyCatalogSignature(emptyKey, '', emptySignature)
  expect(empty).toBe(true)
  const tampered = 'A' + emptySignature.slice(1)
  const invalid = verifyCatalogSignature(emptyKey, '', tampered)
  expect(invalid).toBe(false)
  const valid = verifyCatalogSignature(key, 'r', signature)
  expect(valid).toBe(true)
  const altered = verifyCatalogSignature(key, 's', signature)
  expect(altered).toBe(false)
  const urlKey = key.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  const urlSignature = signature.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  const urlValid = verifyCatalogSignature(urlKey, 'r', urlSignature)
  expect(urlValid).toBe(true)
  const bucket = computeRolloutBucket('rel_001', 'device-1')
  expect(bucket).toBe(rolloutBucket)
})

test('rejects invalid base64 and incorrectly sized Ed25519 values', () => {
  for (const encoded of ['AAAA====', 'A', 'AB-/', 'AB==', 'AB', 'AA=', 'AA\n==', 'AA==A', 'A!A']) {
    const bytes = decodeBase64(encoded)
    expect(bytes).toBeUndefined()
  }
  const bytes = decodeBase64('AA==')
  expect(bytes?.length).toBe(1)
  expect(bytes?.[0]).toBe(0)
  for (const malformed of [signature + '=', signature.slice(0, -4), signature.slice(0, -1), ' ' + signature.slice(1)]) {
    const accepted = verifyCatalogSignature(key, 'r', malformed)
    expect(accepted).toBe(false)
  }
  const shortKey = key.slice(0, -4)
  const accepted = verifyCatalogSignature(shortKey, 'r', signature)
  expect(accepted).toBe(false)
})

test('rejects an identity key and signature even when the underlying provider accepts them', () => {
  const accepted = verifyCatalogSignature(identityKey, 'r', identitySignature)
  expect(accepted).toBe(false)
})
