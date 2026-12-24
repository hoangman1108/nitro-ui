internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridNativeLiquidGlassView: HybridNativeLiquidGlassViewSpec {
  typealias AllowedChildrenType = any View

  let view = LiquidGlassEffectView(effect: nil)
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  override init() throws {
    try super.init()
    view.updateEffect()
  }

  // Setters only record changes. afterUpdate applies them once all props of an update are set,
  // so animated and animationDuration apply no matter which order the props come in.
  private var needsEffectUpdate = false
  private var needsEffectReplace = false
  private var needsTintUpdate = false

  var effect: LiquidGlassEffect = .regular {
    didSet {
      view.glassEffect = effect
      needsEffectUpdate = true
    }
  }

  var interactive = false {
    didSet {
      view.isInteractive = interactive
      needsEffectReplace = true
    }
  }

  var tintColor: Double? {
    didSet { needsTintUpdate = true }
  }

  var colorScheme: LiquidGlassColorScheme = .system {
    didSet {
      switch colorScheme {
      case .light:
        view.overrideUserInterfaceStyle = .light
      case .dark:
        view.overrideUserInterfaceStyle = .dark
      case .system:
        view.overrideUserInterfaceStyle = .unspecified
      }
    }
  }

  var animated = true {
    didSet { view.animatesChanges = animated }
  }

  var animationDuration: Double? {
    didSet { view.animationDuration = animationDuration }
  }

  func afterUpdate() throws {
    if needsTintUpdate {
      view.glassTintColor = try tintColor.map(UIColor.init(rgba:))
      needsTintUpdate = false
      needsEffectUpdate = true
    }
    if needsEffectReplace {
      view.replaceEffect()
    } else if needsEffectUpdate {
      view.updateEffect()
    }
    needsEffectReplace = false
    needsEffectUpdate = false
  }

  // UIKit requires subviews of a visual effect view to go into its contentView.
  func appendChild(child: any HybridViewSpec) throws {
    view.contentView.addSubview(child.view)
    child.parentReference = self
  }

  func insertBefore(child: any HybridViewSpec, beforeChild: any HybridViewSpec) throws {
    if child === beforeChild {
      return
    }
    view.contentView.insertSubview(child.view, belowSubview: beforeChild.view)
    child.parentReference = self
  }

  func removeChild(child: any HybridViewSpec) throws {
    child.view.removeFromSuperview()
    child.parentReference = nil
  }
}
