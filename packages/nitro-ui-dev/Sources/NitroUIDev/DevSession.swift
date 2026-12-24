#if DEBUG
import Foundation
import NitroUIRuntime

/// The server a Debug runtime loaded from, and the bundle it runs.
struct DevSessionState {
  let serverURL: String
  /// Missing when an older dev server sent no versions.
  let bundleID: String?
  /// Whether the stored bundle runs because the server didn't answer.
  let isOffline: Bool
  var isAppLoaded = false
}

/// Owns the Debug runtime and the selected server across reloads.
@MainActor
public final class DevSession {
  public static let shared = DevSession()

  private var runtime: JSRuntime?
  private var modules: [RuntimeModule] = []
  private var loadTask: Task<Void, Never>?
  private var loadGeneration = 0
  private var onAppLoaded: (() -> Void)?
  var pendingServer: String?
  var session: DevSessionState?
  var isReloading = false {
    didSet { if isReloading == false { ErrorSheet.shared.present() } }
  }

  private init() {}

  public func handleMemoryPressure() {
    runtime?.handleMemoryPressure()
  }

  public func showLauncher(modules: [RuntimeModule], onAppLoaded: @escaping () -> Void) {
    self.modules = modules
    self.onAppLoaded = onAppLoaded
    loadTask?.cancel()
    loadGeneration += 1
    DevLauncher.show { [weak self] url in
      self?.load(from: url)
    }
  }

  private func load(from serverURL: String) {
    loadTask?.cancel()
    loadGeneration += 1
    let generation = loadGeneration
    // The request starts now instead of once the main actor is free, so it overlaps the app's launch work.
    let download = Task.detached(priority: .userInitiated) { try await DevBundleLoader.load(from: serverURL) }
    DevLauncher.hide()
    DevLauncher.showLoading()
    loadTask = Task { [weak self] in
      guard let self else {
        download.cancel()
        return
      }
      do {
        let load = try await withTaskCancellationHandler {
          try await download.value
        } onCancel: {
          download.cancel()
        }
        guard Task.isCancelled == false, generation == self.loadGeneration else { return }
        guard let base = URL(string: serverURL) else { throw URLError(.badURL) }
        let next = JSRuntime(modules: modules)
        DevLauncher.prepareSession(serverURL: serverURL, bundleID: load.bundleID, isOffline: load.isOffline)
        do {
          _ = try next.runJavaScript(fromFileURL: load.client, sourceURL: base.appendingPathComponent("client.js"))
        } catch {
          ErrorSheet.shared.showLoadError(error.localizedDescription, title: "Dev Client Error")
          showLauncher(modules: modules, onAppLoaded: onAppLoaded ?? {})
          return
        }
        guard Task.isCancelled == false, generation == loadGeneration else { return }
        // A build error replaces the runtime without calling onAppLoaded.
        if runtime != nil {
          NitroUIAppDelegate.detachRoots()
        }
        runtime = next
        switch load {
        case .ready(_, let app, _):
          do {
            _ = try next.runJavaScript(fromFileURL: app, sourceURL: base.appendingPathComponent("app.js"))
            DevLauncher.markAppLoaded()
            onAppLoaded?()
          } catch {
            ErrorSheet.shared.show(error.localizedDescription, title: "Bundle Error")
            return
          }
          // A test run's server is the harness's own, so its bundle stays out of the saved list.
          guard serverURL != Launcher.testServerURL else { return }
          do {
            try await DevBundleLoader.save(load, from: serverURL)
          } catch {
            print("Could not cache Debug bundle:", error)
          }
        case .buildError(_, let title, let message):
          DevLauncher.showBuildError(message, title: title)
        }
      } catch {
        guard Task.isCancelled == false, generation == self.loadGeneration else { return }
        ErrorSheet.shared.showLoadError(error.localizedDescription, title: "Dev Server Error")
        showLauncher(modules: modules, onAppLoaded: onAppLoaded ?? {})
      }
    }
  }
}
#endif
