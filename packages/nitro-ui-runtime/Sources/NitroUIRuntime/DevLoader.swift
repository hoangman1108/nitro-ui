public import UIKit

/// Loads the app's JavaScript from a dev server instead of its bundle. nitro-ui-dev sets one in Debug builds.
@MainActor
public protocol DevLoader: AnyObject {
  /// Shows the launcher, and calls `onAppLoaded` each time the app's JavaScript has run in a runtime with `modules`.
  func showLauncher(modules: [RuntimeModule], onAppLoaded: @escaping () -> Void)
  func handleMemoryPressure()
  func bind(to scene: UIWindowScene)
  func unbind(from scene: UIWindowScene)
}
