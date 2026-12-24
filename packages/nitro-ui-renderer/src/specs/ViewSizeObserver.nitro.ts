import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ListenerSubscription } from './ListenerSubscription'
import type { Size } from './Size'
import type { View } from './View.nitro'

export * from '#nitro/ViewSizeObserver'

@Android({ language: 'kotlin', implementation: { className: 'HybridViewSizeObserver' } })
@iOS({ language: 'swift', implementation: { className: 'HybridViewSizeObserver' } })
export declare class ViewSizeObserver extends HybridObject {
  static subscribe(view: View, listener: (size: Size) => void): ListenerSubscription
}
