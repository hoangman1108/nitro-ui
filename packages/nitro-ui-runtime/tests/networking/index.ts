import 'nitro-ui-runtime/core'
import 'nitro-networking/globals'

declare global {
  var result: string
}

// @ts-expect-error The networking globals don't include anything that needs a display.
const hasAnimationFrames = typeof requestAnimationFrame === 'function'

globalThis.result = 'pending'
// Nothing listens on this port, so the native request fails without leaving the device.
fetch('http://127.0.0.1:1').then(
  () => { globalThis.result = 'resolved' },
  (error: unknown) => { globalThis.result = `animation frames: ${hasAnimationFrames}, ${String(error)}` },
)
