import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ListenerSubscription } from './ListenerSubscription'
import type { Window } from './Window.nitro'

export * from '#nitro/WindowScene'

/** The activation state of one window scene or its Android host Activity. */
export type SceneActivationState = 'unattached' | 'background' | 'foreground-inactive' | 'foreground-active'

@Android({
  language: 'kotlin',
  implementation: { className: 'HybridWindowScene' },
})
@iOS({
  language: 'swift',
  implementation: {
    className: 'HybridWindowScene',
  },
  protocolConformances: [{ protocol: 'WindowScene' }],
})
export declare class WindowScene extends HybridObject {
  readonly windows: Window[]

  /** URLs received before this scene's root was created. Available during registerRoot. */
  readonly initialURLs: string[]

  /** Receives each subsequent URL for this scene. Register during root creation to observe every link. */
  addOnOpenURLListener(listener: (url: string) => void): ListenerSubscription

  /** The state of this scene, independent of other scenes in the application. */
  readonly activationState: SceneActivationState

  /** Reports changes after subscription. Call remove() to stop listening. */
  addOnActivationStateChangedListener(listener: (state: SceneActivationState) => void): ListenerSubscription
}
