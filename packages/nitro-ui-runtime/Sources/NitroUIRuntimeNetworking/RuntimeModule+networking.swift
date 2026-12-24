public import NitroUIRuntimeCore
internal import NitroUIRuntimeNetworkingCxx

extension RuntimeModule {
  /// The HybridObjects behind `fetch` and `WebSocket`.
  /// Import `nitro-networking/globals` in JavaScript to install `fetch`.
  public static var networking: RuntimeModule {
    return RuntimeModule { NitroUIRegisterNetworkingClasses() }
  }
}
