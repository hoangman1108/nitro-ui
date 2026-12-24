import type {} from './coreGlobals'
import type {} from 'nitro-networking/globals'
import type { AnimationFrameScheduler } from 'nitro-ui-core'

export type { AbortController, AbortSignal, FetchAbortSignal, FetchResponse, Headers, HeadersInit } from 'nitro-networking/installNetworkingGlobals'

declare global {
  /** Schedules a callback on an upcoming display refresh. Returns a numeric request ID. */
  var requestAnimationFrame: AnimationFrameScheduler['requestAnimationFrame']
  /** Cancels a pending animation frame callback by its numeric ID. `undefined` is ignored. */
  var cancelAnimationFrame: (id: number | undefined) => void
}
