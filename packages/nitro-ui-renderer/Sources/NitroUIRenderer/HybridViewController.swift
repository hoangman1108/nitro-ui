internal import Foundation
public import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
public import UIKit

public final class HybridViewController: HybridViewControllerSpec {
  private let controller = CustomViewController()

  public var viewController: UIViewController {
    return controller
  }

  public override init() throws {
    try super.init()
  }

  // Created on first access so `viewController.view` isn't loaded at init.
  // Every read must return the same wrapper so its layout node keeps its children.
  private lazy var rootView = HybridView(view: viewController.view)

  public var view: any HybridViewSpec {
    return rootView
  }

  public var keyboardInset: Double {
    return controller.keyboard.inset
  }

  public func addOnKeyboardInsetChangedListener(listener: any Callback<Double, Void>) throws -> ListenerSubscription {
    return controller.keyboard.add { inset in
      do {
        try listener.callSync(inset)
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }

  public func addOnSizeChangedListener(listener: any Callback<Size, Void>) throws -> ListenerSubscription {
    return controller.sizeListeners.add(listener)
  }

  public func addOnSafeAreaInsetsChangedListener(listener: any Callback<EdgeInsets, Void>) throws -> ListenerSubscription {
    return controller.addOnSafeAreaInsetsChangedListener { insets in
      do {
        try listener.callSync(insets)
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }
  
  public func present(other: any HybridViewControllerSpec, animated: Bool, completion: any Callback<(), Void>) throws {
    self.viewController.present(other.viewController,
                                animated: animated) {
      do {
        try completion.callSync()
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }
  
  public func dismiss(animated: Bool, completion: any Callback<(), Void>) throws {
    self.viewController.dismiss(animated: animated) {
      do {
        try completion.callSync()
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }
  
  public func addOnKeyPressedListener(key: String, modifiers: [ModifierKey], onPress: any Callback<(), Void>) throws -> ListenerSubscription {
    controller.addOnKeyPressedListener(key: key,
                                                modifiers: modifiers) {
      do {
        try onPress.callSync()
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }
}
