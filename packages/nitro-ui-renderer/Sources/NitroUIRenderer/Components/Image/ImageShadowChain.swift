internal import UIKit
internal import NitroModules

/// Each layer casts from its child's composited result, including earlier shadows.
final class ImageShadowChain {
  let imageView = UIImageView()
  private(set) var root: UIView
  let options: [DropShadowOptions]

  init(_ options: [DropShadowOptions], bounds: CGRect) throws {
    self.options = options
    root = imageView
    imageView.frame = bounds
    imageView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    for shadow in options {
      guard shadow.offsetX.isFinite, shadow.offsetY.isFinite, shadow.standardDeviation.isFinite,
            shadow.standardDeviation >= 0 else {
        throw RuntimeError("Drop shadows require finite offsets and a nonnegative standard deviation.")
      }
      let color = try UIColor(rgba: shadow.color)
      let stage = UIView(frame: bounds)
      stage.isUserInteractionEnabled = false
      stage.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      stage.addSubview(root)
      stage.layer.shadowColor = color.cgColor
      stage.layer.shadowOpacity = 1
      stage.layer.shadowRadius = shadow.standardDeviation
      stage.layer.shadowOffset = CGSize(width: shadow.offsetX, height: shadow.offsetY)
      root = stage
    }
    // Reuse the complete filter result as the host moves or fades.
    root.layer.shouldRasterize = true
  }
}
