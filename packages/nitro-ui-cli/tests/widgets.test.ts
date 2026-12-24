import { afterEach, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { bundle } from 'nitro-ui-bundler'
import { discoverModules, type NativeModule } from '../src/nativeModules'
import { bundleWidgets, findWidgetNativeDependencies, linkedModuleNames, writeLinkedWidgetModules } from '../src/widgets'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

// Inside the widgets example, so the widget's imports resolve like they do in an app.
async function createApp(imports: string[]) {
  const directory = resolve(import.meta.dir, '../../../apps/widgets-example/.nitro')
  await mkdir(directory, { recursive: true })
  const root = await mkdtemp(join(directory, 'widgets-test-'))
  roots.push(root)
  await Bun.write(join(root, 'app.json'), '{ "name": "WidgetsTest" }')
  await Bun.write(join(root, 'package.json'), '{ "name": "widgets-test" }')
  const widget = join(root, 'widgets/Test.widget.tsx')
  await Bun.write(widget, `
${imports.join('\n')}
import { defineWidget, Text } from 'nitro-ui-widgets'

export default defineWidget({
  kind: 'test',
  displayName: 'Test',
  description: 'Test',
  families: ['small'],
  placeholder: {},
  timeline() {
    return { entries: [{ date: new Date(), data: {} }] }
  },
  render() {
    return <Text>Test</Text>
  },
})
`.trimStart())
  return { root: root, files: [widget] }
}

async function nativeDependencies(app: { root: string; files: string[] }, modules: NativeModule[] = []) {
  return await findWidgetNativeDependencies({ root: app.root, frameworkDirectory: resolve(import.meta.dir, '..'), files: app.files, modules: modules, envFile: undefined })
}

test('widgets link networking only when they use fetch', async () => {
  const plain = await nativeDependencies(await createApp([]))
  expect(plain.frameworkModules.map((module) => module.packageName)).toEqual(['nitro-ui-swiftui'])
  const fetching = await nativeDependencies(await createApp(["export const load = () => fetch('https://example.com')", 'console.log(load)']))
  expect(fetching.frameworkModules.map((module) => module.packageName)).toEqual(['nitro-networking', 'nitro-ui-swiftui'])
})

test("widgets can't import a package that doesn't run in an app extension", async () => {
  const app = await createApp(["import { Linking } from 'nitro-links'", 'console.log(Linking)'])
  // The widgets example doesn't depend on nitro-links, so link it into the test app.
  await mkdir(join(app.root, 'node_modules'), { recursive: true })
  await symlink(resolve(import.meta.dir, '../../nitro-links'), join(app.root, 'node_modules/nitro-links'), 'dir')
  const links = { directory: resolve(import.meta.dir, '../../nitro-links'), name: 'NitroLinks', wrapper: 'app-nitrolinks', namespace: 'links', androidLibrary: 'NitroLinks' }
  await expect(nativeDependencies(app, [links])).rejects.toThrow("Widgets import nitro-links, which can't run in an app extension")
})

test("bundling fails when widgets use native code that prepare didn't link", async () => {
  const app = await createApp(["export const load = () => fetch('https://example.com')", 'console.log(load)'])
  const bundle = { root: app.root, xcode: false, release: false, output: join(app.root, 'widgets.js'), envFile: undefined }
  await expect(bundleWidgets(bundle)).rejects.toThrow('Run nitro-ui prepare before bundling widgets.')
  await writeLinkedWidgetModules(app.root, { modules: [], frameworkModules: [] })
  await expect(bundleWidgets(bundle)).rejects.toThrow("Widgets now use nitro-networking, nitro-ui-swiftui, which the widget extension doesn't link yet")
  await writeLinkedWidgetModules(app.root, await nativeDependencies(app))
  await bundleWidgets(bundle)
  expect(await Bun.file(bundle.output).exists()).toBe(true)
})

test('prepare links networking when only the production bundle loads the client', async () => {
  const app = await createApp(["if (!__DEV__) require('./client').load()"])
  const client = join(app.root, 'widgets/client.ts')
  await Bun.write(client, "export const load = () => fetch('https://example.com/events')")
  const dependencies = await nativeDependencies(app)
  const entry = join(app.root, '.nitro/widgets/index.ts')
  const result = await bundle(entry, undefined, {
    target: 'widget',
    platform: 'ios',
    mode: 'production',
    reactCompiler: false,
    jsxImportSource: 'nitro-ui-widgets',
    appPlugins: { root: app.root, entries: [] },
  })
  const [chunk] = result.output
  expect(chunk.code).toContain('networking.Networking')
  const packages = dependencies.frameworkModules.map((module) => module.packageName)
  expect(packages).toContain('nitro-networking')
})

test('a transitive import of nitro-links fails extension validation', async () => {
  const app = await createApp(["import 'client'"])
  const manifest = join(app.root, 'package.json')
  await Bun.write(manifest, '{"name":"widgets-test","dependencies":{"client":"1.0.0"}}')
  const client = join(app.root, 'node_modules/client')
  const dependencies = join(client, 'node_modules')
  await mkdir(dependencies, { recursive: true })
  const clientManifest = join(client, 'package.json')
  await Bun.write(clientManifest, '{"name":"client","version":"1.0.0","main":"index.js","dependencies":{"nitro-links":"*"}}')
  const index = join(client, 'index.js')
  await Bun.write(index, "import { Linking } from 'nitro-links'; console.log(Linking)")
  const links = resolve(import.meta.dir, '../../nitro-links')
  const installed = join(dependencies, 'nitro-links')
  await symlink(links, installed, 'dir')
  const modules = await discoverModules(app.root, [])
  const validation = nativeDependencies(app, modules)
  await expect(validation).rejects.toThrow("Widgets import nitro-links, which can't run in an app extension")
})

test.each(["globalThis['fetch']", 'host.fetch'])('widgets link networking for %s', async (expression) => {
  const app = await createApp(['const host = globalThis', `${expression}('https://example.com/events')`])
  const dependencies = await nativeDependencies(app)
  const packages = dependencies.frameworkModules.map((module) => module.packageName)
  expect(packages).toContain('nitro-networking')
})

test('a discarded export does not link networking', async () => {
  const app = await createApp(["import { title } from './client'", 'console.log(title)'])
  const client = join(app.root, 'widgets/client.ts')
  await Bun.write(client, `
    export const title = 'Agenda'
    export function unused() { return fetch('https://example.com/unused') }
  `)
  const dependencies = await nativeDependencies(app)
  const packages = dependencies.frameworkModules.map((module) => module.packageName)
  expect(packages).not.toContain('nitro-networking')
})

test('bundling checks the build type and env file that ship', async () => {
  const app = await createApp(["if (process.env.NITRO_PUBLIC_REMOTE === 'yes' && !__DEV__) console.log(() => fetch('https://example.com'))"])
  await Bun.write(join(app.root, '.env'), 'NITRO_PUBLIC_REMOTE=no')
  const envFile = join(app.root, 'staging.env')
  await Bun.write(envFile, 'NITRO_PUBLIC_REMOTE=yes')
  const bundle = { root: app.root, xcode: false, release: true, output: join(app.root, 'widgets.hbc'), envFile: envFile }
  // Prepared without the env file, so the extension doesn't link networking.
  await writeLinkedWidgetModules(app.root, await nativeDependencies(app))
  await expect(bundleWidgets(bundle)).rejects.toThrow(`Widgets now use nitro-networking, which the widget extension doesn't link yet. Run nitro-ui prepare --env-file ${envFile}`)
  // The Debug build doesn't use it.
  await bundleWidgets({ ...bundle, release: false, output: join(app.root, 'widgets.js') })
  const prepared = await findWidgetNativeDependencies({ root: app.root, frameworkDirectory: resolve(import.meta.dir, '..'), files: app.files, modules: [], envFile: envFile })
  // Compiling the Release bundle needs hermesc, which CI installs without, so check what prepare links instead.
  expect(linkedModuleNames(prepared)).toContain('nitro-networking')
}, 60000)
