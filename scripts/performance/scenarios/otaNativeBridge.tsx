import { expect } from 'nitro-ui-harness'
import { OTANative, type NativeOTAState } from 'nitro-ota'

const iterations = 128
const missingSha = '0'.repeat(64)

export async function prepareOTANativeBridge() {
  // Warm the native OTA store outside the measured window.
  const initial = OTANative.getState()
  if (initial === undefined) throw new Error('Missing OTA binary identity')
  expect(initial.installId.length).toBeGreaterThan(0)

  let lastState: NativeOTAState | undefined
  let lastExists = true

  return {
    async run() {
      for (let index = 0; index < iterations; index += 1) {
        lastState = OTANative.getState()
        lastExists = OTANative.hasObject(missingSha)
      }
    },
    verify() {
      expect(lastState).toBeDefined()
      if (lastState !== undefined) {
        expect(lastState.installId).toBe(initial.installId)
        expect(lastState.hbcVersion).toBeGreaterThan(0)
      }
      expect(lastExists).toBe(false)
    },
  }
}
