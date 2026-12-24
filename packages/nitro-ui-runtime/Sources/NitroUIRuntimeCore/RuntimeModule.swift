package import NitroUIRuntimeCoreCxx

/// Native code that JavaScript in a ``JSRuntime`` can use.
///
/// A package that ships Nitro modules can offer its own:
///
/// ```swift
/// extension RuntimeModule {
///   public static var camera: RuntimeModule {
///     return RuntimeModule { registerCameraHybridClasses() }
///   }
/// }
/// ```
public struct RuntimeModule {
  let registerHybridClasses: () -> Void
  let bindings: margelo.nitro.runtime.RuntimeBindings?

  /// Creates a module from the function that registers its HybridClasses.
  /// The function runs each time a runtime is created with this module, so it must allow repeated calls.
  public init(registerHybridClasses: @escaping () -> Void) {
    self.registerHybridClasses = registerHybridClasses
    self.bindings = nil
  }

  /// Creates a module that also installs bindings into each runtime.
  /// A runtime installs the bindings of one module only, so no module besides `.ui` can have them.
  package init(bindings: margelo.nitro.runtime.RuntimeBindings, registerHybridClasses: @escaping () -> Void) {
    self.registerHybridClasses = registerHybridClasses
    self.bindings = bindings
  }
}
