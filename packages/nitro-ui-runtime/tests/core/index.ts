import 'nitro-ui-runtime/core'

declare global {
  var result: string
}

// @ts-expect-error The core globals don't include networking.
const hasFetch = typeof fetch === 'function'
// @ts-expect-error The core globals don't include anything that needs a display.
const hasAnimationFrames = typeof requestAnimationFrame === 'function'

globalThis.result = 'pending'
console.log(`Core globals installed at ${performance.now()}`)
setTimeout(() => {
  const url = new URL('/path', 'https://example.com')
  globalThis.result = `${url.href} fetch: ${hasFetch} animation frames: ${hasAnimationFrames}`
}, 1)
