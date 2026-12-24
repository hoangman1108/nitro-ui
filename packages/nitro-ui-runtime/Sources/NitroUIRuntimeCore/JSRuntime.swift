internal import CxxStdlib
public import Foundation
internal import NitroModules
internal import NitroUIRuntimeCoreCxx

/// A Hermes runtime with Nitro and the core HybridObjects, such as timers, logging and `URL`.
/// Pass modules for everything else the JavaScript uses.
/// JavaScript runs on the main thread so it can call UIKit synchronously.
@MainActor
public final class JSRuntime {
  private var runtime: margelo.nitro.runtime.JSRuntime
  private let bundle: Bundle

  /// Creates a runtime for JavaScript that uses the given modules.
  ///
  /// HybridClasses are registered for the whole process. A module that another runtime registered is
  /// also available here, so don't use the list to keep JavaScript away from native code.
  ///
  /// - Parameters:
  ///   - modules: `.app` for a NitroUI app, or only what the JavaScript needs if it shows no UI.
  ///   - bundle: The bundle that `prepareJavaScript(fromFile:)` resolves paths against.
  public init(modules: [RuntimeModule], bundle: Bundle = .main) {
    for module in modules { module.registerHybridClasses() }
    // Only the UI module has bindings. Listing it twice must not install them twice.
    let bindings = modules.lazy.compactMap(\.bindings).first
    self.bundle = bundle
    self.runtime = margelo.nitro.runtime.JSRuntime(bindings ?? margelo.nitro.runtime.RuntimeBindings())
  }

  // Destroy the C++ runtime on the same thread as its dispatcher and JS entries.
  isolated deinit {}

  /// Queues a full garbage collection on the main thread, blocking it during collection.
  public func handleMemoryPressure() {
    self.runtime.handleMemoryPressure()
  }

  /// Prepares a bundle resource for later execution, throwing on loading or parsing errors.
  public func prepareJavaScript(fromFile path: String) throws -> PreparedJavaScript {
    let resolvedPath = resolveFilePath(path)
    let result = self.runtime.prepareJavaScriptFromFile(std.string(resolvedPath))
    if result.hasError() {
      throw RuntimeError.from(cppError: result.error())
    }
    return PreparedJavaScript(value: result.copyValue())
  }

  /// Executes prepared JavaScript and returns its stringified result.
  public func runPreparedJavaScript(preparedJavaScript: PreparedJavaScript) throws -> String {
    let result = self.runtime.runPreparedJavaScript(preparedJavaScript.value)
    if result.hasError() {
      throw RuntimeError.from(cppError: result.error())
    }
    return String(result.copyValue())
  }

  /// Executes a local JavaScript file and uses the source URL in stack traces.
  public func runJavaScript(fromFileURL fileURL: URL, sourceURL: URL) throws -> String {
    guard fileURL.isFileURL else { throw URLError(.badURL) }
    let result = self.runtime.runJavaScriptFromFile(std.string(fileURL.path), std.string(sourceURL.absoluteString))
    if result.hasError() {
      throw RuntimeError.from(cppError: result.error())
    }
    return String(result.copyValue())
  }

  private func resolveFilePath(_ path: String) -> String {
    return bundle.bundleURL.appendingPathComponent(path).path
  }
}
