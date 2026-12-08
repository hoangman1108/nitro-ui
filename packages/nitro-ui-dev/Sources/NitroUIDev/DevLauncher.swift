#if DEBUG
import Foundation
import UIKit

/// Lets an app load its Debug bundle without running an embedded JavaScript client.
@MainActor
public enum DevLauncher {
  public static func bind(to scene: UIWindowScene) {
    DevTools.scene = scene
  }

  public static func unbind(from scene: UIWindowScene) {
    if DevTools.scene === scene {
      DevMenu.shared.hide()
      PerformanceMonitor.shared.remove()
      DevTools.scene = nil
    }
  }

  public static func show(onOpen: @escaping (String, Bool) -> Void) {
    Launcher.shared.show(onOpen: onOpen, onClose: nil)
  }

  public static func hide() {
    Launcher.shared.hide()
  }

  public static func showLoading() {
    ReloadAnimation.shared.show(mode: .reload)
  }

  public static func hideLoading() {
    ReloadAnimation.shared.hide()
  }

  public static func showBuildError(_ message: String, title: String) {
    ErrorSheet.shared.showBuildError(message, title: title)
  }

  public static func prepareSession(serverURL: String, fromCache: Bool) {
    DevSession.shared.session = (serverURL: serverURL, fromCache: fromCache, appLoaded: false)
  }

  public static func markAppLoaded() {
    Launcher.shared.markAppLoaded()
  }
}
#endif
