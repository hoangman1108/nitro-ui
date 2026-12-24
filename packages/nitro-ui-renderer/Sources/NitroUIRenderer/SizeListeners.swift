internal import Foundation
internal import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting

// UIKit layout and JavaScript access this registry on the main thread.
final class SizeListeners {
  private var listeners: [UUID: any Callback<Size, Void>] = [:]
  private var previousSize: CGSize?

  init(initialSize: CGSize? = nil) {
    previousSize = initialSize
  }

  func add(_ listener: any Callback<Size, Void>, onEmpty: (() -> Void)? = nil) -> ListenerSubscription {
    let id = UUID()
    listeners[id] = listener
    let remove: any Callback<(), Void> = .native { [weak self] in
      guard let self, listeners.removeValue(forKey: id) != nil else { return }
      if listeners.isEmpty { onEmpty?() }
    }
    return ListenerSubscription(remove: remove)
  }

  func emitIfChanged(_ nativeSize: CGSize) {
    guard previousSize != nativeSize else { return }
    previousSize = nativeSize
    let width = Double(nativeSize.width)
    let height = Double(nativeSize.height)
    let size = Size(width: width, height: height)
    for listener in listeners.values {
      do {
        try listener.callSync(size)
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }
}
