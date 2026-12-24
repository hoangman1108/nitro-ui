export { Box, Column, DateText, Icon, Link, Row, Spacer, Text } from './components'
export type {
  BoxAlignment,
  BoxProps,
  ColumnProps,
  DateFormat,
  DateTextProps,
  FontWeight,
  HorizontalPosition,
  IconProps,
  LayoutProps,
  LinkProps,
  RowProps,
  SpacerProps,
  TextChild,
  TextProps,
  TextStyleProps,
  TextVariant,
  VerticalPosition,
  WidgetChild,
  WidgetColor,
  WidgetElement,
} from './components'
export { defineWidget } from './defineWidget'
export type { Timeline, TimelineEntry, Widget, WidgetDefinition } from './defineWidget'
export type { PlacedWidget, WidgetContext, WidgetFamily, WidgetSize } from './specs/WidgetProvider.nitro'
// Types of `fetch` and the other networking globals, which the bundler installs when a widget uses them.
import type {} from 'nitro-networking/globals'
import { Platform } from 'nitro-ui-core'
import { Widgets as NativeWidgets, type PlacedWidget } from './specs/WidgetProvider.nitro'

/**
 * Shares data between the app and its widgets, and asks WidgetKit for new timelines.
 * Data lives in the App Group that `ios.appGroup` in app.json configures.
 */
export const Widgets = {
  reloadTimelines(kind: string): void {
    if (Platform.OS !== 'ios') return
    NativeWidgets.reloadTimelines(kind)
  },
  reloadAllTimelines(): void {
    if (Platform.OS !== 'ios') return
    NativeWidgets.reloadAllTimelines()
  },
  /** The App Group the app and its widgets share, or `undefined` when app.json sets none. */
  get appGroup(): string | undefined {
    if (Platform.OS !== 'ios') return undefined
    return NativeWidgets.getAppGroup()
  },
  /**
   * Stores data for a widget kind and reloads its timelines. The widget reads it with `getData`.
   * The data is stored as JSON, so `Date`s arrive as strings.
   */
  setData(kind: string, data: unknown): void {
    if (Platform.OS !== 'ios') return
    const json = JSON.stringify(data)
    if (json === undefined) throw new Error(`Widget data for ${kind} must be JSON-serializable.`)
    NativeWidgets.setData(kind, json)
  },
  /**
   * Reads the data `setData` stored for a widget kind, or `undefined` if there is none. An older app
   * version may have stored it, so validate it, for example with zod, before use.
   */
  getData(kind: string): unknown {
    if (Platform.OS !== 'ios') return undefined
    const json = NativeWidgets.getData(kind)
    if (json === undefined) return undefined
    const data: unknown = JSON.parse(json)
    return data
  },
  /** Removes the data stored for a widget kind and reloads its timelines. */
  removeData(kind: string): void {
    if (Platform.OS !== 'ios') return
    NativeWidgets.removeData(kind)
  },
  /** The widgets the user placed, with their families. */
  async getPlacedWidgets(): Promise<PlacedWidget[]> {
    if (Platform.OS !== 'ios') return []
    return await NativeWidgets.getPlacedWidgets()
  },
}
