# NitroUI Hermes

An Apple Swift package that builds **Hermes `static_h` at `563b73fc86`** and its matching
JSI implementation directly from the `hermes/` Git submodule. This pins the upstream
development branch, whose package version is `260318099.0.0`. Requires Swift 6.4
(Xcode 27), and supports iOS 16+ and macOS 12+ on 64-bit Apple architectures.

The `Hermes` library product includes the JavaScript compiler and VM, Hades GC,
Unicode support, and Apple's `Intl` implementation. It can evaluate JavaScript
source and compatible Hermes bytecode. The experimental JIT, Boost.Context, and
debugger are disabled. There is no React Native dependency or prebuilt framework.

## Use

Initialize the pinned submodule after cloning the repository:

```sh
git submodule update --init --recursive
```

Add `packages/nitro-hermes` as a local package in Xcode and link the `Hermes`
product. In another package, declare a local package dependency:

```swift
dependencies: [
    .package(path: "../nitro-hermes"),
],
targets: [
    .target(
        name: "MyRuntime",
        dependencies: [.product(name: "Hermes", package: "nitro-hermes")]
    ),
]
```

For libraries that only need JSI, depend on the `HermesJSI` product instead. It
provides `<jsi/jsi.h>` and the matching JSI implementation without building the
Hermes VM.

The upstream C++ API is available from C++ and Objective-C++:

```cpp
#include <hermes/hermes.h>

auto runtime = facebook::hermes::makeHermesRuntime();
auto result = runtime->evaluateJavaScript(
    std::make_shared<facebook::jsi::StringBuffer>("6 * 7"), "example.js");
// result.asNumber() == 42
```

The example app uses a small Objective-C++ bridge to call this API from Swift.
Runtime access must stay on one thread at a time. Destroy JSI values before their
runtime, and use a bytecode compiler from the same Hermes version.

## Build inputs

`Package.swift` declares the source files, definitions, and include paths for the
pinned Hermes revision. SwiftPM compiles those files directly, preserving the
exception and RTTI boundaries between components.
The package uses C++17, matching this Hermes revision. Internal symbols remain
visible across SwiftPM's intermediate target links; the final app link can strip
unused code.
SwiftPM builds Hermes' internal JavaScript, including promises and iterator
helpers, from the checked-in Static Hermes unit `Generated/internal_unit.c`.
Android builds the same native unit through upstream CMake. Extension JavaScript
uses bytecode. The generated headers, extension bytecode, and typed-library data
are also checked in. Public headers are relative symlinks into the submodule.

The package uses compiler flags to preserve Hermes' aliasing, exception, and RTTI
requirements. Warning settings use SwiftPM's typed APIs. The remaining unsafe
flags are supported in versioned dependencies with `swift-tools-version` 6.2 or
later; this package requires 6.4.

After changing the Hermes submodule, review the source lists and build settings
in `Package.swift` against upstream CMake, update `HERMES_RELEASE_VERSION`, and
regenerate the configuration headers, native builtins, extension bytecode,
typed-library data, and header links on macOS:

```sh
brew install cmake ninja
python3 scripts/generate.py
```

The generator requires Python 3.9+ and builds the pinned host compilers
`shermes` and `hermesc`.
Commit the updated submodule pin, manifest, generated files, and header symlinks
together.

Rebuild the matching Static Hermes compiler and regenerate its native units after
an upgrade. For the layout bridge, run these commands from the repository root:

```sh
bun run --cwd packages/nitro-hermes build
bun run --cwd packages/nitro-ui-layout build
```

Commit changes to `packages/nitro-ui-layout/Generated/nitroLayout.c` with the Hermes
upgrade, then rebuild the app so that the generated C and VM use matching headers.
Recompile any persisted Hermes bytecode with the matching compiler as well.

## Verification

The root `bun install` prepares the two executables for the current host. It reuses the matching
workspace binaries or installs the published compiler package. For a new Hermes version, it builds
the compilers from the pinned submodule with CMake, Ninja, and Clang, or with CMake and Visual Studio on Windows. To run that step by itself:

```sh
bun run --cwd packages/nitro-hermes build
```

The build writes `shermes` and `hermesc` to `compilers/<host>/bin/`. The root
workspace build then runs the layout package build, which consumes `shermes`.
`packages/bundler` uses `hermesc` to compile application bytecode. For Release
builds it also uses `shermes` to compile React and the renderer to C for Xcode
or the Android NDK to build and link.

The host build applies [Hermes #2411](https://github.com/meta/hermes/pull/2411)
to a build-directory copy of `LiteralBufferBuilder.cpp`. This fixes OTA compilation
with `-base-bytecode` when objects share keys but have different prototypes.
The compiler package version includes the patch. The submodule stays clean.

Build tooling can depend on the `nitro-hermes` workspace package and import
its paths without knowing where this package lives in the repository:

```ts
import {
  hermesSourceDirectory,
  hermesBuildDirectory,
  shermesPath,
  hermescPath,
} from 'nitro-hermes';
```

These exports provide paths for Bun build scripts. Importing them does not build
or load the native Hermes runtime.

From this package directory, run the native smoke test:

```sh
swift run HermesSmokeTest
```

It checks JavaScript evaluation, `Intl`, collections, Promise microtasks, and
JavaScript exceptions crossing the JSI boundary.

To run the same test with AddressSanitizer and UndefinedBehaviorSanitizer, using
the exclusions required by upstream's RTTI configuration and Apple toolchains:

```sh
UBSAN_OPTIONS=halt_on_error=1 swift run \
  --sanitize address --sanitize undefined \
  -Xcxx -DHERMES_UBSAN -Xcxx -fno-sanitize=vptr,function \
  -Xcc -fno-sanitize-recover=undefined HermesSmokeTest
```

From the repository root, build the example app:

```sh
xcodebuild \
  -project 'apps/example/NitroUI Example.xcodeproj' \
  -scheme 'NitroUI Example' \
  -configuration Debug \
  -destination 'generic/platform=iOS Simulator' \
  CODE_SIGNING_ALLOWED=NO build
```

On launch, the app evaluates JavaScript and displays native row and
column layouts through the renderer.
