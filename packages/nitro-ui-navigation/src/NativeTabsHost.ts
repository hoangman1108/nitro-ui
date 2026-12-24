import { processColor, registerView, viewPropsSetters, type ColorValue, type SharedViewProps } from 'nitro-ui-renderer'
import type { NavigationTabs } from './specs/NavigationTabs.nitro'

interface NativeTabsHostProps extends SharedViewProps {
  tabs: NavigationTabs
  selectedIndex: number
  tabBarActiveTintColor: ColorValue | undefined
  tabBarInactiveTintColor: ColorValue | undefined
  tabBarBackgroundColor: ColorValue | undefined
  tabBarActiveIndicatorColor: ColorValue | undefined
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    NavigationTabs: { view: NavigationTabs; props: NativeTabsHostProps }
  }
}

export const NativeTabsHost = registerView('NavigationTabs', (props) => props.tabs, {
  ...viewPropsSetters,
  selectedIndex: (tabs, index) => { tabs.selectedIndex = index },
  tabBarActiveTintColor: (tabs, color) => { tabs.tabBarActiveTintColor = color === undefined ? undefined : processColor(color) },
  tabBarInactiveTintColor: (tabs, color) => { tabs.tabBarInactiveTintColor = color === undefined ? undefined : processColor(color) },
  tabBarBackgroundColor: (tabs, color) => { tabs.tabBarBackgroundColor = color === undefined ? undefined : processColor(color) },
  tabBarActiveIndicatorColor: (tabs, color) => { tabs.tabBarActiveIndicatorColor = color === undefined ? undefined : processColor(color) },
})
