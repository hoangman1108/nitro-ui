import { afterEach, expect, test } from 'bun:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeAppPackage } from '../src/appPackage'
import { runtimeModuleProperty } from '../src/runtimeModule'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

async function createRoot() {
  const root = await mkdtemp(join(tmpdir(), 'nitro-ui-app-package-'))
  roots.push(root)
  return root
}

const storage = { directory: '/storage', name: 'NitroStorage', wrapper: 'app-nitrostorage', namespace: 'storage', androidLibrary: 'NitroStorage' }

test.each([
  ['NitroStorage', 'nitroStorage'],
  ['Greeter', 'greeter'],
  ['MMKV', 'mmkv'],
  ['MMKVStorage', 'mmkvStorage'],
  ['Networking', 'networkingModule'],
  ['Default', 'defaultModule'],
])('%s is available as .%s', (name, property) => {
  expect(runtimeModuleProperty(name)).toBe(property)
})

test('each native module gets a product that links only itself and the core runtime', async () => {
  const root = await createRoot()
  await writeAppPackage(root, [storage])
  const manifest = await readFile(join(root, '.nitro/app/Package.swift'), 'utf8')
  expect(manifest).toContain('.library(name: "NitroStorageRuntimeModule", targets: ["NitroStorageRuntimeModule"])')
  const target = manifest.slice(manifest.indexOf('name: "NitroStorageRuntimeModuleCxx"'))
  const products = Array.from(target.matchAll(/\.product\(name: "(\w+)"/g), (match) => match[1])
  expect(products).toEqual(['NitroStorage', 'NitroUIRuntimeCore'])
  const modules = join(root, '.nitro/app/Modules/NitroStorageRuntimeModule')
  expect(await readFile(join(modules, 'Swift/NitroStorageRuntimeModule.swift'), 'utf8')).toContain('static var nitroStorage: RuntimeModule')
  expect(await readFile(join(modules, 'Cxx/NitroStorageRuntimeModuleCxx.cpp'), 'utf8')).toContain('margelo::nitro::storage::registerHybridClasses();')
})

test('the app gets a list of its native modules', async () => {
  const root = await createRoot()
  const greeter = { directory: '/greeter', name: 'Greeter', wrapper: 'app-greeter', namespace: 'app::greeter', androidLibrary: 'Greeter' }
  // SDK 0.6 and earlier generated C++ here, and Swift packages can't mix languages in a target.
  const oldSource = join(root, '.nitro/app/Sources/NitroUIApp.cpp')
  await Bun.write(oldSource, '')
  await writeAppPackage(root, [greeter, storage])
  expect(await readFile(join(root, '.nitro/app/Sources/NitroUIApp.swift'), 'utf8')).toContain('return [.greeter, .nitroStorage]')
  expect(await Bun.file(oldSource).exists()).toBe(false)
})

test("a native module can't take the property of one of NitroUI's own modules", async () => {
  const sources = join(import.meta.dir, '../../nitro-ui-runtime/Sources')
  const properties: string[] = []
  for await (const path of new Bun.Glob('*/RuntimeModule+*.swift').scan(sources)) {
    const source = await readFile(join(sources, path), 'utf8')
    for (const [, property = ''] of source.matchAll(/static var (\w+): RuntimeModule \{/g)) properties.push(property)
  }
  expect(properties.sort()).toEqual(['networking', 'ui'])
  for (const property of properties) expect(runtimeModuleProperty(property)).toBe(`${property}Module`)
})

test('two native modules with the same property are rejected', async () => {
  const root = await createRoot()
  const networking = { directory: '/a', name: 'Networking', wrapper: 'app-networking', namespace: 'a', androidLibrary: 'A' }
  const networkingModule = { directory: '/b', name: 'NetworkingModule', wrapper: 'app-networkingmodule', namespace: 'b', androidLibrary: 'B' }
  await expect(writeAppPackage(root, [networking, networkingModule])).rejects.toThrow('Networking and NetworkingModule would both be .networkingModule')
})

test('removing a native module removes its generated sources', async () => {
  const root = await createRoot()
  await writeAppPackage(root, [storage])
  await writeAppPackage(root, [])
  const source = join(root, '.nitro/app/Modules/NitroStorageRuntimeModule/Swift/NitroStorageRuntimeModule.swift')
  expect(await Bun.file(source).exists()).toBe(false)
  expect(await readFile(join(root, '.nitro/app/Package.swift'), 'utf8')).not.toContain('RuntimeModule')
})

test('the widget extension links only the modules its widgets import', async () => {
  const root = await createRoot()
  const widgets = { directory: '/widgets', name: 'NitroWidgets', wrapper: 'nitro-ui-widgets', namespace: 'widgets', androidLibrary: 'NitroWidgets' }
  const declaration = { kind: 'agenda', displayName: 'Agenda', description: 'Your day', families: ['small' as const] }
  const networking = { packageName: 'nitro-networking', name: 'NitroUINetworking', namespace: 'networking' } as const
  const swiftUI = { packageName: 'nitro-ui-swiftui', name: 'NitroUISwiftUI', namespace: 'swiftui' } as const
  await writeAppPackage(root, [storage, widgets], { declarations: [declaration], dependencies: { modules: [], frameworkModules: [networking, swiftUI] } })
  const app = join(root, '.nitro/app')
  const source = await readFile(join(app, 'Widgets/NitroUIAppWidgets.swift'), 'utf8')
  expect(source).toContain('return [.nitroWidgets, .networking, .nitroUISwiftUI]')
  expect(source).not.toContain('NitroStorage')
  expect(await readFile(join(app, 'Sources/NitroUIApp.swift'), 'utf8')).toContain('return [.nitroStorage, .nitroWidgets]')

  await writeAppPackage(root, [storage], undefined)
  expect(await Bun.file(join(app, 'Widgets/NitroUIAppWidgets.swift')).exists()).toBe(false)
  expect(await readFile(join(app, 'Package.swift'), 'utf8')).not.toContain('NitroUIAppWidgets')
})
