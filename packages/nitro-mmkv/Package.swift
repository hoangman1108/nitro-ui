// swift-tools-version: 6.4

import Foundation
import PackageDescription

let name = "NitroStorage"
let generated = "nitrogen/generated"
let publicHeaders = "\(generated)/apple/c++/include"
let sources = [
  "cpp", "ios", "\(generated)/shared/c++", "\(generated)/apple/c++",
  "\(generated)/apple/\(name)Autolinking.cpp",
]

// Bare-host integration. Nitrogen generates the bindings; this manifest owns the targets.
let package = Package(
  name: name,
  platforms: [.iOS(.v16), .macOS(.v13)],
  products: [.library(name: name, targets: [name])],
  dependencies: [
    .package(path: "../nitro-core"),
    .package(url: "https://github.com/Tencent/MMKV.git", exact: "2.4.2")
  ],
  targets: [
    .target(
      name: name,
      dependencies: [
        .product(name: "NitroModules", package: "nitro-core"),
        .product(name: "MMKVAppExtension-static", package: "MMKV"),
      ],
      path: ".",
      exclude: excludes(keeping: sources) + ["\(publicHeaders)/module.modulemap"],
      sources: sources,
      publicHeadersPath: publicHeaders,
      cxxSettings: [
        .define("DEBUG", .when(configuration: .debug)),
        .define("NDEBUG", .when(configuration: .release)),
        .disableWarning("nullability-extension"),
        .headerSearchPath("cpp/include"),
        .headerSearchPath("\(generated)/shared/c++/include"),
        // MMKVCore compiles its Apple API as Objective-C++, including the key overloads.
        .unsafeFlags(["-x", "objective-c++"]),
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
  let root = URL(fileURLWithPath: Context.packageDirectory)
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
