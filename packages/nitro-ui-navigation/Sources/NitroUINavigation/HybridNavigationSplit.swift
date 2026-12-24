internal import Foundation
internal import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
internal import NitroUIRenderer
internal import UIKit

/// One of the split's stacks, with what a stack navigator keeps for its only one.
private final class SplitColumn {
  let navigation = UINavigationController()
  let delegate = NavigationControllerDelegate()
  // Fills the stack while it has none of the screens.
  let standIn = UIViewController()
  var expectedCount = 0
}

/// UIKit has no callback for after it changes how the columns are arranged, and every such change lays the split out.
private final class SplitViewController: UISplitViewController {
  var onWillAppear: (() -> Void)?
  var onDidLayout: (() -> Void)?

  override func viewWillAppear(_ animated: Bool) {
    super.viewWillAppear(animated)
    onWillAppear?()
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    onDidLayout?()
  }
}

final class HybridNavigationSplit: HybridNavigationSplitSpec {
  typealias AllowedChildrenType = HybridNavigationScreen

  let view = UIView()
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  private let splitController = SplitViewController(style: .doubleColumn)
  private let delegate = SplitViewControllerDelegate()
  // UIKit shows the compact column when the primary and secondary don't fit, and those two when they do.
  private let primary = SplitColumn()
  private let secondary = SplitColumn()
  private let compact = SplitColumn()
  private let inspector = SplitColumn()
  private let inspectorSheetDelegate = ModalPresentationDelegate()
  // The first screen is shown in place of a detail and the second is the inspector. The rest are the routes, starting with the sidebar.
  private var screens: [HybridNavigationScreen] = []
  private var popListeners: [UUID: any Callback<Double, Void>] = [:]
  private var collapsedListeners: [UUID: any Callback<Bool, Void>] = [:]
  private var displayModeListeners: [UUID: any Callback<SplitDisplayMode, Void>] = [:]
  private var inspectorHiddenListeners: [UUID: any Callback<(), Void>] = [:]
  // Whether UIKit was last told to show its inspector column, or told us that the user closed it.
  private var showsInspectorColumn = false
  private var reportsDisplayModeSoon = false
  private var updatesControllersSoon = false
  private var updatesInspectorSoon = false
  // UIKit tells of no change for a split's first layout as it appears, and the window can have another width than the split last had.
  private var checksCollapsedOnLayout = true

  private(set) var isCollapsed: Bool

  var prefersCollapsed = false {
    didSet {
      updateCollapsedOverride()
      updateCollapsedBeforeShowing()
    }
  }

  var preferredDisplayMode: SplitDisplayMode = .automatic {
    didSet { splitController.preferredDisplayMode = UISplitViewController.DisplayMode(preferredDisplayMode) }
  }

  // The arrangement the listeners last heard of. UIKit's own can be one it only passes through, as it does while it expands.
  private(set) var displayMode: SplitDisplayMode = .sidebarbesidedetail

  var preferredSplitBehavior: SplitBehavior = .automatic {
    didSet { splitController.preferredSplitBehavior = UISplitViewController.SplitBehavior(preferredSplitBehavior) }
  }

  var showsSidebarToggle = true {
    didSet { splitController.displayModeButtonVisibility = showsSidebarToggle ? .automatic : .never }
  }

  var preferredSidebarWidth: Double? {
    didSet { splitController.preferredPrimaryColumnWidth = columnWidth(preferredSidebarWidth) }
  }

  var minimumSidebarWidth: Double? {
    didSet { splitController.minimumPrimaryColumnWidth = columnWidth(minimumSidebarWidth) }
  }

  var maximumSidebarWidth: Double? {
    didSet { splitController.maximumPrimaryColumnWidth = columnWidth(maximumSidebarWidth) }
  }

  var inspectorVisible = false {
    didSet { updateInspectorSoon() }
  }

  var preferredInspectorWidth: Double? {
    didSet {
      guard #available(iOS 26.0, *) else { return }
      // UIKit sizes the column anywhere between its limits, so all three hold it at the width asked for.
      let width = columnWidth(preferredInspectorWidth)
      splitController.preferredInspectorColumnWidth = width
      splitController.minimumInspectorColumnWidth = width
      splitController.maximumInspectorColumnWidth = width
    }
  }

  var minimumDetailWidth: Double? {
    didSet {
      guard #available(iOS 26.0, *) else { return }
      splitController.minimumSecondaryColumnWidth = columnWidth(minimumDetailWidth)
    }
  }

  override init() throws {
    isCollapsed = splitController.traitCollection.horizontalSizeClass == .compact
    try super.init()
    splitController.delegate = delegate
    splitController.setViewController(primary.navigation, for: .primary)
    splitController.setViewController(secondary.navigation, for: .secondary)
    splitController.setViewController(compact.navigation, for: .compact)
    if #available(iOS 26.0, *) {
      splitController.setViewController(inspector.navigation, for: .inspector)
      // UIKit shows a column as soon as it has a controller.
      splitController.hide(.inspector)
    }
    delegate.onCollapsedChanged = { [weak self] collapsed in self?.setCollapsed(collapsed) }
    splitController.onWillAppear = { [weak self] in self?.checksCollapsedOnLayout = true }
    splitController.onDidLayout = { [weak self] in self?.didLayout() }
    delegate.onDidHideInspector = { [weak self] in self?.didHideInspector() }
    inspectorSheetDelegate.onDidDismiss = { [weak self] _ in self?.didCloseInspector() }
    for column in [primary, secondary, compact, inspector] {
      column.navigation.delegate = column.delegate
      column.delegate.onWillShow = { [weak self, weak column] controller, animated in
        guard let self, let column else { return }
        guard let screen = screens.first(where: { $0.viewController.viewController === controller }) else { return }
        column.navigation.setNavigationBarHidden(!screen.headerShown, animated: animated)
        updateBarTint(for: controller, in: column.navigation)
      }
      column.delegate.onDidShow = { [weak self, weak column] in
        guard let self, let column else { return }
        didShow(in: column)
      }
    }
  }

  func attachTo(parent: any HybridViewControllerSpec) throws {
    let parentController = parent.viewController
    parentController.addChild(splitController)
    splitController.view.frame = view.bounds
    splitController.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(splitController.view)
    splitController.didMove(toParent: parentController)
    updateCollapsedOverride()
    updateCollapsedBeforeShowing()
    for column in [primary, secondary, compact] {
      column.delegate.updatePopGestures(in: column.navigation)
    }
    updateInspector()
  }

  func removeFromParent() throws {
    for column in [primary, secondary, compact] {
      column.delegate.restorePopGestures()
    }
    splitController.willMove(toParent: nil)
    splitController.view.removeFromSuperview()
    splitController.removeFromParent()
    // A sheet outlives the controller that opened it, so the inspector's sheet closes once the split is gone.
    // React also takes a split away to attach it again at once, when its navigator's state is replaced, and then the sheet stays.
    // React can drop the split before then, so this holds the two controllers and not the split.
    DispatchQueue.main.async { [splitController, navigation = inspector.navigation] in
      guard splitController.parent == nil else { return }
      // UIKit no longer hides a column for a split that has left its parent, so the sheet is closed directly.
      if navigation.presentingViewController != nil {
        navigation.dismiss(animated: true)
      }
    }
  }

  func appendChild(child: any HybridViewSpec) throws {
    guard let screen = child as? HybridNavigationScreen else {
      throw RuntimeError("A split navigator only accepts navigation screens.")
    }
    screens.removeAll { $0 === screen }
    screens.append(screen)
    screen.parentReference = self
    updateControllersSoon()
  }

  func insertBefore(child: any HybridViewSpec, beforeChild: any HybridViewSpec) throws {
    if child === beforeChild { return }
    guard let screen = child as? HybridNavigationScreen else {
      throw RuntimeError("A split navigator only accepts navigation screens.")
    }
    screens.removeAll { $0 === screen }
    guard let index = screens.firstIndex(where: { $0 === beforeChild }) else {
      throw RuntimeError("The screen to insert before is not in this split navigator.")
    }
    screens.insert(screen, at: index)
    screen.parentReference = self
    updateControllersSoon()
  }

  func removeChild(child: any HybridViewSpec) throws {
    screens.removeAll { $0 === child }
    child.parentReference = nil
    updateControllersSoon()
  }

  func addOnPopListener(listener: any Callback<Double, Void>) throws -> ListenerSubscription {
    let id = UUID()
    popListeners[id] = listener
    let remove: any Callback<(), Void> = .native { [weak self] in
      self?.popListeners.removeValue(forKey: id)
    }
    return ListenerSubscription(remove: remove)
  }

  func restoreScreens() throws {
    updateControllersSoon()
  }

  func addOnCollapsedChangedListener(listener: any Callback<Bool, Void>) throws -> ListenerSubscription {
    let id = UUID()
    collapsedListeners[id] = listener
    let remove: any Callback<(), Void> = .native { [weak self] in
      self?.collapsedListeners.removeValue(forKey: id)
    }
    return ListenerSubscription(remove: remove)
  }

  func addOnDisplayModeChangedListener(listener: any Callback<SplitDisplayMode, Void>) throws -> ListenerSubscription {
    let id = UUID()
    displayModeListeners[id] = listener
    let remove: any Callback<(), Void> = .native { [weak self] in
      self?.displayModeListeners.removeValue(forKey: id)
    }
    return ListenerSubscription(remove: remove)
  }

  func showSidebar() throws {
    if isCollapsed { return }
    splitController.show(.primary)
  }

  func hideSidebar() throws {
    if isCollapsed { return }
    splitController.hide(.primary)
  }

  func addOnInspectorHiddenListener(listener: any Callback<(), Void>) throws -> ListenerSubscription {
    let id = UUID()
    inspectorHiddenListeners[id] = listener
    let remove: any Callback<(), Void> = .native { [weak self] in
      self?.inspectorHiddenListeners.removeValue(forKey: id)
    }
    return ListenerSubscription(remove: remove)
  }

  private var isInWindow: Bool {
    return splitController.viewIfLoaded?.window != nil
  }

  private func columnWidth(_ width: Double?) -> CGFloat {
    guard let width else { return UISplitViewController.automaticDimension }
    return CGFloat(width)
  }

  private func updateCollapsedOverride() {
    if #available(iOS 17.0, *) {
      if prefersCollapsed {
        splitController.traitOverrides.horizontalSizeClass = .compact
      } else {
        splitController.traitOverrides.remove(UITraitHorizontalSizeClass.self)
      }
    } else {
      let traits = prefersCollapsed ? UITraitCollection(horizontalSizeClass: .compact) : nil
      splitController.parent?.setOverrideTraitCollection(traits, forChild: splitController)
    }
  }

  // UIKit tells of collapsing and expanding once the split is on screen. Until then the split goes by its own size class.
  private func updateCollapsedBeforeShowing() {
    if isInWindow { return }
    setCollapsed(prefersCollapsed || splitController.traitCollection.horizontalSizeClass == .compact)
  }

  private func updateBarTint(for controller: UIViewController, in navigation: UINavigationController) {
    applyBarTint(for: controller, in: navigation)
    // A cancelled back swipe keeps the previous screen on top.
    navigation.transitionCoordinator?.notifyWhenInteractionChanges { [weak self, weak navigation] context in
      guard context.isCancelled, let self, let navigation, let previous = context.viewController(forKey: .from) else { return }
      applyBarTint(for: previous, in: navigation)
    }
  }

  /// Applies a screen's header tint after it changes, if that screen is on top of its stack.
  func headerTintChanged(in controller: UIViewController) {
    guard let navigation = controller.navigationController, navigation.topViewController === controller else { return }
    applyBarTint(for: controller, in: navigation)
  }

  private func applyBarTint(for controller: UIViewController, in navigation: UINavigationController) {
    let tint = screens.first { $0.viewController.viewController === controller }?.headerTint
    navigation.applyHeaderTint(tint, for: controller)
  }

  private func setCollapsed(_ collapsed: Bool) {
    guard isCollapsed != collapsed else { return }
    isCollapsed = collapsed
    // UIKit animates between the two arrangements itself.
    updateControllers(animated: false)
    let currentListeners = Array(collapsedListeners.values)
    for listener in currentListeners {
      do {
        try listener.callSync(collapsed)
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }

  // One commit can remove a screen and add another, and the stacks only change for what is left after it.
  private func updateControllersSoon() {
    // Nothing shows before the split is in a window, so there it changes at once.
    guard isInWindow else {
      updateControllers(animated: false)
      return
    }
    if updatesControllersSoon { return }
    updatesControllersSoon = true
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      updatesControllersSoon = false
      updateControllers(animated: isInWindow)
    }
  }

  private func updateControllers(animated: Bool) {
    guard let placeholder = screens.first else { return }
    let panel = screens.dropFirst().prefix(1).map { $0.viewController.viewController }
    let routes = screens.dropFirst(2).map { $0.viewController.viewController }
    let details = Array(routes.dropFirst())
    let sidebar = isCollapsed ? [] : Array(routes.prefix(1))
    let detail = isCollapsed || details.isEmpty ? [placeholder.viewController.viewController] : details
    let stack = isCollapsed ? routes : []
    // Selecting another detail replaces what the column shows. Only a screen pushed above it slides in.
    let keepsRoot = secondary.navigation.viewControllers.first === detail.first
    let shownDetail = secondary.navigation.topViewController
    let targets = [
      (column: primary, controllers: sidebar, animated: false),
      (column: secondary, controllers: detail, animated: animated && !isCollapsed && keepsRoot),
      (column: compact, controllers: stack, animated: animated && isCollapsed),
      (column: inspector, controllers: panel, animated: false),
    ]
    // A controller has one parent, so every stack gives up the screens another one takes before any of them takes one.
    for target in targets {
      let taken = targets.filter { $0.column !== target.column }.flatMap { $0.controllers }
      let current = target.column.navigation.viewControllers
      let kept = current.filter { controller in !taken.contains { $0 === controller } }
      if kept.count < current.count {
        setControllers(kept, in: target.column, animated: false)
      }
    }
    for target in targets {
      setControllers(target.controllers, in: target.column, animated: target.animated)
    }
    // Like UIKit's showDetailViewController, a screen newly shown beside the sidebar takes the place of a sidebar that is over it, also one pushed from the sidebar.
    if animated, !isCollapsed, !details.isEmpty, detail.last !== shownDetail, splitController.displayMode == .oneOverSecondary {
      splitController.hide(.primary)
    }
  }

  private func setControllers(_ controllers: [UIViewController], in column: SplitColumn, animated: Bool) {
    let controllers = controllers.isEmpty ? [column.standIn] : controllers
    // UIKit drops a screen from the stack as soon as a back gesture ends. When React removes that screen too, it must not count as popped again.
    column.expectedCount = controllers.count
    if column.navigation.viewControllers == controllers { return }
    column.navigation.setViewControllers(controllers, animated: animated)
  }

  private func didShow(in column: SplitColumn) {
    let count = column.navigation.viewControllers.count
    let removedCount = column.expectedCount - count
    column.expectedCount = count
    // Before iOS 26 the inspector is a sheet of the split's own, which can only open once the split is on screen.
    updateInspector()
    guard removedCount > 0 else { return }
    let currentListeners = Array(popListeners.values)
    let removedCountValue = Double(removedCount)
    for listener in currentListeners {
      do {
        try listener.callSync(removedCountValue)
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }

  // React can hide the inspector and show it again in one turn, as when the screen focused next sets its inspector in an effect. The inspector only changes for where that ends.
  private func updateInspectorSoon() {
    if updatesInspectorSoon { return }
    updatesInspectorSoon = true
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      updatesInspectorSoon = false
      updateInspector()
    }
  }

  private func updateInspector() {
    if #available(iOS 26.0, *) {
      if inspectorVisible == showsInspectorColumn { return }
      showsInspectorColumn = inspectorVisible
      // UIKit shows the column as a sheet by itself where it doesn't fit.
      if inspectorVisible {
        splitController.show(.inspector)
      } else {
        splitController.hide(.inspector)
      }
      return
    }
    let isOpen = inspector.navigation.presentingViewController != nil
    // A sheet finishes sliding before it can slide the other way, so this runs again once it has.
    if inspectorVisible, !isOpen, isInWindow {
      inspector.navigation.presentationController?.delegate = inspectorSheetDelegate
      inspector.navigation.sheetPresentationController?.detents = [.medium(), .large()]
      splitController.present(inspector.navigation, animated: true) { [weak self] in self?.updateInspector() }
    } else if !inspectorVisible, isOpen {
      inspector.navigation.dismiss(animated: true) { [weak self] in self?.updateInspector() }
    }
  }

  private func didHideInspector() {
    // UIKit reports this as soon as a finger starts pulling the sheet down, and the user can still let go of it.
    // Only once the inspector has left the window is it closed.
    guard showsInspectorColumn, inspector.navigation.viewIfLoaded?.window == nil else { return }
    didCloseInspector()
  }

  // The user closed the inspector. React hears of it here and hides it as well.
  private func didCloseInspector() {
    showsInspectorColumn = false
    inspectorVisible = false
    let currentListeners = Array(inspectorHiddenListeners.values)
    for listener in currentListeners {
      do {
        try listener.callSync()
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }

  private func didLayout() {
    if checksCollapsedOnLayout, isInWindow {
      checksCollapsedOnLayout = false
      setCollapsed(splitController.isCollapsed)
    }
    reportDisplayModeSoon()
  }

  // A layout can be one of several in a row, and React must not change the split in the middle of one.
  private func reportDisplayModeSoon() {
    if reportsDisplayModeSoon { return }
    reportsDisplayModeSoon = true
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      reportsDisplayModeSoon = false
      reportDisplayMode()
    }
  }

  private func reportDisplayMode() {
    // The mode UIKit has while collapsed isn't an arrangement of the sidebar and detail.
    guard !isCollapsed, let mode = SplitDisplayMode(splitController.displayMode), mode != displayMode else { return }
    displayMode = mode
    let currentListeners = Array(displayModeListeners.values)
    for listener in currentListeners {
      do {
        try listener.callSync(mode)
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }
}

private extension SplitDisplayMode {
  init?(_ displayMode: UISplitViewController.DisplayMode) {
    switch displayMode {
    case .secondaryOnly:
      self = .detailonly
    case .oneBesideSecondary:
      self = .sidebarbesidedetail
    case .oneOverSecondary:
      self = .sidebaroverdetail
    default:
      return nil
    }
  }
}

private extension UISplitViewController.DisplayMode {
  init(_ displayMode: SplitDisplayMode) {
    switch displayMode {
    case .automatic:
      self = .automatic
    case .detailonly:
      self = .secondaryOnly
    case .sidebarbesidedetail:
      self = .oneBesideSecondary
    case .sidebaroverdetail:
      self = .oneOverSecondary
    }
  }
}

private extension UISplitViewController.SplitBehavior {
  init(_ behavior: SplitBehavior) {
    switch behavior {
    case .automatic:
      self = .automatic
    case .tile:
      self = .tile
    case .overlay:
      self = .overlay
    case .displace:
      self = .displace
    }
  }
}
