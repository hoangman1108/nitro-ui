internal import Dispatch
internal import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
internal import UIKit

final class NativeListCollectionView: UICollectionView, UICollectionViewDelegate {
  private let flowLayout: UICollectionViewFlowLayout
  private var diffableDataSource: UICollectionViewDiffableDataSource<Int, String>!
  private var anchorId: String?
  private var anchorAlignment: CGFloat = 0
  private var snapshot: NativeListSnapshot?
  // UIKit can request outgoing identifiers until an animated snapshot finishes.
  private var itemsById: [String: ListItemDescriptor] = [:]
  private var indices: [String: Int] = [:]
  private var renderableIds: Set<String> = []
  private var registeredTypes: Set<String> = []
  private var nextCellId = 0.0
  private var cellRenderer: (any Callback<(Double, any HybridViewSpec, String, Double), Void>)?
  private var onApplied: (any Callback<(), Void>)?
  private var applyGeneration = 0
  private weak var bindingCell: NativeListCell?
  private var hasScheduledLayoutInvalidation = false
  private var cellUpdateDepth = 0
  private var hasHeldUpdate = false
  private(set) var crossAxisSize: CGFloat = 0
  var onScroll: (any Callback<ScrollEvent, Void>)?
  /// Applies the update that `holdUpdate()` held back.
  var onHeldUpdateReleased: (() -> Void)?

  init() {
    let layout = UICollectionViewFlowLayout()
    layout.minimumLineSpacing = 0
    layout.minimumInteritemSpacing = 0
    flowLayout = layout
    super.init(frame: .zero, collectionViewLayout: layout)
    backgroundColor = .clear
    contentInsetAdjustmentBehavior = .never
    delegate = self
    diffableDataSource = UICollectionViewDiffableDataSource<Int, String>(collectionView: self) { [weak self] _, indexPath, itemId in
      return self?.makeCell(at: indexPath, itemId: itemId)
    }
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  var isHorizontal: Bool {
    return flowLayout.scrollDirection == .horizontal
  }

  /// UIKit is laying out the list, or a row is rendering. A row renders through a synchronous JS
  /// call, and the runtime drains microtasks when that call returns, so a queued list update can
  /// run here. Applying a snapshot now would change the rows UIKit is placing.
  var isUpdatingCells: Bool {
    return cellUpdateDepth > 0
  }

  /// Holds an update that arrived while `isUpdatingCells` until UIKit has placed its cells. The
  /// list releases it at the end of the same layout pass, so it still shows in this frame.
  func holdUpdate() {
    hasHeldUpdate = true
  }

  func setHorizontal(_ horizontal: Bool) {
    flowLayout.scrollDirection = horizontal ? .horizontal : .vertical
  }

  func setAnchorItemId(_ id: String?, alignment: CGFloat) {
    anchorAlignment = alignment
    anchorId = id
    setNeedsLayout()
  }

  func scrollViewDidScroll(_ scrollView: UIScrollView) {
    guard let onScroll else { return }
    ScrollEventDelegate.report(scrollView, to: onScroll)
  }

  func scrollViewWillBeginDragging(_ scrollView: UIScrollView) {
    anchorId = nil
  }

  func scrollViewShouldScrollToTop(_ scrollView: UIScrollView) -> Bool {
    anchorId = nil
    return true
  }

  override func layoutSubviews() {
    cellUpdateDepth += 1
    super.layoutSubviews()
    alignAnchor()
    endCellUpdate(inLayout: true)
  }

  // A cell can resize after its snapshot has finished applying. If it precedes the anchor,
  // the anchor's frame can move without another snapshot. Read the frame after UIKit lays out
  // the cells so the anchor stays aligned through those later size changes.
  private func alignAnchor() {
    guard let anchorId, bounds.width > 0, bounds.height > 0,
          let indexPath = diffableDataSource.indexPath(for: anchorId),
          let attributes = flowLayout.layoutAttributesForItem(at: indexPath) else { return }
    let insets = flowLayout.sectionInset
    let extent: CGFloat
    let desired: CGFloat
    if isHorizontal {
      extent = contentSize.width - bounds.width
      let viewport = bounds.width - insets.left - insets.right
      let shift = (viewport - attributes.frame.width) * anchorAlignment
      if effectiveUserInterfaceLayoutDirection == .rightToLeft {
        desired = attributes.frame.maxX + insets.right - bounds.width + shift
      } else {
        desired = attributes.frame.minX - insets.left - shift
      }
    } else {
      extent = contentSize.height - bounds.height
      let viewport = bounds.height - insets.top - insets.bottom
      let shift = (viewport - attributes.frame.height) * anchorAlignment
      desired = attributes.frame.minY - insets.top - shift
    }
    let maximum = max(0, extent)
    let nonnegative = max(0, desired)
    let offset = min(maximum, nonnegative)
    let previous = isHorizontal ? contentOffset.x : contentOffset.y
    let difference = abs(offset - previous)
    guard difference >= 1 / traitCollection.displayScale else { return }
    if isHorizontal {
      contentOffset.x = offset
    } else {
      contentOffset.y = offset
    }
  }

  func disconnectRenderer() {
    anchorId = nil
    applyGeneration += 1
    cellRenderer = nil
    onApplied = nil
    snapshot = nil
    renderableIds.removeAll()
  }

  func updateFrame(_ frame: CGRect, estimatedItemSize: Double, contentPadding: UIEdgeInsets) -> Bool {
    let availableSize = isHorizontal
      ? frame.height - contentPadding.top - contentPadding.bottom
      : frame.width - contentPadding.left - contentPadding.right
    let nextCrossAxisSize = max(0, availableSize)
    let crossAxisChanged = crossAxisSize != nextCrossAxisSize
    crossAxisSize = nextCrossAxisSize
    if flowLayout.sectionInset != contentPadding {
      flowLayout.sectionInset = contentPadding
    }
    let previousEstimate = flowLayout.estimatedItemSize
    if crossAxisChanged || previousEstimate != .zero {
      let estimate = isHorizontal
        ? CGSize(width: estimatedItemSize, height: crossAxisSize)
        : CGSize(width: crossAxisSize, height: estimatedItemSize)
      if estimate != previousEstimate {
        flowLayout.estimatedItemSize = estimate
      }
    }
    self.frame = frame
    return crossAxisChanged
  }

  func apply(_ update: NativeListUpdate, crossAxisChanged: Bool) {
    applyGeneration += 1
    let generation = applyGeneration
    var nativeSnapshot = NSDiffableDataSourceSnapshot<Int, String>()
    nativeSnapshot.appendSections([0])
    let animated: Bool
    switch update {
    case .snapshot(let target, let shouldAnimate, let renderer, let completion):
      let currentSnapshot = diffableDataSource.snapshot()
      let currentIds = currentSnapshot.itemIdentifiers
      let retainedIds = Set(currentIds)
      var reconfiguredIds: [String] = []
      for item in target.items {
        if registeredTypes.insert(item.type).inserted {
          register(NativeListCell.self, forCellWithReuseIdentifier: item.type)
        }
        if retainedIds.contains(item.id) {
          let oldItem = snapshot?.itemsById[item.id]
          let oldIndex = snapshot?.indices[item.id]
          let indexChanged = oldIndex != target.indices[item.id]
          if crossAxisChanged || oldItem != item || indexChanged {
            reconfiguredIds.append(item.id)
          }
        }
        itemsById[item.id] = item
        indices[item.id] = target.indices[item.id]
        renderableIds.insert(item.id)
      }
      let identifiers = target.items.map { $0.id }
      nativeSnapshot.appendItems(identifiers)
      nativeSnapshot.reconfigureItems(reconfiguredIds)
      snapshot = target
      cellRenderer = renderer
      onApplied = completion
      animated = shouldAnimate
    case .clear:
      snapshot = nil
      cellRenderer = nil
      onApplied = nil
      renderableIds.removeAll()
      animated = false
    }
    if crossAxisChanged {
      flowLayout.invalidateLayout()
    }
    diffableDataSource.apply(nativeSnapshot, animatingDifferences: animated) { [weak self] in
      self?.snapshotApplied(generation: generation)
    }
    layoutIfNeeded()
  }

  func updateContentLayout(crossAxisChanged: Bool) {
    if crossAxisChanged {
      for visibleCell in visibleCells {
        guard let cell = visibleCell as? NativeListCell, let itemId = cell.itemId else { continue }
        bind(cell, itemId: itemId)
      }
      flowLayout.invalidateLayout()
    }
    layoutIfNeeded()
  }

  func contentSizeChanged(in cell: NativeListCell, from previousSize: CGSize, to size: CGSize) {
    guard bindingCell !== cell else { return }
    let mainAxisChanged = isHorizontal ? size.width != previousSize.width : size.height != previousSize.height
    guard mainAxisChanged else { return }
    if LayoutRequests.shared.isRunning {
      // A native view resized the cell outside a React commit. The row has to get its new size in the commit that
      // draws the cell's new content. UIKit sizes the cells in its next layout, after this pass.
      flowLayout.invalidateLayout()
      return
    }
    guard hasScheduledLayoutInvalidation == false else { return }
    hasScheduledLayoutInvalidation = true
    // UIKit sizes cells after the React commit updates their bounds.
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      self.hasScheduledLayoutInvalidation = false
      self.flowLayout.invalidateLayout()
    }
  }

  private func snapshotApplied(generation: Int) {
    guard applyGeneration == generation else { return }
    if let snapshot {
      itemsById = snapshot.itemsById
      indices = snapshot.indices
      renderableIds = Set(snapshot.indices.keys)
    } else {
      itemsById.removeAll()
      indices.removeAll()
    }
    let completion = onApplied
    onApplied = nil
    do {
      try completion?.callSync(())
    } catch {
      UncaughtErrorReporter.report(.uiCallback, error)
    }
  }

  private func makeCell(at indexPath: IndexPath, itemId: String) -> UICollectionViewCell {
    guard let item = itemsById[itemId] else {
      fatalError("ListView requested an item outside its native snapshot: \(itemId)")
    }
    let dequeuedCell = dequeueReusableCell(withReuseIdentifier: item.type, for: indexPath)
    let cell = dequeuedCell as! NativeListCell
    if cell.cellId == nil {
      cell.cellId = nextCellId
      nextCellId += 1
    }
    cell.itemId = itemId
    cell.collectionView = self
    bind(cell, itemId: itemId)
    return cell
  }

  private func bind(_ cell: NativeListCell, itemId: String) {
    guard let item = itemsById[itemId] else { return }
    bindingCell = cell
    defer { bindingCell = nil }
    var width = item.width
    var height = item.height
    if isHorizontal {
      height = height ?? Double(crossAxisSize)
    } else {
      width = width ?? Double(crossAxisSize)
    }
    cell.setLayoutConstraints(width: width, height: height)
    guard renderableIds.contains(itemId), let cellRenderer, let cellId = cell.cellId, let index = indices[itemId] else { return }
    let itemIndex = Double(index)
    let arguments: (Double, any HybridViewSpec, String, Double) = (cellId, cell.container, itemId, itemIndex)
    cellUpdateDepth += 1
    do {
      try cellRenderer.callSync(arguments)
    } catch {
      UncaughtErrorReporter.report(.uiCallback, error)
    }
    endCellUpdate(inLayout: false)
  }

  private func endCellUpdate(inLayout: Bool) {
    cellUpdateDepth -= 1
    guard cellUpdateDepth == 0, hasHeldUpdate else { return }
    if inLayout {
      // UIKit has placed its cells, and this pass can still apply the update.
      releaseHeldUpdate()
    } else {
      // UIKit asked for this cell outside a layout pass and may still be updating. Release the
      // update once it returns.
      DispatchQueue.main.async { [weak self] in
        self?.releaseHeldUpdate()
      }
    }
  }

  private func releaseHeldUpdate() {
    guard hasHeldUpdate, cellUpdateDepth == 0 else { return }
    hasHeldUpdate = false
    onHeldUpdateReleased?()
  }
}
