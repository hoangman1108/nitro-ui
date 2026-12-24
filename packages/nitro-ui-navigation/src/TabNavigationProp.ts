import type { NavigationProp, ParamListBase } from '@react-navigation/core'
import type { TabActionHelpers, TabNavigationState } from '@react-navigation/routers'
import type { TabNavigationOptions } from './TabNavigationOptions'

/** Events a Nitro bottom tab navigator emits to screen and navigator listeners. */
export type TabNavigationEventMap = {
  /** The user selected this tab in the native tab bar, including the tab that is already selected. Switching tabs from code, such as with `navigation.jumpTo()`, doesn't emit it. */
  tabPress: { data: undefined }
}

/** Navigation commands exposed to screens in a Nitro bottom tab navigator. */
export type TabNavigationProp<ParamList extends ParamListBase, RouteName extends keyof ParamList = keyof ParamList> = NavigationProp<
  ParamList, RouteName, undefined, TabNavigationState<ParamList>, TabNavigationOptions, TabNavigationEventMap
> & TabActionHelpers<ParamList>
