internal import Foundation
public import NitroUIRenderer
internal import NitroUIErrors
internal import NitroUIRuntimeCxx
public import UIKit

/// Runs the app's JavaScript and reloads it in a new runtime.
open class NitroUIAppDelegate: UIResponder, UIApplicationDelegate, @MainActor RuntimeReloadableAppDelegate {
  public static var devLoader: (any DevLoader)?

  /// The native code the app's JavaScript can use. Override it to add your own:
  /// `.app + .installed` has NitroUI's modules and every native library the CLI found.
  open var runtimeModules: [RuntimeModule] {
    return .app
  }

  public static var otaBundleProvider: (any OTABundleProvider)? {
    didSet {
      NitroUIAdvanceBootGeneration()
      updateErrorObserver(installed: otaBundleProvider != nil)
    }
  }

  private var runtime: JSRuntime?
  internal private(set) var activeBundle: OTABundleDescriptor?
  private var hasNotifiedForegroundLaunch = false

  open func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    if let devLoader = Self.devLoader {
      devLoader.showLauncher(modules: runtimeModules) { [weak self] in self?.mountRoots() }
    } else {
      runJavaScript()
    }
    return true
  }

  open func application(
    _ application: UIApplication,
    configurationForConnecting connectingSceneSession: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    return UISceneConfiguration(name: "Default Configuration", sessionRole: connectingSceneSession.role)
  }

  open func applicationDidReceiveMemoryWarning(_ application: UIApplication) {
    if let devLoader = Self.devLoader {
      devLoader.handleMemoryPressure()
    } else {
      runtime?.handleMemoryPressure()
    }
  }

  public func reloadRuntime() {
    // JavaScript calls this, so the old runtime is replaced after the call returns.
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      if let devLoader = Self.devLoader {
        devLoader.showLauncher(modules: self.runtimeModules) { [weak self] in self?.mountRoots() }
        return
      }
      self.teardownRuntime()
      self.runJavaScript()
      self.mountRoots()
      self.notifyActiveForegroundSceneIfNeeded()
    }
  }

  internal func notifyForegroundLaunchIfNeeded(for scene: UIWindowScene) {
    guard Self.devLoader == nil else { return }
    guard !hasNotifiedForegroundLaunch, let bundle = activeBundle else { return }
    guard ProcessInfo.processInfo.environment["ActivePrewarm"] != "1" else { return }
    guard scene.activationState == .foregroundActive else { return }
    hasNotifiedForegroundLaunch = true
    Self.otaBundleProvider?.notifyForegroundLaunch(bundle: bundle)
  }

  internal func mountScene(_ windowScene: UIWindowScene, delegate: NitroUISceneDelegate) {
    do {
      try delegate.mountRootThrowing(in: windowScene)
    } catch {
      recoverFromLaunchFailure(error, mountScenes: true)
    }
  }

  private func recoverFromLaunchFailure(_ error: any Error, mountScenes: Bool) {
    guard let firstFailed = activeBundle, firstFailed.isOTA else {
      fatalError("Could not start NitroUI: \(error)")
    }
    let embedded = embeddedBundleDescriptor()
    teardownRuntime()
    let candidate = Self.otaBundleProvider?.handleLaunchFailure(bundle: firstFailed, error: error)

    // Try one other release at most before returning to the embedded bundle.
    if let candidate, candidate.isOTA, candidate != firstFailed {
      do {
        try startBundle(candidate, mountScenes: mountScenes)
        return
      } catch {
        teardownRuntime()
        _ = Self.otaBundleProvider?.handleLaunchFailure(bundle: candidate, error: error)
      }
    }

    do {
      try startBundle(embedded, mountScenes: mountScenes)
    } catch {
      fatalError("Could not start embedded NitroUI bundle: \(error)")
    }
  }

  /// Unmount all roots while the outgoing runtime can still run their cleanup callbacks.
  public static func detachRoots() {
    autoreleasepool {
      for scene in UIApplication.shared.connectedScenes {
        guard let delegate = scene.delegate as? NitroUISceneDelegate else { continue }
        delegate.detachRoot()
      }
      RegisterRootCallback.clear()
    }
  }

  private func teardownRuntime() {
    Self.detachRoots()
    OTAAssetRegistry.clearCaches()
    // Release the previous VM and its memory-mapped bundle before allocating the next one.
    runtime = nil
    activeBundle = nil
    hasNotifiedForegroundLaunch = false
  }

  private func mountRoots() {
    do {
      try mountConnectedScenesThrowing()
    } catch {
      recoverFromLaunchFailure(error, mountScenes: true)
    }
  }

  private func mountConnectedScenesThrowing() throws {
    for scene in UIApplication.shared.connectedScenes {
      guard let windowScene = scene as? UIWindowScene, let delegate = scene.delegate as? NitroUISceneDelegate else {
        continue
      }
      try delegate.mountRootThrowing(in: windowScene)
    }
  }

  private func notifyActiveForegroundSceneIfNeeded() {
    for scene in UIApplication.shared.connectedScenes {
      guard let windowScene = scene as? UIWindowScene, windowScene.activationState == .foregroundActive else {
        continue
      }
      notifyForegroundLaunchIfNeeded(for: windowScene)
      return
    }
  }

  private func embeddedBundleDescriptor() -> OTABundleDescriptor {
    #if DEBUG
    let file = "main.js"
    #else
    let file = "main.hbc"
    #endif
    let fileURL = Bundle.main.bundleURL.appendingPathComponent(file)
    let sourceURL = URL(string: "app:///\(file)") ?? fileURL
    return OTABundleDescriptor(fileURL: fileURL, sourceURL: sourceURL, isOTA: false)
  }

  private func runJavaScript() {
    do {
      try startBundle(nil, mountScenes: false)
    } catch {
      recoverFromLaunchFailure(error, mountScenes: false)
    }
  }

  private func startBundle(_ requested: OTABundleDescriptor?, mountScenes: Bool) throws {
    // A reload or a second boot attempt can reuse the same provider.
    NitroUIAdvanceBootGeneration()
    // Creating the runtime registers app modules, including the OTA provider.
    let nextRuntime = JSRuntime(modules: runtimeModules)
    runtime = nextRuntime
    let bundle: OTABundleDescriptor
    if let requested {
      bundle = requested
      if !requested.isOTA { Self.otaBundleProvider?.willBootEmbedded() }
    } else {
      let embedded = embeddedBundleDescriptor()
      bundle = Self.otaBundleProvider?.resolveBundle(embeddedFileURL: embedded.fileURL) ?? embedded
    }
    activeBundle = bundle
    _ = try nextRuntime.runJavaScript(fromFileURL: bundle.fileURL, sourceURL: bundle.sourceURL)
    if mountScenes {
      try mountConnectedScenesThrowing()
      notifyActiveForegroundSceneIfNeeded()
    }
  }

  private nonisolated static func updateErrorObserver(installed: Bool) {
    if installed {
      nitroui.UncaughtErrorReporter.setObserver { sourcePtr, messagePtr in
        let generation = NitroUICurrentBootGeneration()
        let source = sourcePtr.map { String(cString: $0) } ?? "Runtime"
        let message = messagePtr.map { String(cString: $0) } ?? "Unknown error"
        Task { @MainActor in
          guard generation == NitroUICurrentBootGeneration() else { return }
          NitroUIAppDelegate.otaBundleProvider?.reportUncaughtError(source: source, message: message)
        }
      }
    } else {
      nitroui.UncaughtErrorReporter.setObserver(nil)
    }
  }
}
