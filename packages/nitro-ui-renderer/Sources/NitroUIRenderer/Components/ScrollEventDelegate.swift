internal import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
internal import UIKit

final class ScrollEventDelegate: NSObject, UIScrollViewDelegate {
  private let callback: any Callback<ScrollEvent, Void>

  init(_ callback: any Callback<ScrollEvent, Void>) {
    self.callback = callback
  }

  func scrollViewDidScroll(_ scrollView: UIScrollView) {
    Self.report(scrollView, to: callback)
  }

  static func report(_ scrollView: UIScrollView, to callback: any Callback<ScrollEvent, Void>) {
    let offset = scrollView.contentOffset
    let point = Point(x: offset.x, y: offset.y)
    let event = ScrollEvent(contentOffset: point)
    do {
      try callback.callSync(event)
    } catch {
      UncaughtErrorReporter.report(.uiCallback, error)
    }
  }
}
