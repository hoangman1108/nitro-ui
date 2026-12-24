//
//  View.swift
//  NitroUIRenderer
//
//  Created by Marc Rousavy on 18.09.26.
//

public import UIKit
internal import NitroModules

// Decomposes and edits a view's transform with Core Animation's transform key paths. Main thread only.
private let transformLayer = CALayer()

public protocol View: AnyObject {
  associatedtype ViewType: UIView
  associatedtype AllowedChildrenType
  var view: ViewType { get }
  var layoutNode: LayoutNode { get }
  var parentReference: (any HybridViewSpec)? { get set }
  var gestureRecognizers: [any HybridGestureRecognizerSpec] { get set }
  var layoutNodePtr: Double { get }
  var cornerCurve: CornerCurve { get set }
}

public extension View {
  var safeAreaInsets: EdgeInsets {
    let insets = view.safeAreaInsets
    return EdgeInsets(insets)
  }

  var parent: (any HybridViewSpec)? {
    return parentReference
  }

  /// Discards the measured size and lays the view's tree out again before the next frame is drawn, so the new frames
  /// reach the screen with the content that caused them.
  ///
  /// Call it on the main thread when the content's size changes outside a React update, such as when the user types.
  /// The pass runs in the next turn of the run loop, or in the layout phase of the commit that draws the frame if
  /// that comes first. A request made during that layout phase, such as from `layoutSubviews`, is laid out in the
  /// same commit.
  /// Call it only when the content's size changed, not every time the view receives a frame in `setFrame` or
  /// `layoutSubviews`. A view that asks for layout again after every pass is put off to the next turn of the run
  /// loop, and Debug builds report it.
  /// In a prop setter ``LayoutNode/markDirty()`` is enough, because the renderer runs layout at the end of the update.
  func invalidateLayout() {
    layoutNode.markDirty()
    LayoutRequests.shared.add(self)
  }

  //MARK: Props
  
  private var styledContent: UIView {
    if let host = view as? any ShadowContentHost { return host.styledContent }
    return view
  }

  var backgroundColor: Double? {
    guard let color = view.backgroundColor else {
      return nil
    }
    let resolved = color.resolvedColor(with: view.traitCollection)
    guard let rgba = resolved.rgba else {
      return nil
    }
    return Double(rgba)
  }

  func setBackgroundColor(color: Double?) throws {
    view.backgroundColor = try color.map(UIColor.init(rgba:))
  }

  var opacity: Double {
    get {
      return view.alpha
    }
    set {
      view.alpha = newValue
    }
  }

  func setHidden(hidden: Bool) {
    view.isHidden = hidden
  }
  
  var borderWidth: Double? {
    get {
      return styledContent.layer.borderWidth
    }
    set {
      styledContent.layer.borderWidth = newValue ?? 0
      (view as? NativeContainerView)?.setNeedsLayout()
    }
  }
  
  var borderColor: Double? {
    guard let color = styledContent.layer.borderColor else {
      return nil
    }
    let uiColor = UIColor(cgColor: color)
    guard let rgba = uiColor.rgba else {
      return nil
    }
    return Double(rgba)
  }
  
  func setBorderColor(color: Double?) throws {
    let uiColor = try color.map(UIColor.init(rgba:))
    styledContent.layer.borderColor = uiColor?.cgColor
  }
  
  var cornerRadius: Double {
    get {
      return styledContent.layer.cornerRadius
    }
    set {
      styledContent.layer.cornerRadius = newValue
      (view as? NativeContainerView)?.updateBackgroundGradientCorners()
    }
  }

  var maskedCorners: [Corner] {
    get {
      let mask = styledContent.layer.maskedCorners
      let corners: [Corner] = [.topleft, .topright, .bottomleft, .bottomright]
      return corners.filter { corner in
        let cornerMask = corner.toCACornerMask()
        return mask.contains(cornerMask)
      }
    }
    set {
      var mask: CACornerMask = []
      for corner in newValue {
        let cornerMask = corner.toCACornerMask()
        mask.formUnion(cornerMask)
      }
      styledContent.layer.maskedCorners = mask
      (view as? NativeContainerView)?.updateBackgroundGradientCorners()
    }
  }

  var cornerCurve: CornerCurve {
    get {
      let curve = styledContent.layer.cornerCurve
      return CornerCurve(curve)
    }
    set {
      let curve = newValue.toUICornerCurve()
      styledContent.layer.cornerCurve = curve
      (view as? NativeContainerView)?.updateBackgroundGradientCorners()
    }
  }

  // Transforms go through the view, not its layer. A glass effect view resets its layer's transform when its alpha
  // comes back from 0, but keeps drawing the view's transform.
  var translation: Point3D {
    let transform = view.transform3D
    let x = Double(transform.m41)
    let y = Double(transform.m42)
    let z = Double(transform.m43)
    return Point3D(x: x, y: y, z: z)
  }

  func setTranslation(x: Double, y: Double, z: Double) throws {
    guard x.isFinite && y.isFinite && z.isFinite else {
      throw RuntimeError("Invalid translation (\(x), \(y), \(z)): expected finite numbers.")
    }
    var transform = view.transform3D
    transform.m41 = CGFloat(x)
    transform.m42 = CGFloat(y)
    transform.m43 = CGFloat(z)
    let isUnchanged = CATransform3DEqualToTransform(view.transform3D, transform)
    if isUnchanged {
      return
    }
    view.transform3D = transform
  }

  // Scale and rotation share the transform's upper 3x3 matrix, so they go through Core Animation's transform key
  // paths, which decompose the matrix and keep the other component.
  private func transformComponent(_ keyPath: String) -> Double {
    transformLayer.transform = view.transform3D
    return (transformLayer.value(forKeyPath: keyPath) as? NSNumber)?.doubleValue ?? 0
  }

  var scale: Point3D {
    let x = transformComponent("transform.scale.x")
    let y = transformComponent("transform.scale.y")
    let z = transformComponent("transform.scale.z")
    return Point3D(x: x, y: y, z: z)
  }

  func setScale(x: Double, y: Double, z: Double) throws {
    guard x.isFinite && y.isFinite && z.isFinite else {
      throw RuntimeError("Invalid scale (\(x), \(y), \(z)): expected finite numbers.")
    }
    // TODO: Remove zero substitution once UIKit fixes zero-scale transform interpolation on all supported iOS versions.
    // Reports: https://stackoverflow.com/questions/25964224/cgaffinetransformscale-not-working-with-zero-scale
    // https://stackoverflow.com/questions/75793513/uiview-animation-downscale-instantly-hides-the-view
    let zeroScaleReplacement = 0.00001
    let next = Point3D(x: x == 0 ? zeroScaleReplacement : x,
                       y: y == 0 ? zeroScaleReplacement : y,
                       z: z == 0 ? zeroScaleReplacement : z)
    let current = scale
    if current.x == next.x && current.y == next.y && current.z == next.z {
      return
    }
    var transform = view.transform3D
    if transformComponent("transform.rotation.z") == 0 {
      transform.m11 = CGFloat(next.x)
      transform.m22 = CGFloat(next.y)
      transform.m33 = CGFloat(next.z)
      view.transform3D = transform
      return
    }
    transformLayer.transform = view.transform3D
    transformLayer.setValue(next.x, forKeyPath: "transform.scale.x")
    transformLayer.setValue(next.y, forKeyPath: "transform.scale.y")
    transformLayer.setValue(next.z, forKeyPath: "transform.scale.z")
    view.transform3D = transformLayer.transform
  }

  var rotation: Double {
    transformComponent("transform.rotation.z") * 180 / .pi
  }

  func setRotation(degrees: Double) throws {
    guard degrees.isFinite else {
      throw RuntimeError("Invalid rotation \(degrees): expected a finite number.")
    }
    let radians = degrees.truncatingRemainder(dividingBy: 360) * .pi / 180
    if abs(transformComponent("transform.rotation.z") - atan2(sin(radians), cos(radians))) < 1e-9 {
      return
    }
    transformLayer.transform = view.transform3D
    transformLayer.setValue(radians, forKeyPath: "transform.rotation.z")
    view.transform3D = transformLayer.transform
  }

  func getFrame() -> Frame {
    let size = view.bounds.size
    let center = view.center
    return Frame(x: center.x - size.width / 2,
                 y: center.y - size.height / 2,
                 width: size.width,
                 height: size.height)
  }

  func getFrameInWindow() -> Frame {
    // An animation sets the model layers to their final values right away. The presentation layers hold what is on
    // screen now, which matches Android, where animators update the view properties every frame.
    var root = view.layer
    while let parent = root.superlayer { root = parent }
    let layer = view.layer.presentation() ?? view.layer
    let target = root.presentation() ?? root
    let rect = layer.convert(layer.bounds, to: target)
    return Frame(x: rect.minX, y: rect.minY, width: rect.width, height: rect.height)
  }

  func setFrame(frame: Frame) throws {
    view.bounds.size = CGSize(width: frame.width, height: frame.height)
    view.center = CGPoint(x: frame.x + frame.width / 2,
                          y: frame.y + frame.height / 2)
  }

  func afterUpdate() {}

  var clipsToBounds: Bool {
    get { styledContent.clipsToBounds }
    set { styledContent.clipsToBounds = newValue }
  }

  var isUserInteractionEnabled: Bool {
    get {
      return view.isUserInteractionEnabled
    }
    set {
      view.isUserInteractionEnabled = newValue
    }
  }
}

public extension View where Self: HybridViewSpec {
  //MARK: Gestures
  func setGestureRecognizers(gestureRecognizers: [any HybridGestureRecognizerSpec]?) throws {
    let nextGestureRecognizers = gestureRecognizers ?? []
    // UIKit owns a scroll view's pan. Adding it to another view would take scrolling away from the scroll view.
    if nextGestureRecognizers.contains(where: { $0 is HybridScrollPanGestureRecognizer }) {
      throw RuntimeError("A scroll view's panGestureRecognizer cannot be attached to a view.")
    }
    for gesture in self.gestureRecognizers {
      let recognizer = gesture.gestureRecognizer
      view.removeGestureRecognizer(recognizer)
      gesture.owner = nil
    }
    for gesture in nextGestureRecognizers {
      if let previousOwner = gesture.owner {
        previousOwner.gestureRecognizers.removeAll { $0 === gesture }
      }
      let recognizer = gesture.gestureRecognizer
      view.addGestureRecognizer(recognizer)
      gesture.owner = self
    }
    self.gestureRecognizers = nextGestureRecognizers
  }

  var layoutNodePtr: Double {
    layoutNode.bindFrameOwner(self)
    let address = UInt(bitPattern: layoutNode.ref)
    let bits = UInt64(address)
    return Double(bitPattern: bits)
  }

  //MARK: Child mutations

  func appendChild(child: any HybridViewSpec) throws {
    let childView = try getAllowedChildView(child: child)
    styledContent.addSubview(childView)
    child.parentReference = self
  }
  
  func insertBefore(child: any HybridViewSpec, beforeChild: any HybridViewSpec) throws {
    let childView = try getAllowedChildView(child: child)
    let beforeChildView = try getAllowedChildView(child: beforeChild)
    if child === beforeChild {
      return
    }
    styledContent.insertSubview(childView, belowSubview: beforeChildView)
    child.parentReference = self
  }
  
  func removeChild(child: any HybridViewSpec) throws {
    let childView = try getAllowedChildView(child: child)
    childView.removeFromSuperview()
    child.parentReference = nil
  }

  private func getAllowedChildView(child: any HybridViewSpec) throws -> UIView {
    if AllowedChildrenType.self == Never.self {
      throw RuntimeError("\(Self.self) does not support children!")
    }
    guard child is AllowedChildrenType else {
      let expectedType = String(describing: AllowedChildrenType.self)
      throw RuntimeError("Unsupported child View type for \(Self.self). Expected \(expectedType).")
    }
    return child.view
  }
}
