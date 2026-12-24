internal import UIKit
internal import SwiftUI
internal import NitroModules

/// Keeps content clipping inside the layer that paints the shadow.
protocol ShadowContentHost: UIView {
  var styledContent: UIView { get }
}

func transferShadowContentStyle(from source: UIView, to destination: UIView) {
  let from = source.layer
  let to = destination.layer
  to.cornerRadius = from.cornerRadius
  to.cornerCurve = from.cornerCurve
  to.maskedCorners = from.maskedCorners
  to.borderWidth = from.borderWidth
  to.borderColor = from.borderColor
  destination.clipsToBounds = source.clipsToBounds
  from.cornerRadius = 0
  from.borderWidth = 0
  from.borderColor = nil
  source.clipsToBounds = false
}

struct BoxShadowGeometry: Equatable {
  let bounds: CGRect
  let borderWidth: CGFloat
  let cornerRadius: CGFloat
  let maskedCorners: CACornerMask
  let cornerCurve: CALayerCornerCurve
  let displayScale: CGFloat
  let opaqueFill: Bool

  init(layer: CALayer, displayScale: CGFloat, opaqueFill: Bool) {
    bounds = layer.bounds
    borderWidth = layer.borderWidth
    cornerRadius = layer.cornerRadius
    maskedCorners = layer.maskedCorners
    cornerCurve = layer.cornerCurve
    self.displayScale = max(displayScale, 1)
    self.opaqueFill = opaqueFill
  }
}

final class NativeBoxShadow {
  let layer = CALayer()
  let options: BoxShadowOptions

  init(options: BoxShadowOptions) throws {
    guard options.offsetX.isFinite, options.offsetY.isFinite, options.spreadDistance.isFinite,
          options.blurRadius.isFinite, options.blurRadius >= 0 else {
      throw RuntimeError("Box shadows require finite lengths and a nonnegative blur radius.")
    }
    let color = try UIColor(rgba: options.color)
    self.options = options
    layer.shadowColor = color.cgColor
    layer.shadowOffset = .zero
    layer.shadowOpacity = 1
    layer.shadowRadius = options.blurRadius / 2
  }

  func update(_ content: BoxShadowGeometry) {
    let box = content.bounds
    layer.contentsScale = content.displayScale
    layer.frame = box
    let inset = options.inset
    let border = inset ? content.borderWidth : 0
    let edge = box.insetBy(dx: border, dy: border)
    guard !edge.isNull, !edge.isEmpty else {
      layer.isHidden = true
      return
    }
    let spread = inset ? -options.spreadDistance : options.spreadDistance
    let expanded = edge.insetBy(dx: -spread, dy: -spread)
    let offset = expanded.offsetBy(dx: options.offsetX, dy: options.offsetY)
    let corners = roundedCorners(content.maskedCorners)
    let edgeRadius = max(content.cornerRadius - border, 0)
    let radius = spreadRadius(edgeRadius, spread: spread)
    let curve = content.cornerCurve
    let silhouette = roundedPath(offset, radius: radius, corners: corners, curve: curve)
    layer.isHidden = !inset && silhouette.isEmpty
    guard !layer.isHidden else { return }
    let padding = ceil(4 * layer.shadowRadius) + 1
    if inset {
      let exterior = edge.insetBy(dx: -padding, dy: -padding)
      let caster = CGPath(rect: exterior, transform: nil)
      layer.shadowPath = caster.subtracting(silhouette)
    } else {
      layer.shadowPath = silhouette
    }
    let shadowExtent = offset.insetBy(dx: -padding, dy: -padding)
    if !inset && (content.opaqueFill || !box.intersects(shadowExtent)) {
      // The opaque background paints over the entire interior knockout.
      layer.mask = nil
      return
    }
    let shape = layer.mask as? CAShapeLayer ?? CAShapeLayer()
    shape.contentsScale = content.displayScale
    let clip = roundedPath(edge, radius: edgeRadius, corners: corners, curve: curve)
    if inset {
      shape.path = clip
      shape.frame = layer.bounds
    } else {
      // A mask's backing store clips to its own bounds, including the penumbra.
      let extent = shadowExtent
      let outside = CGPath(rect: extent, transform: nil)
      shape.bounds = extent
      shape.position = CGPoint(x: extent.midX, y: extent.midY)
      shape.path = outside.subtracting(clip)
    }
    layer.mask = shape
  }

  private func roundedCorners(_ mask: CACornerMask) -> UIRectCorner {
    var corners: UIRectCorner = []
    if mask.contains(.layerMinXMinYCorner) { corners.insert(.topLeft) }
    if mask.contains(.layerMaxXMinYCorner) { corners.insert(.topRight) }
    if mask.contains(.layerMinXMaxYCorner) { corners.insert(.bottomLeft) }
    if mask.contains(.layerMaxXMaxYCorner) { corners.insert(.bottomRight) }
    return corners
  }

  private func roundedPath(_ rect: CGRect, radius: CGFloat, corners: UIRectCorner, curve: CALayerCornerCurve) -> CGPath {
    guard !rect.isNull, !rect.isEmpty else { return CGMutablePath() }
    let limit = min(rect.width, rect.height) / 2
    let r = min(limit, radius)
    if corners.isEmpty || r == 0 { return CGPath(rect: rect, transform: nil) }
    if curve == .circular {
      let radii = CGSize(width: r, height: r)
      let path = UIBezierPath(roundedRect: rect, byRoundingCorners: corners, cornerRadii: radii)
      return path.cgPath
    }
    let shape = RoundedRectangle(cornerRadius: r, style: .continuous)
    let rounded = shape.path(in: rect)
    let selected: [UIRectCorner] = [.topLeft, .topRight, .bottomLeft, .bottomRight]
    var path = rounded.cgPath
    for corner in selected where !corners.contains(corner) {
      let left = corner == .topLeft || corner == .bottomLeft
      let top = corner == .topLeft || corner == .topRight
      let x = left ? rect.minX : rect.midX
      let y = top ? rect.minY : rect.midY
      let quadrant = CGRect(x: x, y: y, width: rect.width / 2, height: rect.height / 2)
      let square = CGPath(rect: quadrant, transform: nil)
      path = path.union(square)
    }
    return path
  }

  private func spreadRadius(_ radius: CGFloat, spread: CGFloat) -> CGFloat {
    let distance = abs(spread)
    if radius >= distance { return radius + spread }
    let ratio = radius / distance
    let correction = pow(1 - ratio, 3)
    return max(0, radius + spread * (1 - correction))
  }
}
