internal import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
internal import UIKit

final class HybridListView: HybridListViewSpec {
  typealias AllowedChildrenType = Never

  let view = NativeListView()
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  func setOnScroll(callback: (any Callback<ScrollEvent, Void>)?) throws {
    view.collectionView.onScroll = callback
  }

  private static let defaultEstimatedItemSize = 44.0
  private var estimatedItemSize = defaultEstimatedItemSize
  private var contentPadding = UIEdgeInsets.zero
  private var onRefresh: (any Callback<(), Void>)?
  private var pendingUpdate: NativeListUpdate?
  private let queueMicrotask: any Callback<any Callback<(), Void>, Void>
  private var isApplyScheduled = false
  private lazy var applyUpdates: any Callback<(), Void> = .native { [weak self] in
    self?.applyPendingUpdates()
  }

  var showsVerticalScrollIndicator: Bool {
    get { view.collectionView.showsVerticalScrollIndicator }
    set { view.collectionView.showsVerticalScrollIndicator = newValue }
  }

  var showsHorizontalScrollIndicator: Bool {
    get { view.collectionView.showsHorizontalScrollIndicator }
    set { view.collectionView.showsHorizontalScrollIndicator = newValue }
  }

  init(queueMicrotask: any Callback<any Callback<(), Void>, Void>) throws {
    self.queueMicrotask = queueMicrotask
    try super.init()
    view.onLayoutNeeded = { [weak self] in
      do {
        try self?.scheduleApply()
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
    view.collectionView.onHeldUpdateReleased = { [weak self] in
      self?.applyHeldUpdate()
    }
  }

  func setHorizontal(horizontal: Bool) throws {
    view.collectionView.setHorizontal(horizontal)
  }

  func setAnchorItemId(id: String?, alignment: Double?) throws {
    let fraction = CGFloat(alignment ?? 0)
    view.collectionView.setAnchorItemId(id, alignment: fraction)
  }

  func setRefreshControl(onRefresh: any Callback<(), Void>, refreshing: Bool, offset: Double, tint: Double?) throws {
    let list = view.collectionView
    guard list.isHorizontal == false else { return }
    guard offset.isFinite else { throw RuntimeError("List refresh indicator offset must be finite.") }
    self.onRefresh = onRefresh
    let control: UIRefreshControl
    if let current = list.refreshControl {
      control = current
    } else {
      control = UIRefreshControl()
      let pull = UIAction { [weak self] _ in
        do {
          try self?.onRefresh?.callSync(())
        } catch {
          UncaughtErrorReporter.report(.uiCallback, error)
        }
      }
      control.addAction(pull, for: .valueChanged)
      list.alwaysBounceVertical = true
      list.refreshControl = control
    }
    control.bounds.origin.y = -offset
    control.tintColor = try tint.map(UIColor.init(rgba:))
    if refreshing && control.isRefreshing == false {
      control.beginRefreshing()
    } else if refreshing == false && control.isRefreshing {
      control.endRefreshing()
    }
  }

  func clearRefreshControl() throws {
    onRefresh = nil
    let list = view.collectionView
    guard let control = list.refreshControl else { return }
    control.endRefreshing()
    list.refreshControl = nil
    list.alwaysBounceVertical = false
  }

  func setEstimatedItemSize(size: Double?) throws {
    let estimate = size ?? Self.defaultEstimatedItemSize
    guard estimatedItemSize != estimate else { return }
    estimatedItemSize = estimate
    try scheduleApply()
  }

  func setContentPadding(padding: EdgeInsets) throws {
    guard padding.top.isFinite, padding.top >= 0,
          padding.right.isFinite, padding.right >= 0,
          padding.bottom.isFinite, padding.bottom >= 0,
          padding.left.isFinite, padding.left >= 0 else {
      throw RuntimeError("List contentPadding edges must be finite and non-negative.")
    }
    let insets = UIEdgeInsets(top: padding.top, left: padding.left, bottom: padding.bottom, right: padding.right)
    guard contentPadding != insets else { return }
    contentPadding = insets
    try scheduleApply()
  }

  func applySnapshot(
    items: [ListItemDescriptor],
    animated: Bool,
    renderer: any Callback<(Double, any HybridViewSpec, String, Double), Void>,
    onApplied: any Callback<(), Void>
  ) throws {
    let snapshot = try NativeListSnapshot(items: items)
    pendingUpdate = .snapshot(snapshot, animated: animated, renderer: renderer, onApplied: onApplied)
    try scheduleApply()
  }

  func clearDataSource() throws {
    view.collectionView.disconnectRenderer()
    pendingUpdate = .clear
    try scheduleApply()
  }

  func setFrame(frame: Frame) throws {
    let baseView: any View = self
    try baseView.setFrame(frame: frame)
    try scheduleApply()
  }

  private func scheduleApply() throws {
    guard isApplyScheduled == false else { return }
    isApplyScheduled = true
    do {
      // We can get here during the List's first layout, while React is still mounting it.
      // If we apply the update now, UICollectionView can request cells synchronously and
      // call back into React mid-commit to render them. A microtask lets React finish
      // mounting the List first, so Core Animation can still include the rows in the same frame.
      try queueMicrotask.callSync(applyUpdates)
    } catch {
      isApplyScheduled = false
      throw error
    }
  }

  private func applyHeldUpdate() {
    do {
      // Run it from a microtask like every other apply, so its row renders don't drain
      // microtasks partway through.
      try queueMicrotask.callSync(applyUpdates)
    } catch {
      isApplyScheduled = false
      UncaughtErrorReporter.report(.uiCallback, error)
    }
  }

  private func applyPendingUpdates() {
    let collectionView = view.collectionView
    if collectionView.isUpdatingCells {
      // A row that UIKit renders during layout can update the data source. Its snapshot reaches
      // us when the row's JS call returns, while UIKit is still placing cells for the old one.
      // If it has fewer rows, UIKit then asks for an index path that no longer exists. The list
      // holds it until UIKit has placed its cells. The apply stays scheduled so later updates join it.
      collectionView.holdUpdate()
      return
    }
    isApplyScheduled = false
    let crossAxisChanged = collectionView.updateFrame(
      view.bounds, estimatedItemSize: estimatedItemSize, contentPadding: contentPadding
    )
    if let update = pendingUpdate {
      pendingUpdate = nil
      collectionView.apply(update, crossAxisChanged: crossAxisChanged)
    } else {
      collectionView.updateContentLayout(crossAxisChanged: crossAxisChanged)
    }
  }
}
