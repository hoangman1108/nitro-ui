import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { build } from 'rolldown'
import type { BundlePlatform } from '../src/inlinePlatform'
import { resolveOptions } from '../src/resolveOptions'

// Each file exports its own path. Git ignores node_modules, so the test writes the files itself.
const files: Record<string, string> = {
  'shared.ts': 'shared.ts',
  'shared.ios.ts': 'shared.ios.ts',
  'shared.android.ts': 'shared.android.ts',
  'language.tsx': 'language.tsx',
  'language.ios.ts': 'language.ios.ts',
  'folder/index.ts': 'folder/index.ts',
  'folder/index.ios.ts': 'folder/index.ios.ts',
  'named.ts': 'named.ts',
  'named.ios.ts': 'named.ios.ts',
  'platformOnly.ios.ts': 'platformOnly.ios.ts',
  'platformOnly.android.ts': 'platformOnly.android.ts',
  'node_modules/main-without-extension/package.json': JSON.stringify({ name: 'main-without-extension', main: 'lib/index' }),
  'node_modules/main-without-extension/lib/index.js': 'main-without-extension/lib/index.js',
  'node_modules/main-without-extension/lib/index.ios.js': 'main-without-extension/lib/index.ios.js',
  'node_modules/deep-import/package.json': JSON.stringify({ name: 'deep-import' }),
  'node_modules/deep-import/util.js': 'deep-import/util.js',
  'node_modules/deep-import/util.android.js': 'deep-import/util.android.js',
  'node_modules/exports-entry/package.json': JSON.stringify({ name: 'exports-entry', exports: { '.': './main.js' } }),
  'node_modules/exports-entry/main.js': 'exports-entry/main.js',
  'node_modules/exports-entry/main.ios.js': 'exports-entry/main.ios.js',
}

let directory: string

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'nitro-resolve-test-'))
  for (const [name, contents] of Object.entries(files)) {
    const path = join(directory, name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, name.endsWith('.json') ? contents : `export const file = ${JSON.stringify(contents)}\n`)
  }
})

afterAll(async () => {
  await rm(directory, { recursive: true, force: true })
})

async function resolvedFile(specifier: string, platform: BundlePlatform | undefined) {
  const entry = join(directory, `entry-${crypto.randomUUID()}.ts`)
  await writeFile(entry, `export { file } from ${JSON.stringify(specifier)}\n`)
  const result = await build({ input: entry, resolve: resolveOptions(platform), write: false, logLevel: 'silent' })
  const match = /"([^"]+)"/.exec(result.output[0].code)
  return match?.[1]
}

test('each platform loads its own file and falls back to the shared one', async () => {
  expect(await resolvedFile('./shared', 'ios')).toBe('shared.ios.ts')
  expect(await resolvedFile('./shared', 'android')).toBe('shared.android.ts')
  expect(await resolvedFile('./shared', undefined)).toBe('shared.ts')
  expect(await resolvedFile('./language', 'android')).toBe('language.tsx')
})

test('a shared .tsx file wins over a platform .ts file, as in Metro', async () => {
  expect(await resolvedFile('./language', 'ios')).toBe('language.tsx')
})

test('a folder import loads the platform index file', async () => {
  expect(await resolvedFile('./folder', 'ios')).toBe('folder/index.ios.ts')
  expect(await resolvedFile('./folder', 'android')).toBe('folder/index.ts')
})

test('an import that names its extension loads exactly that file', async () => {
  expect(await resolvedFile('./named.ts', 'ios')).toBe('named.ts')
})

test('a module with only platform files resolves on each platform and fails without one', async () => {
  expect(await resolvedFile('./platformOnly', 'ios')).toBe('platformOnly.ios.ts')
  expect(await resolvedFile('./platformOnly', 'android')).toBe('platformOnly.android.ts')
  await expect(resolvedFile('./platformOnly', undefined)).rejects.toThrow('Could not resolve')
})

test('packages resolve platform files for deep imports and a main entry without an extension', async () => {
  expect(await resolvedFile('main-without-extension', 'ios')).toBe('main-without-extension/lib/index.ios.js')
  expect(await resolvedFile('main-without-extension', 'android')).toBe('main-without-extension/lib/index.js')
  expect(await resolvedFile('deep-import/util', 'android')).toBe('deep-import/util.android.js')
  expect(await resolvedFile('deep-import/util', 'ios')).toBe('deep-import/util.js')
})

test('a package exports entry loads exactly that file', async () => {
  expect(await resolvedFile('exports-entry', 'ios')).toBe('exports-entry/main.js')
})
