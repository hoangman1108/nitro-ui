import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { build as rolldown } from 'rolldown'
import { bundle, type BundleTarget } from '../src/bundle'
import { widgetNetworking } from '../src/widgetNetworking'

// Outside the repository, so nitro-networking only resolves through the bundler.
let directory: string
beforeAll(async () => { directory = await mkdtemp(join(tmpdir(), 'widget-networking-')) })
afterAll(() => rm(directory, { recursive: true, force: true }))

let apps = 0

async function build(files: Record<string, string>, target: BundleTarget = 'widget') {
  apps++
  const root = join(directory, String(apps))
  for (const [name, code] of Object.entries(files)) {
    const file = join(root, name)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, code)
  }
  const output = await bundle(join(root, 'index.ts'), undefined, { target: target, platform: 'ios', reactCompiler: false, appPlugins: { root: root, entries: [] } })
  const [chunk] = output.output
  return { code: chunk.code, networking: chunk.moduleIds.some((id) => id.endsWith('installNetworkingGlobals.ts')) }
}

test.each([
  "export const load = () => fetch('https://example.com')",
  "export const load = () => globalThis.fetch('https://example.com')",
  "const { fetch } = globalThis\nexport const load = () => fetch('https://example.com')",
  'export const request = { fetch }',
  'export const controller = new AbortController()',
  "export const headers = new Headers({ accept: 'text/html' })",
  'export const stream = new ReadableStream()',
  "export const load = () => globalThis['fetch']('https://example.com')",
  "const host = globalThis\nexport const load = () => host.fetch('https://example.com')",
  "const { fetch: request } = globalThis\nexport const load = () => request('https://example.com')",
])('a widget bundle gets networking for: %s', async (code) => {
  expect((await build({ 'index.ts': code })).networking).toBe(true)
})

test.each([
  "export const load = (api: { fetch(): void }) => api.fetch()",
  'export const load = (fetch: () => void) => fetch()',
  'export const load = () => fetch()\nfunction fetch() {}',
  'export const options = { fetch: 1 }',
  "export const supported = typeof fetch === 'function'",
  'export function load(signal?: AbortSignal, headers?: Headers) { return [signal, headers] }',
  'export type Load = typeof fetch',
  'const a = b\nconst b = a\nexport const load = () => a.fetch()',
  "function unused() { return fetch('https://example.com') }\nexport const value = 1",
  '// fetch runs in the app\nexport const value = 1',
])('a widget bundle stays without networking for: %s', async (code) => {
  expect((await build({ 'index.ts': code })).networking).toBe(false)
})

test('a package that uses fetch gets networking, also as CommonJS', async () => {
  const files = { 'index.ts': "import { load } from 'client'\nconsole.log(load)", 'node_modules/client/package.json': '{ "name": "client", "main": "index.js" }' }
  expect((await build({ ...files, 'node_modules/client/index.js': "export const load = () => fetch('/')" })).networking).toBe(true)
  const result = await build({ ...files, 'node_modules/client/index.js': "module.exports = { load: () => fetch('/client') }" })
  expect(result.networking).toBe(true)
  // Still a CommonJS module, so its exports arrive.
  expect(result.code).toMatch(/module\.exports = \{ load/)
})

test('an unused export of a shared module does not add networking', async () => {
  const shared = "export const title = 'Agenda'\nexport function unused() { return fetch('/') }"
  expect((await build({ 'index.ts': "import { title } from './shared'\nconsole.log(title)", 'shared.ts': shared })).networking).toBe(false)
  expect((await build({ 'index.ts': "import { unused } from './shared'\nconsole.log(unused)", 'shared.ts': shared })).networking).toBe(true)
})

// Runs the bundle where nothing installed fetch before, like a widget extension.
async function run(code: string) {
  const output = await rolldown({
    input: 'entry.ts',
    plugins: [{
      name: 'fake-networking',
      resolveId: (source) => source === 'entry.ts' || source === 'nitro-networking/globals' ? `\0${source}` : null,
      load(id) {
        if (id === '\0entry.ts') return { code: code, moduleType: 'ts' }
        if (id === '\0nitro-networking/globals') return "globalThis.fetch = (url) => 'fetched ' + url\nglobalThis.Headers = class { name = 'headers' }"
        return null
      },
    }, widgetNetworking()],
    platform: 'neutral',
    write: false,
    output: { format: 'iife' },
  })
  const context: { result?: unknown } = {}
  runInNewContext(output.output[0].code, context)
  return context.result
}

test.each([
  ["globalThis.result = fetch('/a')", 'fetched /a'],
  ["globalThis.result = (globalThis as { fetch(url: string): string }).fetch('/a')", 'fetched /a'],
  ["globalThis.result = globalThis['fetch']('/a')", 'fetched /a'],
  ["const host = globalThis\nglobalThis.result = host.fetch('/a')", 'fetched /a'],
  ["const { fetch } = globalThis\nglobalThis.result = fetch('/a')", 'fetched /a'],
  ["const api = { fetch }\nglobalThis.result = api.fetch('/a')", 'fetched /a'],
  ['globalThis.result = new Headers().name', 'headers'],
  ["class Custom extends Headers {}\nglobalThis.result = new Custom().name", 'headers'],
  // A replacement installed later is used, as with a real global.
  ["globalThis.fetch = (url) => 'mocked ' + url\nglobalThis.result = fetch('/a')", 'mocked /a'],
  ["'use strict'\nmodule.exports = {}\nglobalThis.result = [fetch('/a'), (function () { return this === undefined })()].join()", 'fetched /a,true'],
])('a widget without other globals runs: %s', async (code, expected) => {
  expect(await run(code)).toBe(expected)
})

test('an app bundle leaves networking to the runtime', async () => {
  expect((await build({ 'index.ts': "export const load = () => fetch('https://example.com')" }, 'app')).networking).toBe(false)
})
