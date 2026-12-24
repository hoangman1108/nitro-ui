//
//  HybridAnimator.swift
//  NitroUIRenderer
//
//  Created by Hanno Gödecke on 21.10.2026.
//

internal import NitroModules
import UIKit

class HybridAnimator : HybridAnimatorSpec {
  var animator: UIViewPropertyAnimator
  
  init(animator: UIViewPropertyAnimator) throws {
    self.animator = animator
    try super.init()
  }
  
  func startAnimation(afterDelay: Double?) throws {
    // Native layout disables implicit frame animations. A size listener or its
    // React layout effect can still start an explicit animation during that pass.
    let enableForStart = LayoutRequests.shared.suppressesAnimations && !UIView.areAnimationsEnabled
    if enableForStart { UIView.setAnimationsEnabled(true) }
    defer {
      if enableForStart { UIView.setAnimationsEnabled(false) }
    }

    guard let delay = afterDelay else {
      animator.startAnimation()
      return
    }
    animator.startAnimation(afterDelay: delay)
  }
  
  func pauseAnimation() throws {
    animator.pauseAnimation()
  }
  
  func stopAnimation(withoutFinishing: Bool?) throws {
    animator.stopAnimation(withoutFinishing ?? false)
  }
  
  
}
