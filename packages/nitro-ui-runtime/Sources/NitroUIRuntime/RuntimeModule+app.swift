@_exported public import NitroUIRuntimeCore
internal import NitroUIRuntimeCxx
@_exported public import NitroUIRuntimeNetworking

extension RuntimeModule {
  /// Layout, the renderer and navigation, with the app's precompiled framework in Release builds.
  public static var ui: RuntimeModule {
    return RuntimeModule(bindings: NitroUIGetUIBindings()) {
      NitroUIRegisterUIClasses()
    }
  }
}

extension Array where Element == RuntimeModule {
  /// Everything a NitroUI app uses: networking and the UI.
  public static var app: [RuntimeModule] {
    return [.networking, .ui]
  }
}
