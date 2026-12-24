import { Android, iOS } from 'nitro-core'
import type { ScrollEvent } from './ScrollEvent'
import type { GestureRecognizer } from './Gestures/GestureRecognizer.nitro'
import type { View } from './View.nitro'

export * from '#nitro/ScrollView'

/**
 * How iOS adds safe-area insets to the scrollable area, matching `UIScrollView.ContentInsetAdjustmentBehavior`.
 * - `automatic`: Like `scrollableAxes`, but also adjusts the top and bottom inside a navigation controller.
 * - `scrollableAxes`: Adjusts the edges of axes that scroll.
 * - `never`: Never adjusts the insets.
 * - `always`: Always includes the safe-area insets.
 */
export type ContentInsetAdjustmentBehavior = 'automatic' | 'scrollableAxes' | 'never' | 'always'

@Android({
  language: 'kotlin',
  implementation: { className: 'HybridScrollView' },
})
@iOS({
  language: 'swift',
  implementation: {
    className: 'HybridScrollView',
  },
})
export declare class ScrollView extends View {
  public constructor()

  setOnScroll(callback: ((event: ScrollEvent) => void) | undefined): void

  /** Whether the vertical scroll indicator can be shown. Defaults to true. */
  showsVerticalScrollIndicator: boolean

  /** Whether the horizontal scroll indicator can be shown. Defaults to true. */
  showsHorizontalScrollIndicator: boolean

  /** How iOS adds safe-area insets to the scrollable area. Defaults to `automatic`. Android ignores it. */
  contentInsetAdjustmentBehavior: ContentInsetAdjustmentBehavior

  /**
   * Lets this view scroll before a scrolling parent, such as a modal sheet, takes over the drag.
   * Android only. iOS ignores it.
   * @default false
   */
  isNestedScrollingEnabled?: boolean

  /**
   * The gesture that scrolls this view. Compare it with `other` in a gesture relation, such as
   * `shouldRecognizeSimultaneouslyWith`, to relate a gesture in the content to scrolling. Disabling it stops drags
   * from scrolling. On Android it stands in for the drag the scroll view takes from its content.
   */
  readonly panGestureRecognizer: GestureRecognizer
}
