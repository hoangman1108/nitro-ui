//
//  HybridPanGestureRecognizer.swift
//  NitroUIRenderer
//
//  Created by Hanno Gödecke on 20.10.2026.
//

internal import NitroModules
internal import UIKit

final class HybridPanGestureRecognizer : HybridPanGestureRecognizerSpec, HybridGestureRecognizer, DelegatedGestureRecognizer {
  var gestureRecognizer: UIPanGestureRecognizer = UIPanGestureRecognizer()
  private lazy var recognitionDelegate = GestureRecognizerDelegate(self)
  weak var owner: (any HybridViewSpec)?
  var gestureRecognizerShouldBegin: (any Callback<(any HybridPanGestureRecognizerSpec, any HybridViewSpec), Bool>)?
  var shouldRecognizeSimultaneouslyWith: (any Callback<(any HybridPanGestureRecognizerSpec, any HybridGestureRecognizerSpec), Bool>)?
  var shouldRequireFailureOf: (any Callback<(any HybridPanGestureRecognizerSpec, any HybridGestureRecognizerSpec), Bool>)?
  var shouldBeRequiredToFailBy: (any Callback<(any HybridPanGestureRecognizerSpec, any HybridGestureRecognizerSpec), Bool>)?
  var spec: any HybridPanGestureRecognizerSpec { self }
  var onPan: any Callback<(any HybridPanGestureRecognizerSpec, any HybridViewSpec), Void>?
  
  override init() throws {
    try super.init()
    gestureRecognizer.delegate = recognitionDelegate
    let action = #selector(handlePan(_:))
    self.gestureRecognizer.addTarget(self, action: action)
  }

  func dispose() {
    gestureRecognizerShouldBegin = nil
    shouldRecognizeSimultaneouslyWith = nil
    shouldRequireFailureOf = nil
    shouldBeRequiredToFailBy = nil
    onPan = nil
    disposeGestureRecognizer()
  }

  var maximumNumberOfTouches: Double {
    get {
      return Double(gestureRecognizer.maximumNumberOfTouches)
    }
    set {
      gestureRecognizer.maximumNumberOfTouches = Int(newValue)
    }
  }

  var minimumNumberOfTouches: Double {
    get {
      return Double(gestureRecognizer.minimumNumberOfTouches)
    }
    set {
      gestureRecognizer.minimumNumberOfTouches = Int(newValue)
    }
  }

  func translation(inParent: any HybridViewSpec) throws -> Point {
    let translation = gestureRecognizer.translation(in: inParent.view)
    return Point(translation)
  }

  func velocity(inParent: any HybridViewSpec) throws -> Point {
    let velocity = gestureRecognizer.velocity(in: inParent.view)
    return Point(velocity)
  }
  
  @objc private func handlePan(_ recognizer: UIPanGestureRecognizer) throws {
    guard let owner else { return }
    try onPan?.callSync((self, owner))
  }
}
