internal import Foundation
internal import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
internal import UIKit

final class HybridAppearance: HybridAppearanceSpec {
  private var listeners: [UUID: (ColorSchemeName) -> Void] = [:]
  private var observer: (any NSObjectProtocol)?

  override init() throws {
    try super.init()
    observer = NotificationCenter.default.addObserver(forName: SplashScreenWindow.colorSchemeDidChangeNotification, object: nil, queue: nil) { [weak self] notification in
      let window = notification.object as! UIWindow
      self?.emit(ColorSchemeName(window.traitCollection.userInterfaceStyle))
    }
  }

  deinit {
    NotificationCenter.default.removeObserver(observer!)
  }

  func getColorScheme() throws -> ColorSchemeName {
    let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene
    guard let window = scene?.windows.first else {
      throw RuntimeError("The color scheme is unknown until the app's first window is created.")
    }
    return ColorSchemeName(window.traitCollection.userInterfaceStyle)
  }

  func addOnColorSchemeChangedListener(listener: any Callback<ColorSchemeName, Void>) throws -> ListenerSubscription {
    let id = UUID()
    listeners[id] = { colorScheme in
      do {
        try listener.callSync(colorScheme)
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
    return ListenerSubscription(remove: .native { [weak self] in
      self?.listeners.removeValue(forKey: id)
    })
  }

  func setColorScheme(colorScheme: ColorSchemeOverride) throws {
    let style = UIUserInterfaceStyle(colorScheme)
    SplashScreenWindow.userInterfaceStyle = style
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    for window in scenes.flatMap(\.windows) {
      window.overrideUserInterfaceStyle = style
    }
  }

  private func emit(_ colorScheme: ColorSchemeName) {
    let currentListeners = Array(listeners.values)
    for listener in currentListeners {
      listener(colorScheme)
    }
  }
}

private extension ColorSchemeName {
  init(_ style: UIUserInterfaceStyle) {
    self = style == .dark ? .dark : .light
  }
}

private extension UIUserInterfaceStyle {
  init(_ colorScheme: ColorSchemeOverride) {
    switch colorScheme {
    case .light: self = .light
    case .dark: self = .dark
    case .auto: self = .unspecified
    }
  }
}
