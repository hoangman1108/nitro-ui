internal import NitroModules

final class HybridViewSizeObserver: HybridViewSizeObserverSpec {
  static func subscribe(view: any HybridViewSpec, listener: any Callback<Size, Void>) throws -> ListenerSubscription {
    return view.layoutNode.observeSize(of: view, listener: listener)
  }
}
