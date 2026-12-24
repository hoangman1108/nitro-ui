internal import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
internal import UIKit

/// The layout passes that native views asked for with ``View/invalidateLayout()``. Main thread only.
///
/// A pass has to run before the frame that shows the changed content is drawn. Which part of the run loop starts the
/// commit of that frame differs between iOS versions, so a request does not try to run ahead of it. It marks the view
/// of the view controller above it for layout. Core Animation lays that view out inside the commit, ahead of drawing,
/// and the view controller runs the pending passes there.
///
/// A request also runs in the next turn of the run loop if no layout picked it up by then. That covers a view that
/// is not on screen, which no commit lays out, and it keeps frames that code reads back from being stale for long.
/// It makes no promise about the draw.
final class LayoutRequests {
  static let shared = LayoutRequests()

  private struct Request {
    weak var view: (any View)?
  }

  // Edits and commits do not add up to this many passes within one turn of the run loop. A view that calls
  // `invalidateLayout()` every time it receives a frame, in `setFrame` or `layoutSubviews`, does, and would otherwise
  // never let the commit finish.
  private static let layoutPassLimit = 8

  private var requests: [Request] = []
  private var isFlushScheduled = false
  /// Whether a pass is laying out a tree right now.
  private(set) var isRunning = false
  private(set) var suppressesAnimations = false
  // The passes that ran from a view controller's layout in this turn of the run loop.
  private var layoutPasses = 0
  #if DEBUG
    private var reportedViewTypes: Set<ObjectIdentifier> = []
  #endif

  func add(_ view: any View) {
    if layoutPasses < Self.layoutPassLimit {
      viewController(above: view.view)?.view.setNeedsLayout()
    } else {
      reportPassLimit(reachedBy: view)
    }
    // Typing can change the text more than once per edit. One request covers the view until its pass ran.
    if let last = requests.last, last.view === view { return }
    let request = Request(view: view)
    requests.append(request)
    scheduleFlush()
  }

  /// Runs the pending passes from the layout of a view controller's view.
  ///
  /// UIKit lays that view out in a commit, and also when code asks for layout synchronously, which can happen in the
  /// middle of a React update. The pass then lays the tree out as it is at that point. The update runs layout again
  /// at its end, before anything is drawn.
  func runFromLayout() {
    if requests.isEmpty || isRunning { return }
    layoutPasses += 1
    // UIKit also lays this view out inside its own animation blocks, such as the one that moves what follows the
    // keyboard. The new frames belong to the content and must not animate along.
    suppressesAnimations = UIView.areAnimationsEnabled
    defer { suppressesAnimations = false }
    UIView.performWithoutAnimation { runPending() }
  }

  private func scheduleFlush() {
    if isFlushScheduled { return }
    isFlushScheduled = true
    let runLoop = CFRunLoopGetMain()
    CFRunLoopPerformBlock(runLoop, CFRunLoopMode.commonModes.rawValue) {
      LayoutRequests.shared.flush()
    }
    // A block does not wake the run loop, and a request can come from an observer that runs just before it sleeps.
    CFRunLoopWakeUp(runLoop)
  }

  private func flush() {
    isFlushScheduled = false
    layoutPasses = 0
    if requests.isEmpty || isRunning { return }
    runPending()
  }

  private func runPending() {
    isRunning = true
    defer { isRunning = false }
    // A request that one of these passes causes gets a pass of its own.
    let current = requests
    requests = []
    for request in current {
      // A React update that ran first left the tree clean, and this does nothing.
      request.view?.layoutNode.layoutIfNeeded()
    }
  }

  private func reportPassLimit(reachedBy view: any View) {
    #if DEBUG
      let viewType = type(of: view.view)
      let identifier = ObjectIdentifier(viewType)
      let isFirstReport = reportedViewTypes.insert(identifier).inserted
      if !isFirstReport { return }
      let limit = Self.layoutPassLimit
      let message =
        "\(viewType) asked for layout again after each of \(limit) layout passes in one turn of the run loop. "
        + "Call invalidateLayout() only when the content's size changed, not every time the view receives a frame "
        + "in setFrame or layoutSubviews."
      let error = RuntimeError(message)
      UncaughtErrorReporter.report(.uiCallback, error)
    #endif
  }

  /// The renderer's nearest view controller whose view holds `view`.
  private func viewController(above view: UIView) -> CustomViewController? {
    var responder: UIResponder? = view
    while let current = responder {
      if let controller = current as? CustomViewController { return controller }
      responder = current.next
    }
    return nil
  }
}
