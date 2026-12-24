import { expect, it } from 'nitro-ui-harness'
import { computeRolloutBucket } from 'nitro-ota'
import { verifyCatalogSignature } from '../../../packages/nitro-ota/src/catalogCrypto'
import { emptyKey, emptySignature, identityKey, identitySignature, key, rolloutBucket, signature } from '../../../packages/nitro-ota/test/catalogVectors'

it('verifies catalog bytes with Quick Crypto on NitroUI', () => {
  const empty = verifyCatalogSignature(emptyKey, '', emptySignature)
  expect(empty).toBe(true)
  const valid = verifyCatalogSignature(key, 'r', signature)
  expect(valid).toBe(true)
  const altered = verifyCatalogSignature(key, 's', signature)
  expect(altered).toBe(false)
  const malformed = verifyCatalogSignature(key, 'r', signature + '=')
  expect(malformed).toBe(false)
  const identity = verifyCatalogSignature(identityKey, 'r', identitySignature)
  expect(identity).toBe(false)
})

it('assigns the expected SHA-256 rollout bucket on NitroUI', () => {
  const bucket = computeRolloutBucket('rel_001', 'device-1')
  expect(bucket).toBe(rolloutBucket)
})
