import Foundation
import NitroUIRuntimeCore

/// Runs a JavaScript test bundle and waits until it sets `globalThis.result`.
@MainActor
public func runBundle(_ name: String, in runtime: JSRuntime) async throws -> String {
  let bundle = Bundle.module.bundleURL.appendingPathComponent("Bundles/\(name).js")
  _ = try runtime.runJavaScript(fromFileURL: bundle, sourceURL: bundle)

  let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).js")
  try "globalThis.result".write(to: file, atomically: true, encoding: .utf8)
  defer { try? FileManager.default.removeItem(at: file) }
  for _ in 0..<500 {
    let result = try runtime.runJavaScript(fromFileURL: file, sourceURL: file)
    if result != "pending" { return result }
    try await Task.sleep(for: .milliseconds(10))
  }
  throw TimeoutError(bundle: name)
}

struct TimeoutError: Error {
  let bundle: String
}
