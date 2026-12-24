import { realpath } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { bundle, type BundleMode } from 'nitro-ui-bundler'
import { bundleReleaseWithOptions } from 'nitro-ui-bundler/release'
import { parseAst } from 'rolldown/parseAst'
import { z } from 'zod'
import { readAppConfig } from './appConfig'
import { isMissingFile, writeChanged } from './files'
import { discoverModules, type NativeModule } from './nativeModules'
import { packageDirectory } from './packageDirectory'
import { updateXcodeSettings, xcodeEnvFile } from './xcodeSettings'

// Widgets compile their JSX against nitro-ui-widgets, have no React to compile, and run the app's own bundler plugins.
async function widgetBundleOptions(root: string, envFile: string | undefined) {
  const config = await readAppConfig(root)
  return {
    target: 'widget',
    platform: 'ios',
    reactCompiler: false,
    jsxImportSource: 'nitro-ui-widgets',
    appPlugins: { root: root, entries: config.bundler.plugins },
    envFile: envFile,
  } as const
}

const familySchema = z.enum(['small', 'medium', 'large', 'extraLarge', 'accessoryCircular', 'accessoryRectangular', 'accessoryInline'])
const declarationSchema = z.object({
  kind: z.string().regex(/^[A-Za-z0-9._-]+$/).regex(/[A-Za-z0-9]/, 'Widget kind must contain a letter or digit.'),
  displayName: z.string(),
  description: z.string(),
  families: z.array(familySchema).min(1),
  background: z.string().optional(),
})

export type WidgetDeclaration = z.infer<typeof declarationSchema>
export type WidgetFamilyName = z.infer<typeof familySchema>

/** The app's `*.widget.tsx` files, sorted so generated code is stable. */
export async function findWidgetFiles(root: string, directory: string): Promise<string[]> {
  const glob = new Bun.Glob('**/*.widget.tsx')
  const files: string[] = []
  const widgetsDirectory = resolve(root, directory)
  try {
    for await (const path of glob.scan({ cwd: widgetsDirectory, absolute: true })) files.push(path)
  } catch (error) {
    if (isMissingFile(error)) return []
    throw error
  }
  return files.sort()
}

// Widget metadata is read from the syntax tree, so prepare never runs widget code, which may
// import Nitro modules that only load inside a runtime.
const literalSchema = z.object({ type: z.literal('Literal'), value: z.unknown() })
const arraySchema = z.object({ type: z.literal('ArrayExpression'), elements: z.array(z.unknown()) })
const wrapperSchema = z.object({ type: z.enum(['TSAsExpression', 'TSSatisfiesExpression', 'ParenthesizedExpression']), expression: z.unknown() })
const keySchema = z.union([
  z.object({ type: z.literal('Identifier'), name: z.string() }),
  z.object({ type: z.literal('Literal'), value: z.string() }),
])
const propertySchema = z.object({ type: z.literal('Property'), computed: z.literal(false), key: keySchema, value: z.unknown() })
const exportDefaultSchema = z.object({
  type: z.literal('ExportDefaultDeclaration'),
  declaration: z.unknown(),
})
const defineWidgetCallSchema = z.object({
  type: z.literal('CallExpression'),
  callee: z.object({ type: z.literal('Identifier'), name: z.literal('defineWidget') }),
  arguments: z.tuple([z.unknown()]),
})
const objectExpressionSchema = z.object({
  type: z.literal('ObjectExpression'),
  properties: z.array(z.unknown()),
})
const spreadElementSchema = z.object({ type: z.literal('SpreadElement') })
const computedPropertySchema = z.object({ type: z.literal('Property'), computed: z.literal(true) })
const programSchema = z.object({ body: z.array(z.unknown()) })
const metadataKeys = new Set(['kind', 'displayName', 'description', 'families', 'background'])

function unwrap(node: unknown): unknown {
  const wrapper = wrapperSchema.safeParse(node)
  if (wrapper.success) return unwrap(wrapper.data.expression)
  return node
}

function literalValue(node: unknown): unknown {
  const value = unwrap(node)
  const literal = literalSchema.safeParse(value)
  if (literal.success) return literal.data.value
  const array = arraySchema.safeParse(value)
  if (array.success) {
    const items: unknown[] = []
    for (const element of array.data.elements) {
      const item = literalValue(element)
      if (item === undefined) return undefined
      items.push(item)
    }
    return items
  }
  return undefined
}

async function readDeclaration(file: string): Promise<WidgetDeclaration> {
  const source = await Bun.file(file).text()
  const program = programSchema.parse(parseAst(source, { lang: 'tsx' }, file))
  let options: z.infer<typeof objectExpressionSchema> | undefined
  for (const statement of program.body) {
    const exported = exportDefaultSchema.safeParse(statement)
    if (exported.success === false) continue
    const call = defineWidgetCallSchema.safeParse(unwrap(exported.data.declaration))
    if (call.success === false) continue
    const parsedOptions = objectExpressionSchema.safeParse(unwrap(call.data.arguments[0]))
    if (parsedOptions.success) {
      options = parsedOptions.data
      break
    }
  }
  if (options === undefined) {
    throw new Error(`${file} must use \`export default defineWidget({ ... })\`.`)
  }
  const metadata: Record<string, unknown> = {}
  for (const node of options.properties) {
    if (spreadElementSchema.safeParse(node).success) {
      throw new Error(`${file}: write widget metadata properties directly instead of using object spread, so nitro-ui prepare can read them without running the widget.`)
    }
    if (computedPropertySchema.safeParse(node).success) {
      throw new Error(`${file}: write widget metadata property names as static keys, so nitro-ui prepare can read them without running the widget.`)
    }
    const property = propertySchema.safeParse(node)
    if (property.success === false) continue
    let key: string
    if (property.data.key.type === 'Identifier') {
      key = property.data.key.name
    } else {
      key = property.data.key.value
    }
    if (metadataKeys.has(key) === false) continue
    const value = literalValue(property.data.value)
    if (value === undefined) throw new Error(`${file}: write \`${key}\` as a literal, so nitro-ui prepare can read it without running the widget.`)
    metadata[key] = value
  }
  const parsed = declarationSchema.safeParse(metadata)
  if (parsed.success === false) throw new Error(`${file}: ${parsed.error.message}`)
  return parsed.data
}

/** Reads each widget's `defineWidget` metadata, which WidgetKit needs at build time. */
export async function readWidgetDeclarations(files: string[]): Promise<WidgetDeclaration[]> {
  const declarations: WidgetDeclaration[] = []
  const kinds = new Set<string>()
  const typeNames = new Set<string>()
  for (const file of files) {
    const declaration = await readDeclaration(file)
    if (kinds.has(declaration.kind)) throw new Error(`Two widgets use the kind "${declaration.kind}". Each kind must be unique.`)
    kinds.add(declaration.kind)
    const typeName = swiftTypeName(declaration.kind)
    if (typeNames.has(typeName)) {
      throw new Error(`Widget kind "${declaration.kind}" conflicts with another widget's generated Swift type "${typeName}".`)
    }
    typeNames.add(typeName)
    declarations.push(declaration)
  }
  return declarations
}

/** Writes the widget bundle's entry, which registers every widget with the native host. */
async function writeWidgetsEntry(root: string, files: string[]): Promise<string> {
  const config = await readAppConfig(root)
  // Widget modules can create <Link> at module scope. Configure paths before those imports run.
  const scheme = JSON.stringify(config.scheme)
  const setup = `// Generated by nitro-ui. Do not edit.
import { configureURLScheme } from 'nitro-ui-widgets/register'

configureURLScheme(${scheme})
`
  const setupPath = join(root, '.nitro/widgets/setup.ts')
  await writeChanged(setupPath, setup)
  const imports = files.map((file, index) => `import widget${index} from ${JSON.stringify(file)}`)
  const list = files.map((_, index) => `widget${index}`).join(', ')
  const source = `// Generated by nitro-ui. Do not edit.
import './setup'
import { registerWidgets } from 'nitro-ui-widgets/register'
${imports.join('\n')}

registerWidgets([${list}])
`
  const entry = join(root, '.nitro/widgets/index.ts')
  await writeChanged(entry, source)
  return entry
}

/**
 * Packages whose native code can't run in an app extension, for example because it uses
 * `UIApplication.shared`, set `"nitroUIAppExtension": false` in package.json.
 */
const appExtensionSchema = z.object({
  name: z.string().min(1).optional(),
  nitroUIAppExtension: z.boolean().optional(),
})

async function appExtensionManifest(directory: string) {
  let manifest: unknown
  try {
    manifest = await Bun.file(join(directory, 'package.json')).json()
  } catch (error) {
    // A package without a manifest doesn't opt out of the app extension.
    if (isMissingFile(error)) return {}
    throw error
  }
  return appExtensionSchema.parse(manifest)
}

/** Framework packages the widget extension links only when the widget bundle reaches them. */
export const optionalWidgetFrameworkModules = [
  { packageName: 'nitro-networking', name: 'NitroUINetworking', namespace: 'networking' },
  { packageName: 'nitro-ui-swiftui', name: 'NitroUISwiftUI', namespace: 'swiftui' },
] as const

export type OptionalWidgetFrameworkModule = (typeof optionalWidgetFrameworkModules)[number]

/** The native code the widget extension links: the app modules and framework packages the widget bundle imports. */
export interface WidgetNativeDependencies {
  modules: NativeModule[]
  frameworkModules: OptionalWidgetFrameworkModule[]
}

async function canonicalPath(path: string): Promise<string | undefined> {
  try {
    return await realpath(path)
  } catch (error) {
    if (isMissingFile(error)) return undefined
    throw error
  }
}

/** The directory of the nearest package.json above each file. */
async function packageDirectories(files: Iterable<string>): Promise<Set<string>> {
  const found = new Map<string, string | undefined>()
  const directories = new Set<string>()
  for (const file of files) {
    const visited: string[] = []
    let directory = dirname(file)
    let result: string | undefined
    for (;;) {
      if (found.has(directory)) {
        result = found.get(directory)
        break
      }
      visited.push(directory)
      if (await Bun.file(join(directory, 'package.json')).exists()) {
        result = directory
        break
      }
      const parent = dirname(directory)
      if (parent === directory) break
      directory = parent
    }
    for (const entry of visited) found.set(entry, result)
    if (result !== undefined) directories.add(result)
  }
  return directories
}

/**
 * Bundles the widgets without writing the result, and reads which Nitro module packages the
 * module graph reaches. Modules the widgets never import stay out of the extension, so the
 * linker can drop their code instead of keeping it alive through registration.
 */
export async function findWidgetNativeDependencies(options: {
  root: string
  frameworkDirectory: string
  files: string[]
  modules: NativeModule[]
  /** The builds to read. Defaults to both, because the extension links the same packages for Debug and Release. */
  modes?: BundleMode[]
  envFile: string | undefined
}): Promise<WidgetNativeDependencies> {
  const entry = await writeWidgetsEntry(options.root, options.files)
  // Debug builds ship the development bundle and Release builds the production one, and `__DEV__` can make them
  // import different code. So can the public environment.
  const bundleOptions = await widgetBundleOptions(options.root, options.envFile)
  const paths = new Set<string>()
  for (const mode of options.modes ?? ['development', 'production'] as const) {
    const output = await bundle(entry, undefined, { ...bundleOptions, mode: mode })
    for (const item of output.output) {
      if (item.type !== 'chunk') continue
      for (const id of item.moduleIds) {
        if (id.startsWith('\0')) continue
        const path = await canonicalPath(id)
        if (path !== undefined) paths.add(path)
      }
    }
  }
  function reaches(directory: string): boolean {
    let prefix: string
    if (directory.endsWith(sep)) {
      prefix = directory
    } else {
      prefix = `${directory}${sep}`
    }
    for (const path of paths) {
      if (path.startsWith(prefix)) return true
    }
    return false
  }
  const frameworkModules: OptionalWidgetFrameworkModule[] = []
  for (const module of optionalWidgetFrameworkModules) {
    const directory = await canonicalPath(packageDirectory(module.packageName, options.frameworkDirectory))
    if (directory !== undefined && reaches(directory)) frameworkModules.push(module)
  }
  const reachedModules: NativeModule[] = []
  for (const module of options.modules) {
    const directory = await canonicalPath(module.directory)
    if (directory !== undefined && reaches(directory)) reachedModules.push(module)
  }
  // Every package the bundle reaches, also one that only another package depends on.
  const unavailable = new Set<string>()
  for (const directory of await packageDirectories(paths)) {
    const manifest = await appExtensionManifest(directory)
    if (manifest.nitroUIAppExtension === false) unavailable.add(manifest.name ?? basename(directory))
  }
  if (unavailable.size > 0) {
    throw new Error(`Widgets import ${[...unavailable].sort().join(', ')}, which can't run in an app extension. Move that code out of the widget files and the modules they import.`)
  }
  return {
    modules: reachedModules,
    frameworkModules: frameworkModules,
  }
}

const linkedModulesPath = '.nitro/widgets/linked-modules.json'
const linkedModulesSchema = z.array(z.string())

/** The native packages the extension links, by package name, so a later bundle can check them. */
export function linkedModuleNames(dependencies: WidgetNativeDependencies): string[] {
  const names = [...dependencies.frameworkModules.map((module) => module.packageName), ...dependencies.modules.map((module) => module.wrapper)]
  return names.sort()
}

export async function writeLinkedWidgetModules(root: string, dependencies: WidgetNativeDependencies): Promise<void> {
  await writeChanged(join(root, linkedModulesPath), `${JSON.stringify(linkedModuleNames(dependencies), undefined, 2)}\n`)
}

// prepare decides what the extension links, but widget imports can change before the next build. This reads the build that ships.
async function checkLinkedWidgetModules(root: string, files: string[], mode: BundleMode, envFile: string | undefined): Promise<void> {
  let linked: string[]
  try {
    const contents: unknown = await Bun.file(join(root, linkedModulesPath)).json()
    linked = linkedModulesSchema.parse(contents)
  } catch (error) {
    if (isMissingFile(error)) throw new Error('Run nitro-ui prepare before bundling widgets.')
    throw error
  }
  const frameworkDirectory = resolve(import.meta.dir, '..')
  const modules: NativeModule[] = []
  for (const module of await discoverModules(root, (await readAppConfig(root)).modules)) {
    const header = join(module.directory, 'nitrogen/generated/apple/c++/include', module.name, `${module.name}Autolinking.hpp`)
    if (await Bun.file(header).exists()) modules.push(module)
  }
  const dependencies = await findWidgetNativeDependencies({ root: root, frameworkDirectory: frameworkDirectory, files: files, modules: modules, modes: [mode], envFile: envFile })
  const missing = linkedModuleNames(dependencies).filter((name) => linked.includes(name) === false)
  if (missing.length > 0) {
    const labels: string[] = []
    for (const name of missing) {
      const module = dependencies.modules.find((entry) => entry.wrapper === name)
      if (module === undefined) {
        labels.push(name)
      } else {
        const manifest = await appExtensionManifest(module.directory)
        labels.push(manifest.name ?? name)
      }
    }
    const command = envFile === undefined ? 'nitro-ui prepare' : `nitro-ui prepare --env-file ${envFile}`
    throw new Error(`Widgets now use ${labels.join(', ')}, which the widget extension doesn't link yet. Run ${command}, then build again.`)
  }
}

/** Bundles the widgets for the extension: plain JavaScript in Debug, Hermes bytecode in Release. */
export async function bundleWidgets(options: { root: string; xcode: boolean; release: boolean; output: string | undefined; envFile: string | undefined }): Promise<void> {
  const { root } = options
  const config = await readAppConfig(root)
  const files = await findWidgetFiles(root, config.widgets)
  if (files.length === 0) throw new Error(`No *.widget.tsx files in ${join(root, config.widgets)}.`)
  let release: boolean
  let destination: string
  let envFile = options.envFile
  if (options.xcode) {
    const directory = process.env.TARGET_BUILD_DIR
    const resources = process.env.UNLOCALIZED_RESOURCES_FOLDER_PATH
    if (directory === undefined || resources === undefined) throw new Error('The --xcode option requires an Xcode build environment.')
    envFile ??= xcodeEnvFile(process.env)
    await updateXcodeSettings(root, envFile, process.env)
    release = process.env.CONFIGURATION !== 'Debug'
    destination = join(directory, resources, release ? 'widgets.hbc' : 'widgets.js')
  } else {
    if (options.output === undefined) throw new Error('Specify --output or --xcode.')
    release = options.release
    destination = resolve(root, options.output)
  }
  await checkLinkedWidgetModules(root, files, release ? 'production' : 'development', envFile)
  const entry = await writeWidgetsEntry(root, files)
  if (release) {
    await bundleReleaseWithOptions(entry, destination, await widgetBundleOptions(root, envFile))
  } else {
    await bundle(entry, destination, await widgetBundleOptions(root, envFile))
  }
}

const swiftFamilies: Record<WidgetFamilyName, string> = {
  small: '.systemSmall',
  medium: '.systemMedium',
  large: '.systemLarge',
  extraLarge: '.systemExtraLarge',
  accessoryCircular: '.accessoryCircular',
  accessoryRectangular: '.accessoryRectangular',
  accessoryInline: '.accessoryInline',
}

function swiftStringLiteral(value: string): string {
  let result = '"'
  for (const char of value) {
    const code = char.codePointAt(0)
    if (char === '\\') result += '\\\\'
    else if (char === '"') result += '\\"'
    else if (char === '\n') result += '\\n'
    else if (char === '\r') result += '\\r'
    else if (char === '\t') result += '\\t'
    else if (char === '\0') result += '\\0'
    else if (code !== undefined && code < 0x20) result += `\\u{${code.toString(16)}}`
    else result += char
  }
  return `${result}"`
}

function swiftTypeName(kind: string): string {
  const words = kind.split(/[^A-Za-z0-9]+/).filter((word) => word.length > 0)
  const name = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('')
  if (/^[A-Za-z]/.test(name)) return `${name}Widget`
  return `Widget${name}`
}

/** Swift that declares each widget to WidgetKit, for the generated NitroUIAppWidgets target. */
export function widgetsSwiftSource(declarations: WidgetDeclaration[], modules: { target: string; property: string }[]): string {
  const structs = declarations.map((declaration) => {
    const families = declaration.families.map((family) => swiftFamilies[family]).join(', ')
    let background: string
    if (declaration.background === undefined) {
      background = ''
    } else {
      background = `,\n      background: ${swiftStringLiteral(declaration.background)}`
    }
    return `public struct ${swiftTypeName(declaration.kind)}: Widget {
  public init() {}

  public var body: some WidgetConfiguration {
    NitroWidgetConfiguration.make(
      kind: ${swiftStringLiteral(declaration.kind)},
      displayName: ${swiftStringLiteral(declaration.displayName)},
      description: ${swiftStringLiteral(declaration.description)},
      families: [${families}]${background},
      modules: NitroUIAppWidgets.modules
    )
  }
}`
  })
  const list = declarations.map((declaration) => `    ${swiftTypeName(declaration.kind)}()`)
  const imports = modules.map((module) => `internal import ${module.target}`)
  const properties = modules.map((module) => `.${module.property}`)
  return `// Generated by nitro-ui prepare. Do not edit.
public import SwiftUI
internal import WidgetKit
internal import NitroWidgetsExtension
${imports.join('\n')}

/// The app's widgets. Return them from the widget extension's \`WidgetBundle\`.
public enum NitroUIAppWidgets {
  @MainActor @WidgetBundleBuilder
  public static var widgets: some Widget {
${list.join('\n')}
  }

  /// The native modules the widgets import.
  static var modules: [RuntimeModule] {
    return [${properties.join(', ')}]
  }
}

${structs.join('\n\n')}
`
}
