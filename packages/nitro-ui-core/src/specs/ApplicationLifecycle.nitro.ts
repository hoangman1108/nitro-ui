import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ListenerSubscription } from '../ListenerSubscription'

export * from '#nitro/ApplicationLifecycle'

/**
 * Whether the app is in the foreground.
 * - `active`: in the foreground and receiving events.
 * - `inactive`: visible but not receiving events, such as during a call or while the app switcher shows.
 * - `background`: not visible.
 */
export type ApplicationState = 'active' | 'inactive' | 'background'

@Android({
  language: 'kotlin',
  implementation: { className: 'HybridApplicationLifecycle' },
})
@iOS({
  language: 'swift',
  implementation: {
    className: 'HybridApplicationLifecycle',
  },
})
export declare class ApplicationLifecycle extends HybridObject {
  public constructor()
  readonly state: ApplicationState
  addOnStateChangedListener(listener: (state: ApplicationState) => void): ListenerSubscription
}
