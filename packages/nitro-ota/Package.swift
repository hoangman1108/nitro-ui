// swift-tools-version: 6.4

import Foundation
import PackageDescription

let name = "NitroOTA"
let openssl = URL(fileURLWithPath: Context.packageDirectory)
  .deletingLastPathComponent().appendingPathComponent("app-quickcrypto/ios/openssl").path
let generated = "nitrogen/generated"
let publicHeaders = "\(generated)/apple/c++/include"
let cxxSources = [
  "cpp/HybridOTA.cpp",
  "cpp/OTAHbcValidator.cpp",
  "cpp/OTAPatcher.cpp",
  "cpp/OTASha256.cpp",
  "cpp/OTAStore.cpp",
  "ios/OTAPlatformApple.mm",
  "\(generated)/shared/c++",
  "\(generated)/apple/c++",
  "\(generated)/apple/\(name)Autolinking.cpp",
]

let package = Package(
  name: name,
  platforms: [.iOS(.v16)],
  products: [
    .library(name: name, targets: [name, "\(name)Host"]),
  ],
  dependencies: [
    .package(path: "../nitro-core"),
    .package(path: "../app-quickcrypto"),
    .package(path: "../nitro-ui-renderer"),
    .package(path: "../nitro-ui-runtime"),
  ],
  targets: [
    .target(
      name: "\(name)Bridge",
      path: "ios/bridge",
      publicHeadersPath: "include"
    ),
    .target(
      name: name,
      dependencies: [
        .target(name: "\(name)Bridge"),
        .product(name: "NitroBundleStorage", package: "nitro-ui-runtime"),
        .product(name: "QuickCrypto", package: "app-quickcrypto"),
        .product(name: "NitroModules", package: "nitro-core"),
      ],
      path: ".",
      exclude: excludes(keeping: cxxSources) + ["\(publicHeaders)/module.modulemap"],
      sources: cxxSources,
      publicHeadersPath: publicHeaders,
      cxxSettings: [
        .define("DEBUG", .when(configuration: .debug)),
        .define("NDEBUG", .when(configuration: .release)),
        .disableWarning("nullability-extension"),
        .unsafeFlags(["-I", "\(openssl)/include", "-include", "\(openssl)/quickcrypto_openssl_prefix.h"]),
        .headerSearchPath("cpp/include"),
        .headerSearchPath("ios/bridge/include"),
        .headerSearchPath("\(generated)/shared/c++/include"),
      ],
      linkerSettings: [
        .linkedLibrary("z"),
      ]
    ),
    .target(
      name: "\(name)Host",
      dependencies: [
        .target(name: "\(name)Bridge"),
        .product(name: "NitroUIRenderer", package: "nitro-ui-renderer"),
        .product(name: "NitroUIRuntime", package: "nitro-ui-runtime"),
      ],
      path: "ios/Swift",
      swiftSettings: [
        .enableUpcomingFeature("InternalImportsByDefault"),
        .enableUpcomingFeature("MemberImportVisibility"),
        .interoperabilityMode(.Cxx),
      ]
    ),
  ],
  cxxLanguageStandard: .cxx20
)

func excludes(keeping sources: [String]) -> [String] {
  var parents: Set<String> = [""]
  for source in sources {
    var components = source.split(separator: "/").dropLast()
    while !components.isEmpty {
      parents.insert(components.joined(separator: "/"))
      components = components.dropLast()
    }
  }
  let root = URL(fileURLWithPath: Context.packageDirectory).appendingPathComponent(".")
  return parents.sorted().flatMap { parent in
    let entries =
      (try? FileManager.default.contentsOfDirectory(
        atPath: root.appendingPathComponent(parent).path)) ?? []
    return entries.sorted().compactMap { entry in
      let entryPath = parent.isEmpty ? entry : "\(parent)/\(entry)"
      return entry.hasPrefix(".") || sources.contains(entryPath) || parents.contains(entryPath)
        ? nil : entryPath
    }
  }
}
