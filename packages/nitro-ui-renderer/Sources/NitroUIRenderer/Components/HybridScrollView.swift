//
//  HybridScrollView.swift
//  NitroUIRenderer
//
//  Created by Hanno Gödecke on 29.09.2026.
//
// .contentSize is set by HybridScrollViewContent

import Foundation
import UIKit
import NitroModules

final class HybridScrollView: HybridScrollViewSpec {
  typealias AllowedChildrenType = any ScrollViewContent

  let view: NitroScrollView

  /// Wraps the scroll view's own pan, which UIKit owns.
  private let scrollPan: HybridScrollPanGestureRecognizer

  var panGestureRecognizer: any HybridGestureRecognizerSpec { scrollPan }

  override init() throws {
    let scrollView = NitroScrollView()
    view = scrollView
    scrollPan = try HybridScrollPanGestureRecognizer(scrollView.panGestureRecognizer)
    try super.init()
    scrollPan.owner = self
    view.owner = self
  }

  private var scrollDelegate: ScrollEventDelegate?

  func setOnScroll(callback: (any Callback<ScrollEvent, Void>)?) throws {
    scrollDelegate = callback.map(ScrollEventDelegate.init)
    view.delegate = scrollDelegate
  }

  let layoutNode: LayoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  var showsVerticalScrollIndicator: Bool {
    get { view.showsVerticalScrollIndicator }
    set { view.showsVerticalScrollIndicator = newValue }
  }

  var showsHorizontalScrollIndicator: Bool {
    get { view.showsHorizontalScrollIndicator }
    set { view.showsHorizontalScrollIndicator = newValue }
  }

  var contentInsetAdjustmentBehavior: ContentInsetAdjustmentBehavior = .automatic {
    didSet {
      switch contentInsetAdjustmentBehavior {
      case .automatic: view.contentInsetAdjustmentBehavior = .automatic
      case .scrollableaxes: view.contentInsetAdjustmentBehavior = .scrollableAxes
      case .never: view.contentInsetAdjustmentBehavior = .never
      case .always: view.contentInsetAdjustmentBehavior = .always
      }
    }
  }

  // Only Android uses this.
  var isNestedScrollingEnabled: Bool?
}
