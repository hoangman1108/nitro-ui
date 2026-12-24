import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { build } from 'rolldown'
import { dev } from 'rolldown/experimental'
import { bundle } from '../src/bundle'
import { missingCrypto } from '../src/missingCrypto'

let directory: string
beforeAll(async () => { directory = await mkdtemp(join(import.meta.dir, 'missing-crypto-')) })
afterAll(() => rm(directory, { recursive: true, force: true }))

let apps = 0

async function writeApp(files: Record<string, string>) {
  apps++
  const root = join(directory, String(apps))
  for (const [name, code] of Object.entries(files)) {
    const file = join(root, name)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, code)
  }
  return root
}

async function warnings(files: Record<string, string>) {
  const root = await writeApp(files)
  const messages: string[] = []
  await build({
    input: join(root, 'index.ts'),
    plugins: [missingCrypto(root)],
    platform: 'neutral',
    write: false,
    onLog(_level, log) { messages.push(log.message) },
  })
  return messages
}

// Builds the app and connects a client, so the next edit is a hot update.
async function startDevEngine(root: string, onWarning: (message: string) => void, onUpdate: (result: unknown) => void) {
  const engine = await dev({
    input: join(root, 'index.ts'),
    plugins: [missingCrypto(root)],
    platform: 'neutral',
    onLog(_level, log) { onWarning(log.message) },
    transform: { define: { 'import.meta.hot': 'import.meta.hot' } },
    experimental: { devMode: { implement: '', lazy: false } },
  }, { format: 'esm', codeSplitting: false }, {
    watch: { skipWrite: true },
    onHmrUpdates: onUpdate,
  })
  await engine.run()
  await engine.registerClient('client')
  await engine.notifyPayloadDelivered('index.js')
  return engine
}

test.each([
  ['a call on crypto', 'console.log(crypto.randomUUID())', '1:13'],
  ['globalThis.crypto', 'console.log(globalThis.crypto.subtle)', '1:13'],
  ['global.crypto', 'console.log(global.crypto.subtle)', '1:13'],
  ['globalThis behind a type assertion', 'console.log((globalThis as any).crypto.subtle)', '1:13'],
  ['a guarded read', "const id = typeof crypto !== 'undefined' ? crypto.randomUUID() : '0'\nconsole.log(id)", '1:44'],
  ['a read after an unrelated local crypto', 'function local(crypto: string) { return crypto }\nconsole.log(local("a"), crypto)', '2:25'],
])('recommends react-native-quick-crypto for %s', async (_name, code, location) => {
  const messages = await warnings({ 'index.ts': code })
  expect(messages).toHaveLength(1)
  expect(messages[0]).toContain(`  index.ts:${location}\n`)
  expect(messages[0]).toContain('bun add react-native-quick-crypto@next')
})

test.each([
  ['a check without a use', "console.log(typeof crypto === 'undefined', typeof globalThis.crypto)"],
  ['an imported crypto', "import { crypto } from './other'\nconsole.log(crypto.randomUUID())"],
  ['a re-exported crypto', "export { crypto } from './other'"],
  ['a var declared after its use', 'console.log(crypto)\nvar crypto = 1'],
  ['a property named crypto', 'const app = { crypto: 1 }\nconsole.log(app.crypto)'],
  ['a type', 'declare const value: unknown\nexport const id = value as typeof crypto'],
])('stays quiet for %s', async (_name, code) => {
  expect(await warnings({ 'index.ts': code, 'other.ts': 'export const crypto = { randomUUID: () => "0" }' })).toEqual([])
})

test.each([
  ['an assignment', 'globalThis.crypto = { randomUUID: () => "0" }'],
  ['a conditional assignment', 'globalThis.crypto ??= { randomUUID: () => "0" }'],
  ['Object.defineProperty', "Object.defineProperty(globalThis, 'crypto', { value: {} })"],
])('stays quiet when a module sets the global with %s', async (_name, code) => {
  expect(await warnings({
    'index.ts': "import './use'\nimport 'polyfill'",
    'use.ts': 'console.log(crypto.randomUUID())',
    'node_modules/polyfill/index.js': code,
    'node_modules/polyfill/package.json': '{ "name": "polyfill", "exports": "./index.js" }',
  })).toEqual([])
})

test('lists app files before packages, and each package once', async () => {
  const messages = await warnings({
    'index.ts': "import '@scope/ids'\nimport './z'",
    'z.ts': 'console.log(crypto)',
    'node_modules/@scope/ids/index.js': "import './random.js'\nconsole.log(crypto.randomUUID())",
    'node_modules/@scope/ids/random.js': 'console.log(crypto.subtle)',
    'node_modules/@scope/ids/package.json': '{ "name": "@scope/ids", "exports": "./index.js" }',
  })
  expect(messages).toHaveLength(1)
  expect(messages[0]).toContain('reads it in:\n  z.ts:1:13\n  @scope/ids/index.js:2:13\nWithout')
})

test('shortens a long list', async () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
  const messages = await warnings({
    'index.ts': names.map((name) => `import './${name}'`).join('\n'),
    ...Object.fromEntries(names.map((name) => [`${name}.ts`, 'console.log(crypto)'])),
  })
  expect(messages).toHaveLength(1)
  expect(messages[0]).toContain('  e.ts:1:13\n  and 2 more\nWithout')
})

test('adds the recommendation to the unresolved import of a hot update', async () => {
  const root = await writeApp({
    'index.ts': "import { value } from './dependency'\nconsole.log(value)",
    'dependency.ts': "export const value = 'before'\nimport.meta.hot?.accept()",
  })
  const log = Promise.withResolvers<string>()
  const engine = await startDevEngine(root, log.resolve, () => {})
  try {
    await writeFile(join(root, 'dependency.ts'), "import { createHash } from 'crypto'\nexport const value = createHash\nimport.meta.hot?.accept()")
    const [advice, problem] = (await log.promise).split('\n')
    expect(advice).toContain('dependency.ts imports `crypto`, but NitroUI has no built-in crypto module. We recommend react-native-quick-crypto')
    expect(problem).toContain("Could not resolve 'crypto'")
  } finally {
    await engine.close()
  }
}, 15000)

test('the dev server warns about a read that a hot update adds, once', async () => {
  const root = await writeApp({
    'index.ts': "import { value } from './dependency'\nconsole.log(value)",
    'dependency.ts': "export const value = 'before'\nimport.meta.hot?.accept()",
  })
  const dependency = join(root, 'dependency.ts')
  const messages: string[] = []
  let updated = Promise.withResolvers<void>()
  const engine = await startDevEngine(root, (message) => messages.push(message), () => updated.resolve())
  try {
    expect(messages).toEqual([])

    await writeFile(dependency, 'export const value = crypto.randomUUID()\nimport.meta.hot?.accept()')
    await updated.promise
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain('  dependency.ts:1:22\n')

    updated = Promise.withResolvers<void>()
    await writeFile(dependency, 'export const value = [crypto.randomUUID()]\nimport.meta.hot?.accept()')
    await updated.promise
    expect(messages).toHaveLength(1)
  } finally {
    await engine.close()
  }
}, 15000)

test('NitroUI bundles warn without failing the build', async () => {
  const root = await writeApp({ 'index.ts': 'console.log(crypto.randomUUID())' })
  const warn = spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const result = await bundle(join(root, 'index.ts'), undefined, { mode: 'production' })
    expect(result.output[0].code).toContain('crypto.randomUUID()')
    expect(warn.mock.calls.flat().join('\n')).toContain('We recommend react-native-quick-crypto')
  } finally {
    warn.mockRestore()
  }
})

// Xcode runs the Release bundle from the app's ios folder.
test.each([
  ['another folder', (root: string) => Promise.resolve(root)],
  ['a symlink to the app', async (root: string) => {
    const link = `${root}-link`
    await symlink(root, link)
    return link
  }],
])('lists paths from the app folder when bundling from %s', async (_name, appFolder) => {
  const root = await appFolder(await writeApp({ 'src/index.ts': "console.log(crypto.randomUUID())\ntry { require('crypto') } catch {}" }))
  const warn = spyOn(console, 'warn').mockImplementation(() => {})
  try {
    await bundle(join(root, 'src/index.ts'), undefined, { appPlugins: { root: root, entries: [] } })
    const output = warn.mock.calls.flat().join('\n')
    expect(output).toContain('  src/index.ts:1:13\n')
    expect(output).toContain(' src/index.ts imports `crypto`')
  } finally {
    warn.mockRestore()
  }
})

test.each(['crypto', 'node:crypto'])('importing %s fails the build with the recommendation', async (specifier) => {
  const root = await writeApp({ 'index.ts': `import { createHash } from '${specifier}'\nconsole.log(createHash)` })
  await expect(bundle(join(root, 'index.ts'))).rejects.toThrow(`index.ts imports \`${specifier}\`, but NitroUI has no built-in crypto module. We recommend react-native-quick-crypto`)
})

test('a guarded require of crypto only warns', async () => {
  const messages = await warnings({ 'index.ts': "let hash\ntry { hash = require('crypto') } catch {}\nconsole.log(hash)" })
  expect(messages).toHaveLength(1)
  expect(messages[0]).toContain('index.ts imports `crypto`')
})

test('an app plugin can resolve crypto imports', async () => {
  const root = await writeApp({
    'index.ts': "import { createHash } from 'node:crypto'\nconsole.log(createHash)",
    'hash.ts': "export const createHash = 'from-app-plugin'",
    'plugin.ts': "export default ({ root }) => ({ name: 'node-crypto', resolveId: (source) => source === 'node:crypto' ? `${root}/hash.ts` : null })",
  })
  const result = await bundle(join(root, 'index.ts'), undefined, { appPlugins: { root: root, entries: ['./plugin.ts'] } })
  expect(result.output[0].code).toContain('from-app-plugin')
})
