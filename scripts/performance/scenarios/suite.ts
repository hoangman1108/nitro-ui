import { ThreadBenchmark } from '@callstack/nitro-performance-analytics'
import { it } from 'nitro-ui-harness'
import type { WindowScene } from 'nitro-ui-renderer'
import { post } from '../workloads'
import { prepareAndroidViewLayout } from './androidViewLayout'
import { prepareBoxShadowMount } from './boxShadowMount'
import { prepareHaptics } from './haptics'
import { prepareImageCacheRebind } from './imageCache'
import { preparePanInScroll, preparePanWithScroll, prepareScroll, prepareSelfSizingInput, prepareTextInput } from './interactions'
import type { InteractionAction, PhotoAction } from './interactionTypes'
import { prepareHardwareImages, prepareImages } from './images'
import { prepareLinkingCanOpenURL } from './linking'
import { prepareLinks } from './links'
import { prepareListEquivalentUpdate } from './listEquivalentUpdate'
import { prepareMemoizedRerender } from './memoizedRerender'
import { prepareOTANativeBridge } from './otaNativeBridge'
import { prepareMount, prepareUpdate } from './render'
import { prepareScrollViewContentUpdate } from './scrollViewContentUpdate'
import { prepareScrollViewTextMount } from './scrollViewText'
import { prepareViewSize } from './viewSize'

export function registerSuite(nonce: string, linkScene: WindowScene | undefined, viewSize: boolean) {
  const measuredScenarios = [
    ['mount', prepareMount],
    ['update', prepareUpdate],
    ['android-view-layout', prepareAndroidViewLayout],
    ['view-size', prepareViewSize],
    ['image-cache-rebind', () => prepareImageCacheRebind(async (color, count) => {
      await post('/verify-image-cache', { nonce: nonce, color: color, count: count })
    })],
    ['list-equivalent-update', prepareListEquivalentUpdate],
    ['box-shadow-mount', prepareBoxShadowMount],
    ['scroll-view-text-mount', prepareScrollViewTextMount],
    ['scroll-view-content-update', () => prepareScrollViewContentUpdate(async (contentHeight) => {
      await post('/verify-scroll-content', { nonce: nonce, height: contentHeight })
    })],
    ['memoized-rerender', prepareMemoizedRerender],
    ['ota-native-bridge', prepareOTANativeBridge],
    ['linkingCanOpenURL', prepareLinkingCanOpenURL],
    ['haptics', () => prepareHaptics(async () => {
      await post('/haptics-history', { nonce: nonce })
    }, async (rounds) => {
      await post('/verify-haptics', { nonce: nonce, rounds: rounds })
    })],
  ] as const
  for (const [name, prepare] of measuredScenarios) {
    if (name === 'view-size' && !viewSize) continue
    it(name, async () => {
      const scenario = await prepare()
      const window = new ThreadBenchmark(name)
      await scenario.run()
      const measurement = window.end()
      await scenario.verify()
      await post('/scenario', { nonce: nonce, name: name, window: measurement })
    })
  }

  async function drive(action: InteractionAction) {
    await post('/drive', { nonce: nonce, action: action })
  }
  async function verifyPhotos(action: PhotoAction, hardwareBitmaps: number) {
    await post('/verify-photos', { nonce: nonce, action: action, hardwareBitmaps: hardwareBitmaps })
  }
  const interactions = [
    ['text-input', prepareTextInput],
    ['self-sizing-input', prepareSelfSizingInput],
    ['scroll', prepareScroll],
    ['pan-in-scroll', preparePanInScroll],
    ['pan-with-scroll', preparePanWithScroll],
    ['images', prepareImages],
    ['hardware-images', prepareHardwareImages],
  ] as const
  for (const [name, prepare] of interactions) {
    it(name, async () => {
      const scenario = await prepare(drive, verifyPhotos)
      await scenario.run()
      await scenario.verify()
    })
  }
  if (linkScene !== undefined) {
    it('links', async () => {
      const scenario = await prepareLinks(drive, linkScene)
      await scenario.run()
      await scenario.verify()
    })
  }
}
