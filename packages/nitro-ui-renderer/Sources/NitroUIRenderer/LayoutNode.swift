public import NitroLayout
internal import NitroModules
internal import NitroModulesCxx
internal import NitroUICallbacks
internal import NitroUIErrorReporting
public import UIKit

/// The layout engine's node for one native view. The view's hybrid object owns its node.
public struct LayoutNode: ~Copyable {
  /// Returns the size of a view's content in points.
  ///
  /// The layout engine passes the space it has for the content, without the node's padding and border.
  /// `NLMeasureExactly` fixes that dimension and `NLMeasureAtMost` limits it. With `NLMeasureUndefined`
  /// the dimension is open and its value has no meaning.
  public typealias MeasureFunction = (
    _ width: Float, _ widthMode: NLConstraintMode, _ height: Float, _ heightMode: NLConstraintMode
  ) -> NLSize

  public let ref: NLNodeRef
  private let measureContext: MeasureContext?
  private let sizeObserver = nitroui.CallbackStorage()

  /// Creates a node that takes its size from the `layout` prop and its children.
  public init() {
    ref = NLCreate(1)
    measureContext = nil
  }

  /// Creates a node for a view whose content has a size of its own, such as a label or a system control.
  ///
  /// The layout engine calls `measure` on the main thread for the dimensions that the `layout` prop leaves open,
  /// and keeps the result until ``markDirty()``. The node holds `measure` for as long as it lives. Capture the
  /// UIKit view in it, not the hybrid view that owns the node.
  public init(measure: @escaping MeasureFunction) {
    ref = NLCreate(1)
    let context = MeasureContext(measure: measure)
    measureContext = context
    let unmanaged = Unmanaged.passUnretained(context)
    let pointer = unmanaged.toOpaque()
    NLSetMeasureCallback(ref, pointer) { pointer, width, widthMode, height, heightMode in
      guard let pointer else { fatalError("Missing layout measurement context") }
      let unmanaged = Unmanaged<MeasureContext>.fromOpaque(pointer)
      let context = unmanaged.takeUnretainedValue()
      return context.measure(width, widthMode, height, heightMode)
    }
  }

  /// Discards the measured size, so the next layout pass calls the measure function again.
  ///
  /// Call it when content that changes the size changes. The renderer runs layout at the end of each React update.
  /// For a change outside a React update, such as typing, call ``View/invalidateLayout()`` on the view instead.
  public func markDirty() {
    NLMarkDirty(ref)
  }

  /// Lays out the tree that holds this node with the viewport of its last layout pass, if a node in it is dirty.
  func layoutIfNeeded() {
    // A size listener can schedule a React commit. Finish applying all frames before it runs.
    let node = UnsafeMutableRawPointer(ref)
    nitroui.runCallbackBatch(node) { pointer in
      let ref = OpaquePointer(pointer)
      NLLayoutIfNeeded(ref)
    }
  }

  /// The padding and border on each edge in points, as of the last layout pass.
  /// Read it in `setFrame` to keep the view's content inside its padding.
  public var contentInsets: UIEdgeInsets {
    let insets = NLGetInsets(ref)
    let top = CGFloat(insets.top)
    let left = CGFloat(insets.left)
    let bottom = CGFloat(insets.bottom)
    let right = CGFloat(insets.right)
    return UIEdgeInsets(top: top, left: left, bottom: bottom, right: right)
  }

  private func sizeListeners() -> SizeListeners? {
    guard let observer = sizeObserver.get() else { return nil }
    return (observer as! SizeListeners)
  }

  private func clearSizeListeners() {
    sizeObserver.set(nil)
  }

  func observeSize(of owner: any HybridViewSpec, listener: any Callback<Size, Void>) -> ListenerSubscription {
    let listeners: SizeListeners
    if let current = sizeListeners() {
      listeners = current
    } else {
      listeners = SizeListeners(initialSize: owner.view.bounds.size)
      sizeObserver.set(listeners)
    }
    return listeners.add(listener) { [weak owner] in
      owner?.layoutNode.clearSizeListeners()
    }
  }

  func bindFrameOwner(_ owner: any HybridViewSpec) {
    // The view owns this node, so its address remains valid for synchronous frame callbacks.
    let unmanaged = Unmanaged.passUnretained(owner as AnyObject)
    let pointer = unmanaged.toOpaque()
    NLSetFrameCallback(ref, pointer) { pointer, x, y, width, height in
      guard let pointer else { fatalError("Missing layout frame owner") }
      let unmanaged = Unmanaged<AnyObject>.fromOpaque(pointer)
      let view = unmanaged.takeUnretainedValue() as! any HybridViewSpec
      let left = Double(x)
      let top = Double(y)
      let frameWidth = Double(width)
      let frameHeight = Double(height)
      let frame = Frame(x: left, y: top, width: frameWidth, height: frameHeight)
      do {
        try view.setFrame(frame: frame)
        let listeners = view.layoutNode.sizeListeners()
        listeners?.emitIfChanged(view.view.bounds.size)
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }

  deinit {
    withExtendedLifetime(measureContext) {
      NLDestroy(ref)
    }
  }

  private final class MeasureContext {
    let measure: MeasureFunction

    init(measure: @escaping MeasureFunction) {
      self.measure = measure
    }
  }
}
