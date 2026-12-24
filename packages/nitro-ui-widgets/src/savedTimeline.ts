import { SwiftUITree } from 'nitro-ui-swiftui'
import { Widgets, type WidgetContext, type WidgetTimeline, type WidgetTimelineEntry } from './specs/WidgetProvider.nitro'

interface SavedEntry {
  date: number
  url?: string
  nodes: SwiftUITree['nodes']
  root: number
}

// JSON has no Infinity, which these frame fields use to fill the available space.
const infiniteKeys = new Set(['maxWidth', 'maxHeight'])

function isSavedEntry(value: unknown): value is SavedEntry {
  if (typeof value !== 'object' || value === null) return false
  // The SwiftUITree constructor checks each node, so this only checks what surrounds them.
  if (!('date' in value) || typeof value.date !== 'number') return false
  if ('url' in value && typeof value.url !== 'string') return false
  if (!('nodes' in value) || !Array.isArray(value.nodes)) return false
  return 'root' in value && typeof value.root === 'number'
}

/** Keeps a timeline on disk, because iOS can end the extension's process before the next refresh. */
export function saveTimeline(kind: string, context: WidgetContext, timeline: WidgetTimeline): void {
  if (context.isPreview || timeline.entries.length === 0) return
  try {
    const entries: SavedEntry[] = timeline.entries.map((entry) => ({ date: entry.date, url: entry.url, nodes: entry.view.nodes, root: entry.view.root }))
    const json = JSON.stringify(entries, (key, value: unknown) => (infiniteKeys.has(key) && value === Infinity ? 'Infinity' : value))
    Widgets.saveTimeline(kind, context.family, json)
  } catch (error) {
    // The widget still shows this timeline. Only the fallback for a later failure is missing.
    console.error(`Could not save the ${kind} timeline:`, error)
  }
}

/** The entries of the last timeline that `saveTimeline` kept, or none. */
export function savedEntries(kind: string, context: WidgetContext): WidgetTimelineEntry[] {
  const json = Widgets.getSavedTimeline(kind, context.family)
  if (json === undefined) return []
  const entries: unknown = JSON.parse(json, (key, value: unknown) => (infiniteKeys.has(key) && value === 'Infinity' ? Infinity : value))
  if (!Array.isArray(entries) || !entries.every(isSavedEntry)) throw new Error(`The saved ${kind} timeline is not valid.`)
  return entries.map((entry) => ({ date: entry.date, view: new SwiftUITree(entry.nodes, entry.root), url: entry.url }))
}
