internal import NitroModules
internal import UIKit

/// A scroll view's `panGestureRecognizer`, so gesture relations in JavaScript can refer to it.
final class HybridScrollPanGestureRecognizer: HybridGestureRecognizerSpec, HybridGestureRecognizer {
  let gestureRecognizer: UIPanGestureRecognizer
  weak var owner: (any HybridViewSpec)?

  init(_ gestureRecognizer: UIPanGestureRecognizer) throws {
    self.gestureRecognizer = gestureRecognizer
    try super.init()
  }
}

/// A scroll view that knows its hybrid view, so a gesture delegate can find the hybrid of its pan.
final class NitroScrollView: UIScrollView {
  weak var owner: HybridScrollView?
}
