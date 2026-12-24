// Bun runs without Nitro native bindings. The device harness runs these calls against Quick Crypto.
import { mock } from 'bun:test'
import { createHash, createPublicKey, verify } from 'node:crypto'

class Ed {
  verifySync(signature: Uint8Array, message: string, key: Uint8Array): boolean {
    const prefix = Buffer.from('302a300506032b6570032100', 'hex')
    const spki = Buffer.concat([prefix, key])
    const publicKey = createPublicKey({ key: spki, format: 'der', type: 'spki' })
    const payload = Buffer.from(message, 'utf8')
    return verify(null, payload, publicKey, signature)
  }
}

mock.module('react-native-quick-crypto', () => ({ Buffer: Buffer, createHash: createHash, Ed: Ed }))
