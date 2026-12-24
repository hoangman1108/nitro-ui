---
name: nitro-ui-native-code
description: Create or extend app-local iOS and Android Nitro modules and native views for app-specific functionality.
---

Implement missing native capabilities as part of the requested app feature. Inspect the installed framework APIs and existing `Modules/` first, then extend a suitable local module or create one. Before building a component or service from scratch, look for an existing implementation to build on: platform APIs such as SwiftUI, UIKit, Jetpack Compose and Android views, established native libraries such as Swift packages and Maven artifacts, and React Native libraries whose native code can be ported. Use or port one instead of inventing your own, and say which one you chose and why. Use a HybridObject for JavaScript-callable services, and a renderer-native view for a platform component that React must mount and update. App lifecycle, signing, capabilities and entitlements belong in the permanent `ios/` and `android/` projects.

## Scaffold and implement

From the app root, run:

```sh
bun run nitro-ui module FeatureName
```

The command creates `Modules/FeatureName/`, adds its private workspace package as an app dependency, installs dependencies and generates bindings. It scaffolds a basic HybridObject with Swift and Kotlin implementations; native views use this same command, followed by the view adaptations below.

- Define the JavaScript contract in `src/FeatureName.nitro.ts`, with the platform implementation decorators, a public constructor when JavaScript should construct it, and the generated `#nitro/FeatureName` export. Export the public API through `src/index.ts`.
- Implement the generated Swift spec in `ios/HybridFeatureName.swift` and the Kotlin spec in `android/src/main/java/…/HybridFeatureName.kt`. Keep the generated Kotlin companion factory contract when a public constructor is declared. Inspect the generated signatures after changing the spec. Use native Swift files in this module for implementation helpers.
- For HybridObject spec design, Nitro types, and Swift, Kotlin and C++ implementation details, follow [build-nitro-modules](../build-nitro-modules/SKILL.md).
- Keep `nitro.json` in the `bare` environment and preserve the SDK's pinned `nitro-core` version. The scaffold supports both platforms. Each declared platform needs its implementation.
- Add native dependencies to the module's own `Package.swift` and JavaScript dependencies to its `package.json`. Android Java/Kotlin dependencies can be declared in the module's `android/build.gradle`, which is applied to the runtime library (`android/nitro-ui.gradle` takes precedence, for modules whose `build.gradle` belongs to React Native); C++ implementation files and headers shared by both platforms live under `cpp/`, and Android-only C++ under `android/src/main/cpp/`. Wrapper manifests are evaluated from `.nitro/native/app-<lowercase-module-name>`; SDK dependencies use sibling paths such as `../nitro-core`.
- Keep authored code in `Modules/` or the configured module root. Preparation owns generated bindings and `.nitro/` wrappers, source links and startup registration on both platforms. Edit the original module manifest and sources, then run `bun run nitro-ui prepare`.

For a service, replace the scaffold's greeting API with the required methods, properties or events, and add a real app caller importing from `app-<lowercase-module-name>`. Keep synchronous calls cheap; use promises for work that needs asynchronous completion. UIKit operations must run on the main thread; Android UI and runtime entry points run on the main Looper. Remove native listeners and callbacks when their app-owned lifetime ends.

## Native views

For Android views, follow the matching implementations under `nitro-ui-navigation/android/src/main/java/` and `nitro-ui-renderer/android/src/main/java/`: implement the generated Kotlin view spec and native view storage contract, preserve layout integration, and keep UI work on the main Looper. React host registration is shared between platforms.

For iOS views, use the installed SDK's implementations as references. Resolve package locations through Node or Bun package resolution; package directories may be nested or hoisted. The CLI depends on `nitro-ui-navigation`, whose `NavigationStack` shows a view implemented outside the renderer package:

- `src/specs/NavigationStack.nitro.ts`: imports the native `View` type from `nitro-ui-renderer/hybrids` and declares a spec extending it.
- `Sources/NitroUINavigation/HybridNavigationStack.swift`: owns its UIKit view, `LayoutNode`, `parentReference` and stored hybrid `gestureRecognizers`, with an explicit `AllowedChildrenType`.
- `src/NativeStackHost.ts` and `src/NativeScreenHost.ts`: augment `ViewDefinitionMap` in `nitro-ui-renderer` and call `registerView` to produce a typed React component.
- `Package.swift`: includes the `NitroUIRenderer` product in the shared native dependencies used by the generated C++, Swift and bridge targets.

Adapt those patterns to the local module:

1. Add a matching SDK version of `nitro-ui-renderer` to the module's JavaScript dependencies. Add `.package(path: "../nitro-ui-renderer")` and `.product(name: "NitroUIRenderer", package: "nitro-ui-renderer")` to its Swift package and shared target dependencies.
2. Extend the native `View` spec from `nitro-ui-renderer/hybrids`. The root renderer's `View` export is a React component. Declare the view-specific props, methods and callbacks, then regenerate bindings.
3. Implement the generated Swift view spec and inherited renderer view contract. Own the UIKit view and layout node, choose supported children, and preserve shared frame, style and gesture behavior. Supply explicit layout dimensions or intrinsic measurement for the component's content. For intrinsic measurement, create the node with `LayoutNode(measure:)` on iOS and pass a `LayoutNode.Measure` to `ViewState` on Android. Call `layoutNode.markDirty()` in the prop setters that change the content's size. When the size changes outside a React update, such as while the user types, call the view's `invalidateLayout()` on iOS and `nativeState.invalidateLayout()` on Android.
4. Define public React props, augment `ViewDefinitionMap` with a unique host name, and use `registerView` with a native factory and prop setters. Include `viewPropsSetters` for shared layout, style and gestures. Export the component and render it in the app.
5. Keep hybrid gesture owners in typed stored state. Break callback cycles and release subscriptions on removal or disposal. Preserve callback reuse when merely detaching a reusable view. Validate the relevant mount, update and unmount behavior.

## Validate

Run `bun run nitro-ui prepare` after spec, configuration or dependency changes, then the app's typecheck and builds for its supported platforms. Use the CLI's pinned Nitrogen dependency through preparation. Swift and Kotlin edits compile from the linked source directories.

Exercise the feature in the app: call the service from JavaScript, or mount the custom React component and verify its native content and prop updates. Check event delivery and cleanup when the feature adds callbacks or subscriptions. Preserve app-owned Xcode settings and delegate customizations throughout.
