# NitroUI SwiftUI

`nitro-ui-swiftui` describes SwiftUI views in JSX and draws them natively. It is for places where iOS accepts only SwiftUI, such as widgets. Apps keep rendering with the UIKit-based `nitro-ui-renderer`.

Trees are static: there is no state, no reconciler and no event handling. You describe a tree once, and native code draws it.

## Describing a tree

Compile the files that use it with this package's JSX runtime (`"jsxImportSource": "nitro-ui-swiftui"`). Components and modifiers follow SwiftUI's names.

```tsx
import { createSwiftUITree, HStack, Image, Spacer, Text, VStack } from 'nitro-ui-swiftui'

const tree = createSwiftUITree(
  <VStack alignment="leading" spacing={6} frame={{ maxWidth: Infinity }}>
    <HStack spacing={4}>
      <Image systemName="calendar" foregroundStyle="accent" />
      <Text font={{ style: 'headline' }}>Standup</Text>
    </HStack>
    <Text date={new Date(Date.now() + 12 * 60_000)} dateStyle="relative" foregroundStyle="secondary" />
    <Spacer />
  </VStack>,
)
```

| Component | SwiftUI |
|-----------|---------|
| `VStack`, `HStack`, `ZStack` | Stacks with `alignment` and `spacing` |
| `Text` | `Text("…")`, or `Text(date, style:)` with `date` and `dateStyle` |
| `Image` | `Image(systemName:)` |
| `Spacer` | `Spacer(minLength:)` |

Every view except `Spacer` takes `padding`, `frame`, `foregroundStyle`, `background`, `cornerRadius` and `opacity`, applied in that order. Colors are `#RRGGBB`, `#RRGGBBAA` or a semantic name such as `primary`, `secondary` or `accent`.

## Passing a tree to native code

`createSwiftUITree` returns a `SwiftUITree` HybridObject. Other Nitro modules take it as a parameter or struct field, and draw it with `SwiftUITreeView`:

```swift
import NitroUISwiftUI
import SwiftUI

struct Preview: View {
  let tree: any HybridSwiftUITreeSpec

  var body: some View {
    SwiftUITreeView(tree: tree)
  }
}
```

The tree crosses module boundaries as a HybridObject because Nitro shares HybridObjects between modules, but generates a separate copy of a struct in every module that uses it.
