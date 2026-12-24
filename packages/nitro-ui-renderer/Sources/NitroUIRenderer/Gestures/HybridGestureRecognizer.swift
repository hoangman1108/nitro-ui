//
//  HybridGestureRecognizer.swift
//  NitroUIRenderer
//
//  Created by Hanno Gödecke on 19.10.2026.
//

public import UIKit

public protocol HybridGestureRecognizer: AnyObject {
  associatedtype Recognizer: UIGestureRecognizer
  var gestureRecognizer: Recognizer { get }
  var owner: (any HybridViewSpec)? { get set }
  
  var numberOfTouches: Double { get }
  var isEnabled: Bool { get set }
  var state: GestureRecognizerState { get }
}

extension HybridGestureRecognizer {
  var numberOfTouches: Double {
    get {
      return Double(gestureRecognizer.numberOfTouches)
    }
  }
  
  var isEnabled: Bool {
    get {
      return gestureRecognizer.isEnabled
    }
    set {
      gestureRecognizer.isEnabled = newValue
    }
  }
  
  var state: GestureRecognizerState {
    get {
      return GestureRecognizerState(gestureRecognizer.state)
    }
  }

  func location(inView: any HybridViewSpec) throws -> Point {
    let location = gestureRecognizer.location(in: inView.view)
    return Point(location)
  }
}
