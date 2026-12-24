internal import Foundation
internal import NitroModules
internal import UIKit

final class SplashScreenWindow: UIWindow {
  /// Posted when the window's interface style changes. The object is the window.
  static let colorSchemeDidChangeNotification = Notification.Name("NitroUIColorSchemeDidChange")
  /// The style set by `Appearance.setColorScheme`, so windows created later use it too.
  static var userInterfaceStyle = UIUserInterfaceStyle.unspecified

  private var splashScreen: (resourceName: String, controller: UIViewController)?
  private var closedListeners: [UUID: () -> Void] = [:]

  override init(windowScene: UIWindowScene) {
    super.init(windowScene: windowScene)
    overrideUserInterfaceStyle = Self.userInterfaceStyle
    if #available(iOS 17.0, *) {
      registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (window: SplashScreenWindow, _: UITraitCollection) in
        NotificationCenter.default.post(name: Self.colorSchemeDidChangeNotification, object: window)
      }
    }
  }

  required init?(coder: NSCoder) {
    fatalError("SplashScreenWindow is created in code.")
  }

  // registerForTraitChanges needs iOS 17, so iOS 16 reports changes here.
  override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
    super.traitCollectionDidChange(previousTraitCollection)
    // iOS 27 still calls this deprecated method, and registerForTraitChanges already reports the change.
    if #available(iOS 17.0, *) { return }
    guard traitCollection.userInterfaceStyle != previousTraitCollection?.userInterfaceStyle else { return }
    NotificationCenter.default.post(name: Self.colorSchemeDidChangeNotification, object: self)
  }

  func addOnClosedListener(_ listener: @escaping () -> Void) -> ListenerSubscription {
    let id = UUID()
    closedListeners[id] = listener
    return ListenerSubscription(remove: .native { [weak self] in
      self?.closedListeners.removeValue(forKey: id)
    })
  }

  /// Tells JavaScript the window is gone for good, once its scene disconnected.
  func close() {
    let currentListeners = Array(closedListeners.values)
    closedListeners.removeAll()
    for listener in currentListeners {
      listener()
    }
  }

  func showSplashScreen(resourceName: String) throws {
    guard splashScreen?.resourceName != resourceName else { return }
    let controller = try UIStoryboard.splashScreen(named: resourceName)
    guard let view = controller.view else {
      throw RuntimeError("Splash screen storyboard '\(resourceName)' requires an initial view.")
    }
    view.frame = bounds
    view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.accessibilityViewIsModal = true
    view.layer.zPosition = .greatestFiniteMagnitude
    splashScreen?.controller.view.removeFromSuperview()
    addSubview(view)
    splashScreen = (resourceName, controller)
  }

  func hideSplashScreen() {
    guard let screen = splashScreen else { return }
    layoutIfNeeded()
    screen.controller.view.removeFromSuperview()
    splashScreen = nil
  }
}
