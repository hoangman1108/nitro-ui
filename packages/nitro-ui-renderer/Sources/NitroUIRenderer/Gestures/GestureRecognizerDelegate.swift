internal import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
internal import UIKit

/// A gesture whose JavaScript callbacks answer its `UIGestureRecognizerDelegate` methods.
protocol DelegatedGestureRecognizer: HybridGestureRecognizerSpec {
  /// The spec type the callbacks receive the gesture as.
  associatedtype Spec

  var spec: Spec { get }
  var gestureRecognizerShouldBegin: (any Callback<(Spec, any HybridViewSpec), Bool>)? { get }
  var shouldRecognizeSimultaneouslyWith: (any Callback<(Spec, any HybridGestureRecognizerSpec), Bool>)? { get }
  var shouldRequireFailureOf: (any Callback<(Spec, any HybridGestureRecognizerSpec), Bool>)? { get }
  var shouldBeRequiredToFailBy: (any Callback<(Spec, any HybridGestureRecognizerSpec), Bool>)? { get }
}

final class GestureRecognizerDelegate: NSObject, UIGestureRecognizerDelegate {
  private enum Relation {
    case recognizeSimultaneously
    case requireFailure
    case beRequiredToFail
  }

  /// The gesture this delegate answers for, so another gesture's delegate can pass it to JavaScript.
  private weak var gesture: (any HybridGestureRecognizerSpec)?
  private let shouldBegin: () throws -> Bool
  private let relate: (Relation, any HybridGestureRecognizerSpec) throws -> Bool

  init<G: DelegatedGestureRecognizer>(_ gesture: G) {
    self.gesture = gesture
    self.shouldBegin = { [weak gesture] in
      guard let gesture, let view = gesture.owner else { return false }
      return try gesture.gestureRecognizerShouldBegin?.callSync((gesture.spec, view)) ?? true
    }
    self.relate = { [weak gesture] relation, other in
      guard let gesture else { return false }
      let callback: (any Callback<(G.Spec, any HybridGestureRecognizerSpec), Bool>)?
      switch relation {
      case .recognizeSimultaneously: callback = gesture.shouldRecognizeSimultaneouslyWith
      case .requireFailure: callback = gesture.shouldRequireFailureOf
      case .beRequiredToFail: callback = gesture.shouldBeRequiredToFailBy
      }
      return try callback?.callSync((gesture.spec, other)) ?? false
    }
  }

  func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
    do {
      return try shouldBegin()
    } catch {
      UncaughtErrorReporter.report(.uiCallback, error)
      return false
    }
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    answer(.recognizeSimultaneously, with: otherGestureRecognizer)
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRequireFailureOf otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    answer(.requireFailure, with: otherGestureRecognizer)
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldBeRequiredToFailBy otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    answer(.beRequiredToFail, with: otherGestureRecognizer)
  }

  /// UIKit's default answer, no, for a gesture JavaScript cannot refer to, such as a text field's.
  private func answer(_ relation: Relation, with recognizer: UIGestureRecognizer) -> Bool {
    guard let other = Self.gesture(for: recognizer) else { return false }
    do {
      return try relate(relation, other)
    } catch {
      UncaughtErrorReporter.report(.uiCallback, error)
      return false
    }
  }

  /// The hybrid gesture JavaScript knows [recognizer] as.
  private static func gesture(for recognizer: UIGestureRecognizer) -> (any HybridGestureRecognizerSpec)? {
    if let delegate = recognizer.delegate as? GestureRecognizerDelegate { return delegate.gesture }
    if let scrollView = recognizer.view as? NitroScrollView, recognizer === scrollView.panGestureRecognizer {
      return scrollView.owner?.panGestureRecognizer
    }
    return nil
  }
}
