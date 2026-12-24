internal import Foundation
public import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
public import UIKit

public final class HybridWindowScene: HybridWindowSceneSpec {
  public let scene: UIWindowScene
  public let initialURLs: [String]
  private var urlListeners: [UUID: any Callback<String, Void>] = [:]
  public private(set) var activationState: SceneActivationState
  private var activationListeners: [UUID: any Callback<SceneActivationState, Void>] = [:]

  public var windows: [any HybridWindowSpec] {
    return scene.windows.map { HybridWindow(window: $0) }
  }

  public init(scene: UIWindowScene, initialURLs: [String]) {
    self.scene = scene
    self.initialURLs = initialURLs
    // A runtime reload can mount a new root in an already active scene.
    switch scene.activationState {
    case .unattached: activationState = .unattached
    case .background: activationState = .background
    case .foregroundInactive: activationState = .foregroundInactive
    case .foregroundActive: activationState = .foregroundActive
    @unknown default: preconditionFailure("Unknown window scene activation state")
    }
    // The generated base initializer is empty. Wrapping this UIKit object cannot fail.
    try! super.init()
  }

  public func addOnOpenURLListener(listener: any Callback<String, Void>) throws -> ListenerSubscription {
    let id = UUID()
    urlListeners[id] = listener
    let remove: any Callback<(), Void> = .native { [weak self] in
      self?.urlListeners.removeValue(forKey: id)
    }
    return ListenerSubscription(remove: remove)
  }

  public func receiveURL(_ url: String) {
    let current = urlListeners.values
    for listener in current {
      do {
        try listener.callSync(url)
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }

  public func addOnActivationStateChangedListener(
    listener: any Callback<SceneActivationState, Void>
  ) throws -> ListenerSubscription {
    let id = UUID()
    activationListeners[id] = listener
    let remove: any Callback<(), Void> = .native { [weak self] in
      self?.activationListeners.removeValue(forKey: id)
    }
    return ListenerSubscription(remove: remove)
  }

  public func updateActivationState(_ state: SceneActivationState) {
    guard state != activationState else { return }
    // UIKit's "will" callbacks run before the underlying scene changes state.
    activationState = state
    let current = activationListeners.values
    for listener in current {
      do {
        try listener.callSync(state)
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }

  public func dispose() {
    urlListeners.removeAll()
    activationListeners.removeAll()
  }
}
