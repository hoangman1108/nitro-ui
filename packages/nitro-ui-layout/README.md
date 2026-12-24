# NitroUI layout

NitroUI selects one native layout provider when preparing the app. Apps use Lynx Starlight by default. To use Yoga, install `nitro-ui-layout-yoga` as an app dependency and set the package name in `app.json`.

```json
{
  "name": "MyApp",
  "layoutEngine": "nitro-ui-layout-yoga"
}
```

Run `bun run nitro-ui prepare` and rebuild the native app. The example already declares Yoga as a development dependency, so you can switch it with the same setting. An explicitly configured package must be installed and export its `package.json`.

If your custom view previously exposed `yogaNodePtr`, update it to expose `layoutNodePtr` from its native layout node. Renderer extensions that used `getViewYogaNode(view)` can call `getViewLayoutNode(view)` and pass the opaque handle to the shared layout API. Rebuild custom native modules with the updated view spec.

## Provider contract

A provider implements the C functions declared in [Layout.h](include/NitroLayout/Layout.h). The common library supplies the opaque-handle conversion and null handle. On Apple, the provider exposes the SwiftPM library product `NitroLayoutProvider` and depends on the common `NitroLayout` product from the sibling `../nitro-ui-layout` package. On Android it exposes the CMake target `NitroLayoutProvider` and links to `NitroLayout`.

Each native view owns its node. A parent borrows its children. The renderer passes tree mutations and changed layout styles to the engine. A native measurement callback supplies intrinsic content sizes in points. After each solve the provider visits pending results and calls the owning views synchronously to apply frames and content insets. A native view whose content changes size outside a renderer pass calls `NLLayoutIfNeeded`, which solves the root above its node again with that root's last viewport and applies the result. Intrinsic portal roots use undefined viewport dimensions and a local origin of (0, 0). Providers handle dirty tracking and pixel rounding internally.

The shared Static Hermes unit exposes `globalThis.nitroLayout`. Provider selection changes the native link target, so the renderer and its production Hermes bytecode can be shared across builds.

## Build the bindings

Run `bun run --cwd packages/nitro-ui-layout build` from the repository root after installing workspace dependencies. The build regenerates the declarations and `Generated/nitroLayout.c` from the common C header.

[Starlight provider](../nitro-ui-layout-starlight) · [Yoga provider](../nitro-ui-layout-yoga)
