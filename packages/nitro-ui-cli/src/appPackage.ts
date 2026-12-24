import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { directoryExists, writeChanged } from './files'
import type { NativeModule } from './nativeModules'
import { runtimeModule } from './runtimeModule'
import { widgetsSwiftSource, type WidgetDeclaration, type WidgetNativeDependencies } from './widgets'

/** The app's widgets and the native code their extension links. */
export interface AppWidgets {
  declarations: WidgetDeclaration[]
  dependencies: WidgetNativeDependencies
}

function createRuntimeModules(modules: NativeModule[]) {
  const names = new Map<string, string>()
  return modules.map((module) => {
    const generated = runtimeModule(module)
    const other = names.get(generated.property)
    if (other !== undefined) throw new Error(`Native modules ${other} and ${module.name} would both be .${generated.property} on iOS. Rename apple.moduleName in one of their nitro.json files.`)
    names.set(generated.property, module.name)
    return generated
  })
}

/** The modules the widget extension passes to its `JSRuntime`: only the ones its JavaScript imports. */
function createWidgetModules(modules: NativeModule[], dependencies: WidgetNativeDependencies) {
  const widgetsModule = modules.find((module) => module.name === 'NitroWidgets')
  if (widgetsModule === undefined) throw new Error('The app has *.widget.tsx files but does not depend on nitro-ui-widgets. Run bun add nitro-ui-widgets.')
  const imports = dependencies.modules.includes(widgetsModule) ? dependencies.modules : [...dependencies.modules, widgetsModule]
  const linked = imports.map((module) => {
    const { target, property } = runtimeModule(module)
    return { target: target, property: property, dependency: `"${target}"` }
  })
  const wrappers: string[] = []
  const generated: ReturnType<typeof runtimeModule>[] = []
  for (const module of dependencies.frameworkModules) {
    if (module.name === 'NitroUINetworking') {
      linked.push({ target: 'NitroUIRuntimeNetworking', property: 'networking', dependency: '.product(name: "NitroUIRuntimeNetworking", package: "nitro-ui-runtime")' })
    } else {
      const target = runtimeModule({ name: module.name, wrapper: module.packageName, namespace: module.namespace })
      generated.push(target)
      wrappers.push(module.packageName)
      linked.push({ target: target.target, property: target.property, dependency: `"${target.target}"` })
    }
  }
  return { linked: linked, generated: generated, wrappers: wrappers, package: widgetsModule.wrapper }
}

export async function writeAppPackage(root: string, modules: NativeModule[], widgets?: AppWidgets): Promise<void> {
  const packages = [
    { wrapper: 'layout-provider', product: 'NitroLayoutProvider' },
    { wrapper: 'nitro-ui-runtime', product: 'NitroUIRuntime' },
    { wrapper: 'nitro-ui-renderer', product: 'NitroUIRenderer' },
    { wrapper: 'nitro-networking', product: 'NitroUINetworking' },
    { wrapper: 'nitro-ui-dev', product: 'NitroUIDev' },
  ]
  const widgetModules = widgets === undefined ? undefined : createWidgetModules(modules, widgets.dependencies)
  const wrappers = [...packages, ...modules].map((item) => item.wrapper)
  if (widgetModules !== undefined) wrappers.push(...widgetModules.wrappers)
  const dependencies = wrappers.map((wrapper) => `    .package(path: "../native/${wrapper}")`)
  const runtimeModules = createRuntimeModules(modules)
  const products = [
    ...packages.map((item) => `        .product(name: "${item.product}", package: "${item.wrapper}")`),
    ...runtimeModules.map((module) => `        "${module.target}",\n        "${module.cxxTarget}"`),
  ]
  // A target without the UI links only the runtime modules it needs, and not NitroUIApp with everything.
  const appProducts = ['NitroUIApp', ...runtimeModules.map((module) => module.target)]
  const generatedModules = [...runtimeModules]
  const targets: string[] = []
  if (widgetModules !== undefined) {
    appProducts.push('NitroUIAppWidgets')
    generatedModules.push(...widgetModules.generated)
    const widgetDependencies = widgetModules.linked.map((module) => `        ${module.dependency}`)
    widgetDependencies.push(`        .product(name: "NitroWidgetsExtension", package: "${widgetModules.package}")`)
    targets.push(`
    .target(
      name: "NitroUIAppWidgets",
      dependencies: [
${widgetDependencies.join(',\n')}
      ],
      path: "Widgets",
      swiftSettings: [
        .enableUpcomingFeature("InternalImportsByDefault"),
        .interoperabilityMode(.Cxx)
      ]
    )`.slice(1))
  }
  targets.push(...generatedModules.map((module) => module.targets))
  const libraries = appProducts.map((name) => `    .library(name: "${name}", targets: ["${name}"])`)
  const manifest = `
// swift-tools-version: 6.4
import PackageDescription

let package = Package(
  name: "NitroUIApp",
  platforms: [.iOS(.v16)],
  products: [
${libraries.join(',\n')}
  ],
  dependencies: [
${dependencies.join(',\n')}
  ],
  targets: [
    .target(
      name: "NitroUIApp",
      dependencies: [
${products.join(',\n')}
      ],
      path: "Sources",
      swiftSettings: [.interoperabilityMode(.Cxx)]
    )${targets.map((target) => `,\n${target}`).join('')}
  ],
  cxxLanguageStandard: .cxx20
)
`.trim()
  const imports = runtimeModules.map((module) => `import ${module.target}\nimport ${module.cxxTarget}\n`)
  const properties = runtimeModules.map((module) => `.${module.property}`)
  const registrations = runtimeModules.map((module) => `  ${module.register}()\n`)
  const source = `
import NitroUIRuntime
${imports.join('')}
extension Array where Element == RuntimeModule {
  /// The app's installed native libraries and local modules.
  public static var installed: [RuntimeModule] {
    return [${properties.join(', ')}]
  }
}

@available(*, deprecated, message: "Override runtimeModules in the AppDelegate with .app + .installed instead.")
public func nitroUIRegisterAppModules() {
${registrations.join('')}}
`.trim()
  const directory = join(root, '.nitro/app')
  const manifestPath = join(directory, 'Package.swift')
  const sourcesDirectory = join(directory, 'Sources')
  const sourcePath = join(sourcesDirectory, 'NitroUIApp.swift')
  await writeChanged(manifestPath, `${manifest}\n`)
  await writeChanged(sourcePath, `${source}\n`)
  await removeUnexpected(sourcesDirectory, new Set(['NitroUIApp.swift']))
  const modulesDirectory = join(directory, 'Modules')
  for (const module of generatedModules) {
    for (const file of module.files) {
      const path = join(modulesDirectory, file.path)
      await writeChanged(path, `${file.contents}\n`)
    }
  }
  await removeUnexpected(modulesDirectory, new Set(generatedModules.map((module) => module.target)))
  const widgetsDirectory = join(directory, 'Widgets')
  if (widgets === undefined || widgetModules === undefined) {
    await rm(widgetsDirectory, { recursive: true, force: true })
    return
  }
  await writeChanged(join(widgetsDirectory, 'NitroUIAppWidgets.swift'), widgetsSwiftSource(widgets.declarations, widgetModules.linked))
  await removeUnexpected(widgetsDirectory, new Set(['NitroUIAppWidgets.swift']))
}

// Files from an earlier SDK or a removed library would still be compiled.
async function removeUnexpected(directory: string, expected: Set<string>): Promise<void> {
  if (await directoryExists(directory) === false) return
  for (const entry of await readdir(directory)) {
    if (expected.has(entry)) continue
    const path = join(directory, entry)
    await rm(path, { recursive: true, force: true })
  }
}
