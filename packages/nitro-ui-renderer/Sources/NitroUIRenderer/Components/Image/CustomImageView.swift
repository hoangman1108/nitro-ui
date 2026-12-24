internal import NitroModulesCxx
internal import NitroUIErrorReporting
internal import UIKit

final class CustomImageView: UIImageView, ShadowContentHost {
  private var shadowChain: ImageShadowChain?
  var styledContent: UIView { shadowChain?.imageView ?? self }

  // The image as loaded. A tint shows it as a template image instead.
  private var source: UIImage?
  var tint: UIColor? {
    didSet { showImage() }
  }

  // UIKit reads this getter to draw, so it returns the image as shown.
  override var image: UIImage? {
    get {
      if let shadowChain { return shadowChain.imageView.image }
      return super.image
    }
    set {
      contentIsStale = false
      guard source !== newValue else { return }
      source = newValue
      showImage()
    }
  }

  private func showImage() {
    let shown = tint == nil ? source : source?.withRenderingMode(.alwaysTemplate)
    if let shadowChain {
      shadowChain.imageView.image = shown
      shadowChain.imageView.tintColor = tint
    } else {
      super.image = shown
      super.tintColor = tint
    }
  }

  override var backgroundColor: UIColor? {
    get {
      if let shadowChain { return shadowChain.imageView.backgroundColor }
      return super.backgroundColor
    }
    set {
      if let shadowChain { shadowChain.imageView.backgroundColor = newValue }
      else { super.backgroundColor = newValue }
    }
  }

  override var contentMode: UIView.ContentMode {
    didSet { shadowChain?.imageView.contentMode = contentMode }
  }

  func setDropShadows(_ shadows: [DropShadowOptions]) throws {
    if let shadowChain, shadowChain.options == shadows { return }
    if shadowChain == nil && shadows.isEmpty { return }
    let next: ImageShadowChain?
    if shadows.isEmpty { next = nil }
    else { next = try ImageShadowChain(shadows, bounds: bounds) }
    let fill = backgroundColor
    let oldContent = styledContent
    let newContent: UIView = next?.imageView ?? self
    transferShadowContentStyle(from: oldContent, to: newContent)
    shadowChain?.root.removeFromSuperview()
    shadowChain = next
    if let next {
      super.image = nil
      super.backgroundColor = nil
      next.imageView.contentMode = contentMode
      addSubview(next.root)
      updateShadowRasterizationScale()
    }
    showImage()
    backgroundColor = fill
  }

  weak var delegate: (any ViewLifecycleDelegate)?
  private var attachedSize: CGSize = .zero
  private var attachedTraits: UITraitCollection?

  init() {
    super.init(image: nil)
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  // A screen that is covered or on another tab leaves the window with its
  // hierarchy intact and can return in the next frame. Its bitmap stays, so the
  // view does not draw empty while the image loads again.
  private var isOnHiddenScreen: Bool {
    var ancestor: UIView? = self
    while let view = ancestor {
      if view.next is UIViewController { return true }
      ancestor = view.superview
    }
    return false
  }
  private var keptContentWhileHidden = false

  /// Set once the view is disposed while on screen: its bitmap goes when it leaves the window.
  var releasesContentWhenHidden = false

  /// The bitmap no longer matches what the view should show, so the view asks again when it returns.
  func invalidateKeptContent() {
    contentIsStale = true
  }
  private var contentIsStale = false

  override func didMoveToWindow() {
    super.didMoveToWindow()
    updateShadowRasterizationScale()
    do {
      if window != nil {
        let isCurrent = keptContentWhileHidden && !contentIsStale && image != nil
          && bounds.size == attachedSize && traitCollection == attachedTraits
        keptContentWhileHidden = false
        contentIsStale = false
        attachedSize = bounds.size
        attachedTraits = traitCollection
        if !isCurrent { try delegate?.willShow() }
      } else if isOnHiddenScreen && !releasesContentWhenHidden {
        keptContentWhileHidden = true
      } else {
        keptContentWhileHidden = false
        attachedTraits = nil
        try delegate?.willHide()
        if releasesContentWhenHidden { image = nil }
      }
    } catch {
      UncaughtErrorReporter.report(.uiCallback, error)
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    guard window != nil, bounds.size != attachedSize else { return }
    attachedSize = bounds.size
    do {
      try delegate?.layoutSizeDidChange()
    } catch {
      UncaughtErrorReporter.report(.uiCallback, error)
    }
  }

  override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
    super.traitCollectionDidChange(previousTraitCollection)
    if traitCollection.displayScale != previousTraitCollection?.displayScale { updateShadowRasterizationScale() }
    guard window != nil, let attachedTraits, attachedTraits != traitCollection else { return }
    self.attachedTraits = traitCollection
    do {
      try delegate?.displayTraitsDidChange()
    } catch {
      UncaughtErrorReporter.report(.uiCallback, error)
    }
  }

  private func updateShadowRasterizationScale() {
    let scale = traitCollection.displayScale
    guard let shadowChain, scale > 0 else { return }
    shadowChain.root.layer.rasterizationScale = scale
  }
}
