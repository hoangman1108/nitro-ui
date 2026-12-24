import { iOS, type HybridObject } from 'nitro-core'
import type { SwiftUITree } from 'nitro-ui-swiftui'

export * from '#nitro/WidgetProvider'
export * from '#nitro/Widgets'

export type WidgetFamily = 'small' | 'medium' | 'large' | 'extraLarge' | 'accessoryCircular' | 'accessoryRectangular' | 'accessoryInline'

/** A widget's size in points. */
export interface WidgetSize {
  width: number
  height: number
}

/** Describes the widget that a timeline or placeholder renders for. */
export interface WidgetContext {
  family: WidgetFamily
  size: WidgetSize
  /** True in the widget gallery, where the timeline should return quickly. */
  isPreview: boolean
}

export interface WidgetTimelineEntry {
  /** Milliseconds since the Unix epoch. */
  date: number
  view: SwiftUITree
  /** An absolute URL the app opens when the widget is tapped while this entry shows. */
  url?: string
}

export type WidgetReloadPolicy = 'atEnd' | 'never' | 'after'

export interface WidgetTimeline {
  entries: WidgetTimelineEntry[]
  reloadPolicy: WidgetReloadPolicy
  /** Milliseconds since the Unix epoch. Required for the `after` policy. */
  reloadDate?: number
}

/**
 * Serves one widget kind to WidgetKit. The widget extension's JavaScript creates one per widget,
 * and native code calls back into it for timelines and placeholders.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridWidgetProvider' } })
export declare class WidgetProvider extends HybridObject {
  /**
   * @param kind Matches the kind declared to WidgetKit at build time.
   * @param timeline Renders every entry of a timeline ahead of time.
   * @param placeholder Renders without I/O, for the redacted placeholder and the gallery.
   * @param savedEntries The entries of the last timeline that succeeded, for when a refresh fails. Empty without one.
   */
  public constructor(
    kind: string,
    timeline: (context: WidgetContext) => Promise<WidgetTimeline>,
    placeholder: (context: WidgetContext) => SwiftUITree,
    savedEntries: (context: WidgetContext) => WidgetTimelineEntry[],
  )

  readonly kind: string
}

/** A widget the user placed, as WidgetKit reports it. */
export interface PlacedWidget {
  kind: string
  family: WidgetFamily
}

/** Shares data between the app and its widget extension, and asks WidgetKit to request new timelines. */
@iOS({ language: 'swift', implementation: { className: 'HybridWidgets' } })
export declare class Widgets extends HybridObject {
  static reloadTimelines(kind: string): void
  static reloadAllTimelines(): void
  /** Keeps a timeline's JSON in the extension's caches, replacing the one for the same kind and family. */
  static saveTimeline(kind: string, family: WidgetFamily, json: string): void
  /** Reads the JSON `saveTimeline` kept. */
  static getSavedTimeline(kind: string, family: WidgetFamily): string | undefined
  /** The App Group that `ios.appGroup` in app.json configures, or `undefined` without one. */
  static getAppGroup(): string | undefined
  /** Stores a JSON string for the widget kind in the App Group, then reloads that kind's timelines. */
  static setData(kind: string, json: string): void
  /** Reads the JSON string `setData` stored for the widget kind. */
  static getData(kind: string): string | undefined
  /** Removes the data stored for the widget kind, then reloads its timelines. */
  static removeData(kind: string): void
  /** The widgets the user placed, on the home screen, the Lock Screen or in StandBy. */
  static getPlacedWidgets(): Promise<PlacedWidget[]>
}
