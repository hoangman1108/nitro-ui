#if DEBUG
import UIKit

@MainActor
final class DevMenu: NSObject, UISheetPresentationControllerDelegate {
  static let shared = DevMenu()

  private var window: UIWindow?
  private weak var previousKeyWindow: UIWindow?
  private var content: DevMenuViewController?
  var onSwitchServer: (() -> Void)?
  var isConnected = false {
    didSet { content?.isConnected = isConnected }
  }
  var isVisible: Bool { window != nil }

  func toggle() {
    if isVisible { return hide() }
    guard onSwitchServer != nil, Launcher.shared.isVisible == false,
          DevSession.shared.isReloading == false,
          let session = DevSession.shared.session,
          let scene = DevTools.scene, scene.activationState == .foregroundActive else { return }

    let content = DevMenuViewController(
      serverURL: session.serverURL, fromCache: session.fromCache, isConnected: isConnected,
      onReload: { [weak self] in
        self?.hide()
        ErrorSheet.shared.onReload?()
      },
      onSwitchServer: { [weak self] in
        guard let self else { return }
        self.hide()
        self.onSwitchServer?()
      },
      isPerformanceMonitorOn: PerformanceMonitor.shared.isEnabled,
      onTogglePerformanceMonitor: { [weak self] in
        self?.hide()
        PerformanceMonitor.shared.toggle()
      },
      onClose: { [weak self] in self?.hide() }
    )
    let sheet = UINavigationController(rootViewController: content)
    sheet.setNavigationBarHidden(true, animated: false)
    sheet.modalPresentationStyle = .pageSheet
    sheet.sheetPresentationController?.detents = [.medium(), .large()]
    sheet.sheetPresentationController?.prefersGrabberVisible = true
    sheet.presentationController?.delegate = self

    previousKeyWindow = scene.windows.first(where: { $0.isKeyWindow })
    let window = DevWindow(windowScene: scene)
    window.windowLevel = .alert + 1
    window.rootViewController = UIViewController()
    self.window = window
    self.content = content
    ErrorSheet.shared.updateNotification()
    window.makeKeyAndVisible()
    window.becomeFirstResponder()
    window.rootViewController?.present(sheet, animated: true)
  }

  func hide() {
    guard let window else { return }
    window.rootViewController?.dismiss(animated: false)
    window.isHidden = true
    self.window = nil
    content = nil
    if let previousKeyWindow, previousKeyWindow.isHidden == false {
      previousKeyWindow.makeKey()
    } else {
      DevTools.appWindow?.makeKey()
    }
    previousKeyWindow = nil
    ErrorSheet.shared.updateNotification()
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    hide()
  }
}
#endif
