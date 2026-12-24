// swift-tools-version: 6.4

import PackageDescription

let core: Target.Dependency = .product(name: "NitroUIRuntimeCore", package: "nitro-ui-runtime")
let networking: Target.Dependency = .product(name: "NitroUIRuntimeNetworking", package: "nitro-ui-runtime")
let swiftSettings: [SwiftSetting] = [.interoperabilityMode(.Cxx)]

// HybridClasses are registered for the whole process. Each test target runs in its own, and the core
// tests don't link networking, so no test order can register it there.
let package = Package(
    name: "NitroUIRuntimeTests",
    platforms: [.iOS(.v16)],
    dependencies: [.package(path: "../../../nitro-ui-runtime"), .package(path: "../../../nitro-ui-core")],
    targets: [
        .target(
            name: "RuntimeTestSupport",
            dependencies: [core],
            // Bundled by `scripts/testRuntime.ts` from `tests/core` and `tests/networking`.
            resources: [.copy("Bundles")],
            swiftSettings: swiftSettings
        ),
        .testTarget(name: "CoreTests", dependencies: ["RuntimeTestSupport", core, .product(name: "NitroUICore", package: "nitro-ui-core")], swiftSettings: swiftSettings),
        .testTarget(
            name: "NetworkingTests",
            dependencies: ["RuntimeTestSupport", core, networking],
            swiftSettings: swiftSettings
        ),
    ],
    cxxLanguageStandard: .cxx20
)
