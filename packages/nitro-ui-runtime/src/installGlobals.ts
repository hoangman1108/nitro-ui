import './installCoreGlobals'
import 'nitro-networking/globals'
import { AnimationFrameScheduler } from 'nitro-ui-core'
import type {} from './globals'

const animationFrameScheduler = new AnimationFrameScheduler()
globalThis.requestAnimationFrame = (callback) => {
  return animationFrameScheduler.requestAnimationFrame(callback)
}
globalThis.cancelAnimationFrame = (handle) => {
  if (handle !== undefined) animationFrameScheduler.cancelAnimationFrame(handle)
}
