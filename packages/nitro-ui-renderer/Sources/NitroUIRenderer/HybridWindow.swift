internal import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
internal import UIKit

final class HybridWindow: HybridWindowSpec {
  let window: UIWindow
  var screen: any HybridScreenSpec {
    return HybridScreen(screen: window.screen)
  }
  
  init(window: UIWindow) {
    self.window = window
    // The generated base initializer is empty. Wrapping this UIKit object cannot fail.
    try! super.init()
    // Observe keyboard visibility before the window's content can receive focus.
    _ = KeyboardDismissal.shared
  }
  
  convenience init(scene: any HybridWindowSceneSpec, rootViewController: any HybridViewControllerSpec) throws {
    let window = SplashScreenWindow(windowScene: scene.scene)
    window.rootViewController = rootViewController.viewController
    self.init(window: window)
  }
  
  func makeKeyAndVisible() throws {
    window.makeKeyAndVisible()
  }

  func showSplashScreen(resourceName: String) throws {
    guard let window = window as? SplashScreenWindow else {
      throw RuntimeError("Splash screens require a window created by NitroUI.")
    }
    try window.showSplashScreen(resourceName: resourceName)
  }

  func hideSplashScreen() throws {
    guard let window = window as? SplashScreenWindow else { return }
    window.hideSplashScreen()
  }

  func addOnClosedListener(listener: any Callback<(), Void>) throws -> ListenerSubscription {
    guard let window = window as? SplashScreenWindow else {
      throw RuntimeError("Closed listeners require a window created by NitroUI.")
    }
    return window.addOnClosedListener {
      do {
        try listener.callSync()
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }

  func dispose() {
    let window = window as? SplashScreenWindow
    window?.hideSplashScreen()
  }
}
