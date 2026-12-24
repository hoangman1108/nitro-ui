internal import Foundation
internal import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
internal import UIKit

final class HybridApplicationLifecycle: HybridApplicationLifecycleSpec {
  private var listeners: [(id: Int, callback: any Callback<ApplicationState, Void>)] = []
  private var nextListenerId = 0
  private var observers: [any NSObjectProtocol] = []
  private var lastState = ApplicationState.background
  private var isEmitting = false

  var state: ApplicationState {
    // UIKit posts the "will" notifications before updating applicationState.
    if isEmitting { return lastState }
    return ApplicationState(UIApplication.shared.applicationState)
  }

  func addOnStateChangedListener(listener: any Callback<ApplicationState, Void>) throws -> ListenerSubscription {
    if listeners.isEmpty {
      startObserving()
    }
    let id = nextListenerId
    nextListenerId += 1
    listeners.append((id: id, callback: listener))
    return ListenerSubscription(remove: .native { [weak self] in
      self?.removeListener(id: id)
    })
  }

  // Deinit can run on Hermes' finalizer thread; NotificationCenter allows removal from any thread.
  deinit {
    stopObserving()
  }

  private func removeListener(id: Int) {
    guard let index = listeners.firstIndex(where: { $0.id == id }) else { return }
    listeners.remove(at: index)
    if listeners.isEmpty {
      stopObserving()
    }
  }

  // Observing only while listeners exist keeps apps that never subscribe free of notification work.
  private func startObserving() {
    lastState = state
    let center = NotificationCenter.default
    observers = [
      center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: nil) { [weak self] _ in
        self?.emit(.inactive)
      },
      center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { [weak self] _ in
        self?.emit(.active)
      },
      center.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: nil) { [weak self] _ in
        self?.emit(.inactive)
      },
      center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil) { [weak self] _ in
        self?.emit(.background)
      },
    ]
  }

  private func stopObserving() {
    let center = NotificationCenter.default
    for observer in observers {
      center.removeObserver(observer)
    }
    observers.removeAll()
  }

  private func emit(_ state: ApplicationState) {
    guard state != lastState else { return }
    lastState = state
    isEmitting = true
    defer { isEmitting = false }
    // A listener may unsubscribe while it runs. Iterating a copy shares storage unless that happens.
    let current = listeners
    for listener in current {
      do {
        try listener.callback.callSync(state)
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }
}

private extension ApplicationState {
  init(_ state: UIApplication.State) {
    switch state {
    case .active: self = .active
    case .inactive: self = .inactive
    case .background: self = .background
    @unknown default: self = .background
    }
  }
}
