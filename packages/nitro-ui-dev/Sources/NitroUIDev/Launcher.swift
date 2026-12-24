#if DEBUG
import NitroUIRuntime
import UIKit

/// Shows nearby dev servers and saved bundles.
@MainActor
final class Launcher: NSObject {
  static let shared = Launcher()
  private static let lastServerURLKey = "NitroUIDev.lastServerURL"
  private static let lastServerNameKey = "NitroUIDev.lastServerName"
  private static let launchArguments = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
  /// A server passed at launch, as in `simctl launch <device> <bundle> -NitroUIDevServerURL <url>`.
  /// It opens without the list, and the launcher remembers it like a tapped one. Only launch arguments set it.
  static let launchServerURL = launchArguments["NitroUIDevServerURL"] as? String
  /// The launch server, when `-NitroUITestRun YES` marks it as a test run's. The launcher saves nothing about it.
  static let testServerURL = launchArguments["NitroUITestRun"] as? String == "YES" ? launchServerURL : nil

  private var window: UIWindow?
  private var onOpen: ((String) -> Void)?
  private var onClose: (() -> Void)?
  private var shouldRestoreLastServer = true
  private var attemptedURL: String?
  var isVisible: Bool { window != nil }

  private override init() {
    super.init()
    // The first connection can fail before the scene is active.
    NotificationCenter.default.addObserver(
      self, selector: #selector(present), name: UIScene.didActivateNotification, object: nil
    )
  }

  func show(onOpen: @escaping (String) -> Void, onClose: (() -> Void)?) {
    let restoreLastServer = shouldRestoreLastServer
    shouldRestoreLastServer = false
    if let pendingServer = DevSession.shared.pendingServer {
      DevSession.shared.pendingServer = nil
      attemptedURL = pendingServer
      onOpen(pendingServer)
      return
    }
    if restoreLastServer, let url = Self.launchServerURL {
      if Self.testServerURL == nil { remember(url, name: nil) }
      attemptedURL = url
      onOpen(url)
      return
    }
    if restoreLastServer,
       let url = UserDefaults.standard.string(forKey: Self.lastServerURLKey) ?? DevBundleLoader.storedBundles().first?.source {
      attemptedURL = url
      onOpen(url)
      return
    }
    self.onOpen = onOpen
    self.onClose = onClose
    present()
  }

  func hide() {
    onOpen = nil
    onClose = nil
    guard let window else { return }
    let list = (window.rootViewController as? UINavigationController)?.topViewController as? LauncherViewController
    list?.stopBrowsing()
    window.isHidden = true
    self.window = nil
    DevTools.appWindow?.makeKey()
    ErrorSheet.shared.updateNotification()
  }

  private func close() {
    let onClose = self.onClose
    attemptedURL = nil
    hide()
    onClose?()
  }

  private func select(_ url: String, name: String?) {
    attemptedURL = url
    remember(url, name: name)
    onOpen?(url)
  }

  private func remember(_ url: String, name: String?) {
    UserDefaults.standard.set(url, forKey: Self.lastServerURLKey)
    UserDefaults.standard.set(name, forKey: Self.lastServerNameKey)
  }

  func markAppLoaded() {
    DevSession.shared.session?.isAppLoaded = true
    attemptedURL = nil
  }

  @objc private func present() {
    guard onOpen != nil, window == nil, let scene = DevTools.scene,
          scene.activationState == .foregroundActive else { return }

    Toast.shared.hide(animated: false)
    let close: (() -> Void)? = onClose == nil ? nil : { [weak self] in self?.close() }
    let reconnect = attemptedURL.flatMap { url in
      UserDefaults.standard.string(forKey: Self.lastServerNameKey).map { (name: $0, url: url) }
    }
    let list = LauncherViewController(bundles: DevBundleLoader.storedBundles(), reconnect: reconnect, onClose: close) { [weak self] url, name in
      self?.select(url, name: name)
    }
    // A plain window has no ⌘R; above the normal level, DevTools.appWindow skips it.
    let window = UIWindow(windowScene: scene)
    window.windowLevel = .normal + 1
    window.rootViewController = UINavigationController(rootViewController: list)
    self.window = window
    ErrorSheet.shared.updateNotification()
    window.makeKeyAndVisible()
  }
}
#endif
