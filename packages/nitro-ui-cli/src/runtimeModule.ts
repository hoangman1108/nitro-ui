import { reservedNamespaces } from './createModule'
import type { NativeModule } from './nativeModules'

// NitroUI's own modules on RuntimeModule.
const frameworkProperties = new Set(['networking', 'ui'])

/** The module's property on `RuntimeModule`, so `NitroStorage` becomes `.nitroStorage` and `MMKVStorage` becomes `.mmkvStorage`. */
export function runtimeModuleProperty(name: string): string {
  const property = name.replace(/^[A-Z]+(?![a-z])|^[A-Z]/, (prefix) => prefix.toLowerCase())
  return reservedNamespaces.has(property) || frameworkProperties.has(property) ? `${property}Module` : property
}

/** Generates the Swift package targets that make a native module available to a `JSRuntime`. */
export function runtimeModule(module: Pick<NativeModule, 'name' | 'wrapper' | 'namespace' | 'iosInitializer'>) {
  const target = `${module.name}RuntimeModule`
  const cxxTarget = `${target}Cxx`
  const property = runtimeModuleProperty(module.name)
  const register = `nitroUIRegister${module.name}`
  // Swift can't name the generated C++ function reliably, because every Nitro module extends the same namespace.
  const targets = `
    .target(
      name: "${cxxTarget}",
      dependencies: [.product(name: "${module.name}", package: "${module.wrapper}")],
      path: "Modules/${target}/Cxx",
      publicHeadersPath: "include"
    ),
    .target(
      name: "${target}",
      dependencies: [
        "${cxxTarget}",
        .product(name: "NitroUIRuntimeCore", package: "nitro-ui-runtime")
      ],
      path: "Modules/${target}/Swift",
      swiftSettings: [.interoperabilityMode(.Cxx)]
    )
`.slice(1, -1)
  const header = `
#pragma once
#ifdef __cplusplus
extern "C" {
#endif
void ${register}(void);
#ifdef __cplusplus
}
#endif
`.trim()
  const initializer = module.iosInitializer
  const declaration = initializer === undefined ? '' : `#include <mutex>\nextern "C" void ${initializer}(void);\n`
  const install = initializer === undefined ? '' : `\n  static std::once_flag once;\n  std::call_once(once, ${initializer});`
  const source = `
#include "${cxxTarget}.h"
#include <${module.name}/${module.name}Autolinking.hpp>
${declaration}
void ${register}(void) {
  margelo::nitro::${module.namespace}::registerHybridClasses();${install}
}
`.trim()
  const swift = `
@_exported import NitroUIRuntimeCore
import ${cxxTarget}

extension RuntimeModule {
  /// The HybridObjects of ${module.name}.
  public static var ${property}: RuntimeModule {
    return RuntimeModule { ${register}() }
  }
}
`.trim()
  const files = [
    { path: `${target}/Cxx/include/${cxxTarget}.h`, contents: header },
    { path: `${target}/Cxx/${cxxTarget}.cpp`, contents: source },
    { path: `${target}/Swift/${target}.swift`, contents: swift },
  ]
  return { target: target, cxxTarget: cxxTarget, property: property, register: register, targets: targets, files: files }
}
