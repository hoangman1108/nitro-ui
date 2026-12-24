import { Android, iOS } from 'nitro-core'
import type { View, ViewController } from 'nitro-ui-renderer/hybrids'
import type { ListenerSubscription } from 'nitro-ui-renderer'

export * from '#nitro/NavigationTabs'

/** Native host for the screens rendered by the bottom tab navigator. */
@Android({
  language: 'kotlin',
  implementation: { className: 'HybridNavigationTabs' },
})
@iOS({
  language: 'swift',
  implementation: { className: 'HybridNavigationTabs' },
})
export declare class NavigationTabs extends View {
  public constructor()
  /** Embeds the tab controller in its enclosing screen controller. */
  attachTo(parent: ViewController): void
  /** Removes the tab controller from its parent. */
  removeFromParent(): void
  /** The index of the selected tab. */
  selectedIndex: number
  /** The selected icon and label color, or `undefined` for the platform default. */
  tabBarActiveTintColor: number | undefined
  /** The unselected icon and label color, or `undefined` for the platform default. */
  tabBarInactiveTintColor: number | undefined
  /** The bar's background color, or `undefined` for the platform default. */
  tabBarBackgroundColor: number | undefined
  /**
   * The selected item's indicator color, or `undefined` for the platform default.
   *
   * @platform Android
   */
  tabBarActiveIndicatorColor: number | undefined
  /** Observes the index of a tab the user selects in the native tab bar. */
  addOnTabSelectedListener(listener: (index: number) => void): ListenerSubscription
}
