#if DEBUG
import UIKit

@MainActor
final class ErrorNotification: NSObject {
  static let shared = ErrorNotification()

  private var window: UIWindow?
  private var button: UIButton?
  private var content: UIStackView?
  private var layoutObserver: CFRunLoopObserver?
  private var onPress: (() -> Void)?

  func show(errors: Int, warnings: Int, onPress: @escaping () -> Void) {
    guard let scene = DevTools.scene, scene.activationState == .foregroundActive else { return }

    if window?.windowScene !== scene { hide() }
    let isNew = window == nil
    if isNew { makeWindow(in: scene) }
    self.onPress = onPress

    var style: UIButton.Configuration
    if #available(iOS 26, *) { style = .glass() } else { style = .gray() }
    style.buttonSize = .small
    style.cornerStyle = .capsule
    style.baseForegroundColor = .label
    style.contentInsets = .zero
    button?.accessibilityLabel = "\(errors) \(errors == 1 ? "error" : "errors"), \(warnings) \(warnings == 1 ? "warning" : "warnings")"

    guard let button, let content, let window else { return }
    window.layoutIfNeeded()
    button.configuration = style
    content.arrangedSubviews.forEach { $0.removeFromSuperview() }
    if errors > 0 { content.addArrangedSubview(part(errors, name: "Error", color: .systemPink)) }
    if warnings > 0 { content.addArrangedSubview(part(warnings, name: "Warning", color: .systemYellow)) }
    if isNew {
      button.alpha = 0
      button.transform = CGAffineTransform(translationX: 0, y: 12)
      window.isHidden = false
      window.layoutIfNeeded()
      updateAdditionalSafeArea(animated: false)
      window.layoutIfNeeded()
      UIView.animate(withDuration: 0.25, delay: 0, options: .curveEaseOut) {
        button.alpha = 1
        button.transform = .identity
      }
    } else {
      // Size the new labels first, so only the pill resizes.
      content.layoutIfNeeded()
      updateAdditionalSafeArea(animated: false)
      UIView.animate(withDuration: 0.3, delay: 0, options: [.curveEaseInOut, .beginFromCurrentState]) {
        window.layoutIfNeeded()
      }
    }
  }

  func hide() {
    if let layoutObserver {
      CFRunLoopObserverInvalidate(layoutObserver)
      self.layoutObserver = nil
    }
    window?.isHidden = true
    window = nil
    button = nil
    content = nil
    onPress = nil
  }

  private func part(_ count: Int, name: String, color: UIColor) -> UIStackView {
    let dot = UIView()
    dot.backgroundColor = color
    dot.layer.cornerRadius = 4
    NSLayoutConstraint.activate([
      dot.widthAnchor.constraint(equalToConstant: 8),
      dot.heightAnchor.constraint(equalToConstant: 8),
    ])
    let label = UILabel()
    label.text = "\(count) \(name)\(count == 1 ? "" : "s")"
    label.font = .systemFont(ofSize: 14, weight: .regular)
    label.textColor = .label
    let part = UIStackView(arrangedSubviews: [dot, label])
    part.spacing = 6
    part.alignment = .center
    return part
  }

  private func makeWindow(in scene: UIWindowScene) {
    let window = PassthroughWindow(windowScene: scene)
    window.windowLevel = .normal + 2
    let controller = UIViewController()
    controller.view.backgroundColor = .clear
    window.rootViewController = controller

    let button = UIButton(type: .system)
    button.translatesAutoresizingMaskIntoConstraints = false
    button.addTarget(self, action: #selector(open), for: .touchUpInside)
    controller.view.addSubview(button)
    let content = UIStackView()
    content.spacing = 12
    content.alignment = .center
    content.isUserInteractionEnabled = false
    content.translatesAutoresizingMaskIntoConstraints = false
    button.addSubview(content)
    NSLayoutConstraint.activate([
      button.centerXAnchor.constraint(equalTo: controller.view.centerXAnchor),
      button.bottomAnchor.constraint(equalTo: controller.view.safeAreaLayoutGuide.bottomAnchor, constant: -12),
      button.widthAnchor.constraint(lessThanOrEqualTo: controller.view.widthAnchor, constant: -32),
      button.heightAnchor.constraint(equalToConstant: 36),
      content.centerYAnchor.constraint(equalTo: button.centerYAnchor),
      content.leadingAnchor.constraint(equalTo: button.leadingAnchor, constant: 12),
      content.trailingAnchor.constraint(equalTo: button.trailingAnchor, constant: -12),
    ])
    self.window = window
    self.button = button
    self.content = content

    // The pill lives in its own overlay window, so UIKit does not notify it when bars in the app window
    // appear, move, or are covered by a modal. Re-check the small UIViewController tree before each frame.
    let observer = CFRunLoopObserverCreateWithHandler(
      kCFAllocatorDefault,
      CFRunLoopActivity.beforeWaiting.rawValue,
      true,
      0
    ) { [weak self] _, _ in
      MainActor.assumeIsolated {
        guard let self, let window = self.window, window.isHidden == false else { return }
        self.updateAdditionalSafeArea(animated: true)
      }
    }
    if let observer {
      CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)
      layoutObserver = observer
    }
  }

  private func updateAdditionalSafeArea(animated: Bool) {
    guard let window, let controller = window.rootViewController else { return }
    let target = max(0, bottomBarInset(in: window) - window.safeAreaInsets.bottom)
    guard abs(controller.additionalSafeAreaInsets.bottom - target) > 0.5 else { return }
    controller.additionalSafeAreaInsets.bottom = target
    if animated {
      UIView.animate(withDuration: 0.25, delay: 0, options: [.curveEaseInOut, .beginFromCurrentState]) {
        window.layoutIfNeeded()
      }
    }
  }

  private func bottomBarInset(in window: UIWindow) -> CGFloat {
    guard let appWindow = DevTools.appWindow, let root = appWindow.rootViewController else { return 0 }
    var chain: [UIViewController] = [root]
    while let presented = chain.last?.presentedViewController, presented.isBeingDismissed == false {
      chain.append(presented)
    }

    var inset: CGFloat = 0
    for (index, controller) in chain.enumerated() {
      let coveringRects = chain[(index + 1)...].compactMap { presented -> CGRect? in
        guard let presentedView = presented.presentationController?.presentedView,
              presentedView.window === appWindow else { return nil }
        return rectInWindow(presentedView, appWindow: appWindow, target: window)
      }
      collectBottomBarInset(from: controller, in: appWindow, target: window, coveringRects: coveringRects, inset: &inset)
    }
    return inset
  }

  private func collectBottomBarInset(
    from controller: UIViewController,
    in appWindow: UIWindow,
    target window: UIWindow,
    coveringRects: [CGRect],
    inset: inout CGFloat
  ) {
    guard controller.isViewLoaded, controller.view.window === appWindow else { return }
    if let tabs = controller as? UITabBarController {
      inset = max(inset, measureBottomBar(tabs.tabBar, in: appWindow, target: window, coveringRects: coveringRects))
      if let selected = tabs.selectedViewController {
        collectBottomBarInset(from: selected, in: appWindow, target: window, coveringRects: coveringRects, inset: &inset)
      }
      return
    }
    if let navigation = controller as? UINavigationController {
      if navigation.isToolbarHidden == false, let toolbar = navigation.toolbar {
        inset = max(inset, measureBottomBar(toolbar, in: appWindow, target: window, coveringRects: coveringRects))
      }
      if let top = navigation.topViewController {
        collectBottomBarInset(from: top, in: appWindow, target: window, coveringRects: coveringRects, inset: &inset)
      }
      return
    }
    for child in controller.children {
      collectBottomBarInset(from: child, in: appWindow, target: window, coveringRects: coveringRects, inset: &inset)
    }
  }

  private func measureBottomBar(
    _ bar: UIView,
    in appWindow: UIWindow,
    target window: UIWindow,
    coveringRects: [CGRect]
  ) -> CGFloat {
    guard bar.window === appWindow, isVisible(bar, in: appWindow) else { return 0 }
    let rect = rectInWindow(bar, appWindow: appWindow, target: window)
    guard rect.isNull == false, rect.isEmpty == false else { return 0 }
    // Ignore top-placed iPad tab bars and bars slid off the bottom edge.
    guard rect.minY > window.bounds.midY, rect.minY < window.bounds.maxY else { return 0 }
    let halfWidth = max(button?.bounds.width ?? 0, 120) / 2
    let pillBand = CGRect(x: window.bounds.midX - halfWidth, y: rect.minY, width: halfWidth * 2, height: rect.height)
    let overlap = rect.intersection(pillBand)
    guard overlap.isNull == false, overlap.isEmpty == false else { return 0 }
    // Ignore bars covered at the pill's position by a presented modal or sheet.
    if coveringRects.contains(where: { $0.intersects(overlap) }) { return 0 }
    return window.bounds.maxY - rect.minY
  }

  private func rectInWindow(_ view: UIView, appWindow: UIWindow, target window: UIWindow) -> CGRect {
    let inApp: CGRect
    if let presentation = view.layer.presentation(), let superview = view.superview {
      inApp = superview.convert(presentation.frame, to: appWindow)
    } else {
      inApp = view.convert(view.bounds, to: appWindow)
    }
    return window.convert(inApp, from: appWindow)
  }

  private func isVisible(_ view: UIView, in window: UIWindow) -> Bool {
    var current: UIView? = view
    while let candidate = current {
      let alpha = candidate.layer.presentation()?.opacity ?? Float(candidate.alpha)
      if candidate.isHidden || alpha <= 0.01 { return false }
      if candidate === window { return true }
      current = candidate.superview
    }
    return false
  }

  @objc private func open() {
    onPress?()
  }
}
#endif
