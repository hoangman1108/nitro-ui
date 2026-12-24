// Console, timers and URL. The bundler adds the networking globals when a widget uses one, such as `fetch`,
// so the extension links nitro-networking only then.
import 'nitro-ui-runtime/core'
import type { Widget } from './defineWidget'
import { savedEntries, saveTimeline } from './savedTimeline'
import { WidgetProvider } from './specs/WidgetProvider.nitro'

export { configureURLScheme } from './urls'

// Native code keeps each provider, and this keeps the JavaScript callbacks it calls.
const providers: WidgetProvider[] = []

/** Serves widgets to WidgetKit. The widget bundle that `nitro-ui bundle` generates calls this. */
export function registerWidgets(widgets: ReadonlyArray<Widget>): void {
  for (const widget of widgets) {
    const provider = new WidgetProvider(
      widget.kind,
      async (context) => {
        const timeline = await widget.timeline(context)
        saveTimeline(widget.kind, context, timeline)
        return timeline
      },
      (context) => widget.placeholder(context),
      (context) => savedEntries(widget.kind, context),
    )
    providers.push(provider)
  }
}
