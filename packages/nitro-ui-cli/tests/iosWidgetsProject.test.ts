import { afterEach, expect, spyOn, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { appConfigSchema } from '../src/appConfig'
import { initializeIOS } from '../src/initializeIOS'
import { addWidgetExtension, prepareAppGroup, prepareURLScheme } from '../src/iosWidgetsProject'

const appGroup = 'group.com.example.app'
const projectPath = 'ios/NitroUI.xcodeproj/project.pbxproj'
const generatedPath = '.nitro/ios/NitroUI.entitlements'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

async function createApp(directory = '') {
  const temporary = await mkdtemp(join(tmpdir(), 'nitro-ui-ios-widgets-'))
  roots.push(temporary)
  const root = join(temporary, directory)
  await mkdir(root, { recursive: true })
  await writeFile(join(root, 'app.json'), '{ "name": "App" }')
  await initializeIOS({ root: root, bundleIdentifier: 'com.example.app', displayName: 'App' })
  return { root: root, temporary: temporary }
}

async function edit(path: string, change: (contents: string) => string) {
  const contents = await readFile(path, 'utf8')
  const changed = change(contents)
  if (changed === contents) throw new Error(`The edit did not change ${path}.`)
  await writeFile(path, changed)
}

/** Runs `prepareAppGroup` and returns its warnings. */
async function prepare(root: string, group = appGroup) {
  const warn = spyOn(console, 'warn').mockImplementation(() => {})
  try {
    await prepareAppGroup(root, appConfigSchema.parse({ name: 'App', ios: { appGroup: group } }))
    return warn.mock.calls.map(([message]) => String(message))
  } finally {
    warn.mockRestore()
  }
}

/** Gives the app target its own entitlements, as Xcode does. */
async function useOwnEntitlements(root: string, groups: string, setting = 'CODE_SIGN_ENTITLEMENTS = NitroUI/App.entitlements;') {
  const contents = `<plist version="1.0">
<dict>
	<key>aps-environment</key>
	<string>development</string>
	<key>com.apple.security.application-groups</key>
	<array>${groups}</array>
</dict>
</plist>
`
  await writeFile(join(root, 'ios/NitroUI/App.entitlements'), contents)
  await edit(join(root, projectPath), (project) => project.replaceAll('CODE_SIGN_STYLE = Automatic;', `${setting}\n\t\t\t\tCODE_SIGN_STYLE = Automatic;`))
  return contents
}

test('add-widgets turns the starter project into the widgets example', async () => {
  const { root } = await createApp()
  await addWidgetExtension(root)
  const example = resolve(import.meta.dir, '../../../apps/widgets-example/ios')
  const expected = await readFile(join(example, 'NitroUI.xcodeproj/project.pbxproj'), 'utf8')
  const project = await readFile(join(root, projectPath), 'utf8')
  expect(project).toBe(expected.replaceAll('com.margelo.nitroui.widgetsexample', 'com.example.app'))
  expect(await readFile(join(root, 'ios/NitroUIWidgets/Widgets.swift'), 'utf8')).toBe(await readFile(join(example, 'NitroUIWidgets/Widgets.swift'), 'utf8'))
  await addWidgetExtension(root)
  expect(await readFile(join(root, projectPath), 'utf8')).toBe(project)
})

test('add-widgets works in a subdirectory of a Git repository', async () => {
  const { root, temporary } = await createApp('apps/mobile')
  expect(Bun.spawnSync(['git', 'init', '-q'], { cwd: temporary }).exitCode).toBe(0)
  await addWidgetExtension(root)
  expect(await readFile(join(root, projectPath), 'utf8')).toContain('PRODUCT_BUNDLE_IDENTIFIER = com.example.app.widgets;')
})

test('add-widgets leaves a project it cannot patch unchanged', async () => {
  const { root } = await createApp()
  await edit(join(root, projectPath), (project) => project.replaceAll('/* Begin PBXFileReference section */', '/* Changed */'))
  const before = await readFile(join(root, projectPath), 'utf8')
  await expect(addWidgetExtension(root)).rejects.toThrow('differs from the starter template')
  expect(await readFile(join(root, projectPath), 'utf8')).toBe(before)
})

test('every target gets entitlements and the Info.plist key', async () => {
  const { root } = await createApp()
  await addWidgetExtension(root)
  expect(await prepare(root)).toEqual([])
  expect(await prepare(root)).toEqual([])
  for (const target of ['NitroUI', 'NitroUIWidgets']) {
    expect(await readFile(join(root, `.nitro/ios/${target}.entitlements`), 'utf8')).toContain(`<string>${appGroup}</string>`)
    const plist = await readFile(join(root, `ios/${target}/Info.plist`), 'utf8')
    expect(plist.split('<key>NitroUIAppGroup</key>')).toHaveLength(2)
  }
})

test('generated entitlements follow a changed group', async () => {
  const { root } = await createApp()
  await prepare(root)
  await prepare(root, 'group.other')
  const contents = await readFile(join(root, generatedPath), 'utf8')
  expect(contents).toContain('<string>group.other</string>')
  expect(contents).not.toContain(appGroup)
})

test('edited generated entitlements are not overwritten', async () => {
  const { root } = await createApp()
  await prepare(root)
  const path = join(root, generatedPath)
  await edit(path, (contents) => contents.replace('<dict>', '<dict>\n\t<key>aps-environment</key>\n\t<string>development</string>'))
  const edited = await readFile(path, 'utf8')
  await expect(prepare(root)).rejects.toThrow('has been edited')
  expect(await readFile(path, 'utf8')).toBe(edited)
})

test.each([`<string>${appGroup}</string>`, '<string>$(NITRO_APP_GROUP)</string>'])('a target keeps its own entitlements with %s', async (group) => {
  const { root } = await createApp()
  const contents = await useOwnEntitlements(root, group)
  expect(await prepare(root)).toEqual([])
  expect(await readFile(join(root, 'ios/NitroUI/App.entitlements'), 'utf8')).toBe(contents)
})

test('entitlements without the group cause a warning', async () => {
  const { root } = await createApp()
  await useOwnEntitlements(root, '<string>group.other</string>', '"CODE_SIGN_ENTITLEMENTS[sdk=iphoneos*]" = "$(SRCROOT)/NitroUI/App.entitlements";')
  expect(await prepare(root)).toEqual([expect.stringContaining(`does not list ${appGroup}`)])
})

test('entitlements that cannot be found cause a warning', async () => {
  const { root } = await createApp()
  await useOwnEntitlements(root, '', 'CODE_SIGN_ENTITLEMENTS = "$(CONFIGURATION).entitlements";')
  expect(await prepare(root)).toEqual([expect.stringContaining('Could not read the entitlements $(CONFIGURATION).entitlements')])
})

test('Info.plist paths can use the project directory', async () => {
  const { root } = await createApp()
  await edit(join(root, projectPath), (project) => project.replaceAll('INFOPLIST_FILE = "NitroUI/', 'INFOPLIST_FILE = "$(SRCROOT)/NitroUI/'))
  expect(await prepare(root)).toEqual([])
  expect(await readFile(join(root, 'ios/NitroUI/Info.plist'), 'utf8')).toContain('<key>NitroUIAppGroup</key>')
  await edit(join(root, projectPath), (project) => project.replaceAll('$(SRCROOT)/NitroUI/', '$(CONFIGURATION)/'))
  expect(await prepare(root)).toEqual([expect.stringContaining('Could not resolve the Info.plist path')])
})

test('the URL scheme is added to the app, not its extensions, and removed again', async () => {
  const { root } = await createApp()
  await addWidgetExtension(root)
  await edit(join(root, projectPath), (project) => project.replaceAll('INFOPLIST_FILE = "NitroUI/', 'INFOPLIST_FILE = "$(SRCROOT)/NitroUI/'))
  const app = join(root, 'ios/NitroUI/Info.plist')
  const before = await readFile(app, 'utf8')
  await prepareURLScheme(root, appConfigSchema.parse({ name: 'App', scheme: 'myapp' }))
  expect(await readFile(app, 'utf8')).toContain('<string>$(NITRO_URL_SCHEME)</string>')
  expect(await readFile(join(root, 'ios/NitroUIWidgets/Info.plist'), 'utf8')).not.toContain('CFBundleURLTypes')
  await prepareURLScheme(root, appConfigSchema.parse({ name: 'App' }))
  expect(await readFile(app, 'utf8')).toBe(before)
})

test.each(['group.app', 'group.com.example.my-app'])('%s is a valid App Group', (group) => {
  expect(appConfigSchema.parse({ name: 'App', ios: { appGroup: group } }).ios.appGroup).toBe(group)
})

test.each(['com.example.app', 'group.', 'group.a b'])('%s is not a valid App Group', (group) => {
  expect(appConfigSchema.safeParse({ name: 'App', ios: { appGroup: group } }).success).toBe(false)
})
