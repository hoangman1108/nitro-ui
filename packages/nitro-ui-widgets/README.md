# NitroUI Widgets

Use `nitro-ui-widgets` to write home screen widgets in TypeScript and JSX. A widget is a function from data to a small tree of views. Widget files use JSX but don't run React: there is no state or effects, and each timeline entry renders once.

The views are platform neutral. On iOS they render through `nitro-ui-swiftui`, because WidgetKit only draws SwiftUI. Android will render the same views with Glance. Until then, rendering a widget on Android throws.

The widget extension runs your widgets in a Hermes runtime without the renderer or layout engine.

## Setup

```sh
bun add nitro-ui-widgets
```

Put widgets in a `widgets/` directory, one per `*.widget.tsx` file. Give the directory its own `tsconfig.json` so its JSX compiles against this package instead of React:

```json
{
  "extends": "nitro-ui-cli/tsconfig.json",
  "compilerOptions": { "jsxImportSource": "nitro-ui-widgets" },
  "include": ["."]
}
```

`bun run nitro-ui prepare` reads each widget's `kind`, name and sizes from its source without running it, so write those fields as literals. It generates the `NitroUIAppWidgets` Swift product.

Add the widget extension target to a project made from the starter template with:

```sh
bun run nitro-ui add-widgets
bun run nitro-ui prepare
```

This adds an `NitroUIWidgets` target that bundles the widgets before compiling, links `NitroUIAppWidgets` and returns `NitroUIAppWidgets.widgets` from its `WidgetBundle`. If the project differs too much from the template, add the target by hand:

- link `NitroUIAppWidgets` from the `.nitro/app` package,
- run `"$NITRO_BUN_BINARY" "$NITRO_CLI_PATH" bundle --widgets --root "$NITRO_PROJECT_ROOT" --xcode` before compiling,
- base its build configurations on `.nitro/NitroUI.xcconfig`,
- contain this `WidgetBundle`:

```swift
import NitroUIAppWidgets
import SwiftUI
import WidgetKit

@main
struct AppWidgets: WidgetBundle {
  var body: some Widget {
    NitroUIAppWidgets.widgets
  }
}
```

### Sharing data with the app

Set an App Group in app.json to share data between the app and its widgets:

```json
{
  "name": "MyApp",
  "ios": { "appGroup": "group.com.example.myapp" }
}
```

`nitro-ui prepare` then writes entitlements with the group for every target, signs each target with them through `.nitro/NitroUI.xcconfig`, and adds the group to each Info.plist as `NitroUIAppGroup`. With automatic signing, Xcode registers the group the first time it builds.

If a target needs other entitlements too, such as push notifications, give it its own file. Copy `.nitro/ios/<Target>.entitlements` into your `ios` directory, set the target's `CODE_SIGN_ENTITLEMENTS` build setting to the copy, and add your entitlements there. `nitro-ui prepare` never changes that file, and warns when the group is missing from it.

The app stores data for a widget kind, which also reloads that kind's timelines. The widget reads it in `timeline()`:

```ts
// In the app
Widgets.setData('next-event', { title: 'Standup', start: start.getTime() })

// In the widget
const data = Widgets.getData('next-event')
```

Data is stored as JSON, and `getData` returns `unknown`, because an older app version may have written it. Check its shape before use. For larger or binary data, open a shared store with `new MMKV({ id: 'widgets', appGroup: Widgets.appGroup })` from `nitro-mmkv`.

`Widgets.getPlacedWidgets()` lists the widgets the user placed, with their kinds and families.

## Writing a widget

```tsx
import { Column, DateText, defineWidget, Text } from 'nitro-ui-widgets'

export default defineWidget<{ title: string; start: Date }>({
  kind: 'next-event',
  displayName: 'Next event',
  description: 'Shows your next event.',
  families: ['small'],
  placeholder: { title: 'Event', start: new Date() },
  async timeline() {
    const event = { title: 'Standup', start: new Date(Date.now() + 15 * 60_000) }
    return { entries: [{ date: new Date(), data: event }], refresh: event.start }
  },
  render(event) {
    return (
      <Column alignment="start" spacing={4}>
        <Text variant="headline">{event.title}</Text>
        <DateText date={event.start} format="relative" color="secondary" />
      </Column>
    )
  },
})
```

`timeline()` returns every entry up front, and each entry is rendered before WidgetKit gets the timeline. `DateText` with the `relative` or `timer` format keeps counting on screen without new entries.

`timeline()` has 10 seconds to return, and 2 seconds when `context.isPreview` is true. The widget gallery shows the first entry of the timeline when it returns in time, and the placeholder otherwise. When a timeline throws or runs out of time, debug builds show the error on the widget, and release builds log it and keep showing the last timeline that succeeded, or the redacted placeholder if there is none. WidgetKit asks again 15 minutes later.

## Opening the app at a URL

Give an entry a `url` to open it when the widget is tapped while that entry shows. Without one, a tap opens the app. Medium and larger widgets can also wrap views in `Link`, so different parts open different URLs:

```tsx
return { entries: [{ date: new Date(), data: event, url: `/events/${event.id}` }], refresh: event.start }

<Link url={`/events/${event.id}`}>
  <Text>{event.title}</Text>
</Link>
```

Set `"scheme": "myapp"` in `app.json` and run `nitro-ui prepare` to register the scheme on iOS. The widget resolves `/events/42` to `myapp://events/42`. You can also pass an absolute URL directly.

In the app, read the launch URL synchronously and listen for later taps on the same window scene. Each window receives its own links.

```tsx
import { useLayoutEffect, useState } from 'react'
import { Text, useWindowScene } from 'nitro-ui-renderer'

function App() {
  const scene = useWindowScene()
  const [url, setURL] = useState(() => scene.initialURLs[0])

  useLayoutEffect(() => {
    const subscription = scene.addOnOpenURLListener(setURL)
    return subscription.remove
  }, [scene])

  return <Text>{url ?? 'Home'}</Text>
}
```

## Views

| View | Props | iOS | Android (planned) |
|------|-------|-----|-------------------|
| `Column` | `alignment` start, center or end; `justify` top, center or bottom; `spacing` | `VStack` | `Column` |
| `Row` | `alignment` top, center or bottom; `justify` start, center or end; `spacing` | `HStack` | `Row` |
| `Box` | `alignment` such as `topStart` or `bottomEnd` | `ZStack` | `Box` |
| `Text` | `variant`, `size`, `weight`, `monospaced`, `color`, `maxLines`, `strikethrough` | `Text` | `Text` |
| `DateText` | `date`, `format` relative, timer, time, date or offset, and the text props | `Text(date, style:)` | `Text` or `Chronometer` |
| `Icon` | `image`, the same `{ sfSymbol }` or `{ materialSymbol }` source as `Image`; `size`, `color` | `Image(systemName:)` | A Material Symbol drawable |
| `Spacer` | `size`, the smallest space it leaves | `Spacer` | `Spacer` |
| `Link` | `url`; opens it when its children are tapped, in medium and larger widgets | `Link` | `actionStartActivity` |

Every view except `Spacer` also takes `padding`, `width`, `height`, `fillWidth`, `fillHeight`, `background`, `cornerRadius` and `opacity`. `justify` matters when a stack fills more space than its content needs. Text `variant`s scale with the system text size; a fixed `size` doesn't.

## Reloading from the app

After the app changes data a widget shows, ask WidgetKit for new timelines:

```ts
import { Widgets } from 'nitro-ui-widgets'

Widgets.reloadTimelines('next-event')
```

## Limits

- iOS only for now. Android rendering through Glance is planned.
- Widgets are display-only. Buttons that run App Intents are not supported yet.
- The extension links only the Nitro modules your widgets import. Widgets get `console`, timers, `URL`, `TextEncoder` and `TextDecoder`. `fetch`, `Headers`, `AbortController` and `ReadableStream` work too, and the extension links networking only when your widgets, or packages they import, use one of them. Packages that can't run in an app extension, such as `nitro-links` or the renderer, set `"nitroUIAppExtension": false` in package.json, and bundling fails when a widget imports one. `nitro-ui bundle --widgets` also fails when widgets import a native package that `nitro-ui prepare` didn't link, so run prepare after adding one.
- Widget extensions have a memory limit of about 30 MB. Every timeline entry is rendered ahead of time, so debug builds warn above 30 entries. Under memory pressure the extension collects garbage, and under critical pressure it unloads the runtime between requests.
