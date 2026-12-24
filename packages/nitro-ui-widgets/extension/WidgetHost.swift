import Foundation
internal import NitroUIRuntimeCore
internal import NitroWidgets
import os

/// Runs the widget extension's JavaScript in a runtime without the UI, once per process.
/// The script creates a provider for each widget.
@MainActor
final class WidgetHost {
  /// The host generated widget declarations use. `nitro-ui prepare` configures it.
  static let shared = WidgetHost()

  private var modules: [RuntimeModule] = []
  private var runtime: JSRuntime?
  /// Calls into JavaScript that haven't finished, including ones past their deadline.
  private var activeCalls = 0
  private var memoryPressure: (any DispatchSourceMemoryPressure)?

  private init() {
    // Widget extensions have a small memory limit. Collect garbage when memory runs low, and drop the
    // runtime when it is critical and idle. The next request loads it again.
    let source = DispatchSource.makeMemoryPressureSource(eventMask: [.warning, .critical], queue: .main)
    source.setEventHandler { [weak self] in
      MainActor.assumeIsolated {
        guard let self, let source = self.memoryPressure else { return }
        self.handleMemoryPressure(critical: source.data.contains(.critical))
      }
    }
    source.resume()
    memoryPressure = source
  }

  /// Loads the runtime if needed and tracks a call into JavaScript, so the runtime isn't unloaded while it runs.
  func track<T>(_ call: () async throws -> T) async throws -> T {
    try loadIfNeeded()
    activeCalls += 1
    defer { activeCalls -= 1 }
    return try await call()
  }

  private func handleMemoryPressure(critical: Bool) {
    guard let runtime else { return }
    if critical && activeCalls == 0 {
      // Providers hold JavaScript callbacks, so they go with the runtime.
      WidgetProviders.removeAll()
      self.runtime = nil
      widgetLogger.notice("Unloaded the widget runtime under critical memory pressure.")
      return
    }
    runtime.handleMemoryPressure()
  }

  /// Sets the native modules that the extension's JavaScript uses.
  func configure(modules: [RuntimeModule]) {
    self.modules = modules
  }

  func loadIfNeeded() throws {
    if runtime != nil { return }
    #if DEBUG
    let resource = "widgets.js"
    #else
    let resource = "widgets.hbc"
    #endif
    let url = Bundle.main.bundleURL.appendingPathComponent(resource)
    #if NITRO_DEBUG
    let before = MemoryFootprint.current
    let start = ContinuousClock.now
    #endif
    let runtime = JSRuntime(modules: modules)
    do {
      _ = try runtime.runJavaScript(fromFileURL: url, sourceURL: url)
    } catch {
      WidgetProviders.removeAll()
      throw error
    }
    self.runtime = runtime
    #if NITRO_DEBUG
    let elapsed = ContinuousClock.now - start
    widgetLogger.info("Ran \(resource, privacy: .public) in \(elapsed, privacy: .public); footprint \(before.formatted, privacy: .public) -> \(MemoryFootprint.current.formatted, privacy: .public)")
    #endif
  }
}

let widgetLogger = Logger(subsystem: "com.margelo.nitro-ui.widgets", category: "host")

#if NITRO_DEBUG
/// The process's physical footprint, which the system compares with the extension's memory limit.
struct MemoryFootprint {
  let bytes: UInt64

  static var current: MemoryFootprint {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
    let status = withUnsafeMutablePointer(to: &info) {
      $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
        task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
      }
    }
    return MemoryFootprint(bytes: status == KERN_SUCCESS ? info.phys_footprint : 0)
  }

  var formatted: String {
    String(format: "%.1f MB", Double(bytes) / 1_048_576)
  }
}
#endif
