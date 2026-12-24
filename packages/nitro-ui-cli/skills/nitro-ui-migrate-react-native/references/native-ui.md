# Porting native UI

## Layout, assets and text

Read the source's design-system component as well as its call site. Resolve the active theme, style-array order, platform branches and size breakpoints. Map geometry such as flex and padding to NitroUI's `layout`, drawing properties to `style`, and typography to the renderer's text props. Apply these translations in the app's existing shared primitives where several screens use them.

When an `onLayout` handler stores width or height in React state, use `useViewSize()` from `nitro-ui-renderer`. Attach its `ref` to the measured view and keep that view mounted while `size` is undefined. Check uses of `x` and `y` separately. The hook ignores moves that leave the size unchanged. See the `onLayout` example in `docs/migrate-from-react-native.md` beside `nitro-ui-cli/package.json`.

NitroUI's starter uses Starlight. If the source relies on Yoga behavior, compare a representative layout. For an app choosing Yoga, install the matching `nitro-ui-layout-yoga` package, set `layoutEngine` in `app.json` to that package name, run `bun run nitro-ui prepare` and rebuild.

Bring over the original fonts, icons, source images and their notices. Check the original aspect ratio, crop anchor, tint and light/dark variants. If an asset looks different, compare decoded pixels before and after the native asset pipeline. For wrapped links or selectable text, tap each visible span and check its actual destination. A multiline accessibility bounding box can cover a different link.

When replacing a `Pressable`, keep its action and map the interaction to the renderer's gesture recognizers. For a tap, pass a `TapGestureRecognizer` in the host's `gestureRecognizers` array. The callback receives the recognizer and the view it is attached to. Check the original pressed state, cancellation, long press and accessibility action separately. Each can have behavior beyond `onPress`.

## Navigation, safe areas and input

Map the source's stack and tab hierarchy, modal presentation, header ownership and deep-link paths to the installed navigation package. A detail screen pushed above the tabs covers them. Pushing it inside a tab keeps that tab's chrome. Exercise push, replace, back, interactive pop and cancelled dismissal from the real caller. Inspect the first and last frames for a blank incoming screen or disappearing content on exit. Test cold links and notification taps when the JS listener has yet to mount.

Check which native container already supplies safe-area padding. Test a software keyboard opening, submitting and dismissing over the same field on each platform. For a chat composer, type until it grows, drag to dismiss where supported, and tap Send with the keyboard open. Verify the composer and last row remain visible throughout the gesture. Check secure entry, autofill, focus order and the actual keyboard type on forms that depend on them.

## Recycled lists and remote images

Port long feeds and timelines to the renderer's `List` with a stable `ListDataSource` instance and row identity derived from the source item's type and key. Keep item-specific state associated with its identity across cell reuse. Scroll a row offscreen and back. Press a nested control on a rebound row and check both the affected record and whether the parent press fired.

For a list that opens on a message, saved position or selected tab, check the first visible frame and the settled position. Use the installed SDK's anchoring support where it matches that behavior. Count bound rows relative to visible rows if opening is slow. Prepend earlier items and resize a visible row with streamed text or a late image while scrolling. Track a visible item's position as well as frame times. Rows can jump while every frame meets its deadline.

NitroUI runs JavaScript on the UI thread. If a push hitches, inspect cell binds, layout and subscription updates during the slide. A trace can distinguish time spent requesting data from time spent publishing it into React. Retest the first visible content and the animation if you move work across that boundary.

For remote images, test first load, a fast fling, return navigation and a warm relaunch. Check request counts and the image shown after cell reuse. If signed URLs rotate for one asset, derive cache identity from the backend's asset identity, rendition and account scope. Use the current signed URL for a fetch. Preserve query parameters that change the image. Give visible downloads priority over prefetch when the installed loader supports it. Verify the behavior independently on both target platforms. See [NitroUI performance](../../nitro-ui-performance/SKILL.md) for image sizing and profiling.

## Skia drawing

Port `@shopify/react-native-skia` canvases to `nitro-ui-tgfx` instead of keeping Skia, rebuilding the drawing from views or writing a native canvas view. Install it as described in `docs/drawing.md` beside `nitro-ui-cli/package.json`. Then port each canvas with the [Skia migration reference](https://github.com/margelo/react-native-tgfx/blob/main/.claude/skills/rn-tgfx/references/migration-from-skia.md) and the [NitroUI differences](https://tgfx.margelo.com/docs/nitro-ui.md). Most components and hooks keep their Skia names. `Skia.Path` objects become SVG path strings, runtime effects become `<Shader source>` strings and `SkFont` becomes `useFonts` with a `fontFamily` prop. Move the canvas size from React Native's `style` to `layout`.

NitroUI has no worklets or Reanimated. For a canvas animated through shared values, `useDerivedValue` or `useFrameCallback`, take a node handle from `useNode()` and call `set()` from the gesture callback or a `requestAnimationFrame` loop. JavaScript already runs on the UI thread. A shared value passed as a prop only shows its value at commit. `useClock`, `useVideo` and Skia frame processors on camera frames throw in nitro-ui-tgfx. `loadVideo` works if you call `updateFrame()` from JavaScript while the video plays. NitroUI's gestures report pan translation and velocity but no touch location yet, so `useCanvasPress` and drawing that follows the finger have no point to work with. Treat each of these as an SDK gap that blocks visible behavior, as the [migration skill](../SKILL.md) describes.

Compare each ported canvas with the original on both platforms: geometry, gradients, text metrics, image fit and any animation or touch response.
