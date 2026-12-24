import type { ColorValue, MaterialSymbolSource, SFSymbolSource } from 'nitro-ui-renderer'
import type { createBottomTabNavigator } from './createBottomTabNavigator'
import type { TabBarImage } from './specs/NavigationScreen.nitro'

/**
 * An SF Symbol shown in the native tab bar. iOS only. The same shape as an
 * `Image` symbol source, without `weight` and `scale`: the tab bar sizes its icons itself.
 */
export type TabBarSymbol = Pick<SFSymbolSource, 'sfSymbol'>

/**
 * A native tab bar icon: an image, an SF Symbol on iOS, or a Material Symbol from `nitro-ui-material-symbols`.
 * Use `Platform.select` from `nitro-ui-core` to pass a different icon on each platform.
 */
export type TabBarIcon = TabBarImage | TabBarSymbol | MaterialSymbolSource

/** Screen options accepted by {@link createBottomTabNavigator}. */
export interface TabNavigationOptions {
  /** The native tab bar title. Defaults to the route name. */
  title?: string
  /** The native tab bar icon. */
  tabBarIcon?: TabBarIcon
  /** Text shown in a badge on the native tab bar icon. */
  tabBarBadge?: number | string
  /** Whether the screen renders only when its tab is first opened. Defaults to `true`. */
  lazy?: boolean
  /** Selected icon and label color. Defaults to the platform tint. */
  tabBarActiveTintColor?: ColorValue
  /** Unselected icon and label color. Defaults to the platform color. On iOS 26 and later, the system keeps its own unselected icon color, and may ignore the label color too. */
  tabBarInactiveTintColor?: ColorValue
  /** The native tab bar background color. Ignored on iOS 26 and later, which use the system glass background. */
  tabBarBackgroundColor?: ColorValue
  /**
   * The selected item's indicator color.
   *
   * @platform Android
   */
  tabBarActiveIndicatorColor?: ColorValue
}
