import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import type { NativeAsset } from '../src/NativeAsset'
import { buildEmbeddedManifest, readHermesBytecodeVersion, validateOTAAssetsAgainstEmbedded } from '../src/otaManifest'
import { buildFullSurfaceFramework, bundleAppForStaticFramework, defaultFrameworkSpecifiers, splitStaticFramework } from '../src/staticFramework'

const fixtureDir = resolve(import.meta.dir, 'fixtures/staticFramework')
const fixtureEntry = resolve(fixtureDir, 'app.ts')
const exampleEntry = resolve(import.meta.dir, '../../../apps/example/src/index.tsx')

function run(script: string): unknown {
  const json: unknown = runInNewContext(script)
  if (typeof json !== 'string') throw new Error('The script must end with a JSON string.')
  return JSON.parse(json)
}

test('full-surface static framework lets an OTA app use framework exports unused in the initial binary', async () => {
  const scratchDir = await mkdtemp(join(fixtureDir, '.ota-test-'))
  try {
    const appV1 = join(scratchDir, 'v1.ts')
    const appV2 = join(scratchDir, 'v2.ts')
    await writeFile(appV1, `import { greet } from 'nitro-ui-core/fixture'\nexport function run() { return { greeting: greet('v1') } }\n`)
    await writeFile(appV2, `import { count, greet, increment, lazy, tick, ticks } from 'nitro-ui-core/fixture'\nexport function run() { increment(); increment(); tick(); return { lazy: lazy, count: count, ticks: ticks, greeting: greet('v2') } }\n`)

    const v1Split = await splitStaticFramework(appV1, { mode: 'production', platform: 'ios' }, false, true, ['nitro-ui-core/fixture'])
    const v2Framework = await buildFullSurfaceFramework(appV2, { mode: 'production', platform: 'ios' }, ['nitro-ui-core/fixture'])
    // Framework id is independent of what the app imports.
    expect(v2Framework.frameworkId).toBe(v1Split.frameworkId)

    const v2App = await bundleAppForStaticFramework(
      appV2,
      { mode: 'production', platform: 'ios' },
      { frameworkId: v1Split.frameworkId, specifiers: v1Split.frameworkSpecifiers },
    )
    const v1Output = run(`${v1Split.framework}\n${v1Split.app}\nJSON.stringify(NitroExample.run())`)
    const v2Output = run(`${v1Split.framework}\n${v2App.app}\nJSON.stringify(NitroExample.run())`)
    expect(v1Output).toEqual({ greeting: 'Hello v1' })
    expect(v2Output).toEqual({ lazy: { value: 42 }, count: 2, ticks: 1, greeting: 'Hello v2' })
  } finally {
    await rm(scratchDir, { recursive: true, force: true })
  }
})

test('Xcode and bundle-ota produce the same framework from different working directories', async () => {
  const original = process.cwd()
  const prefix = join(fixtureDir, '.ios-')
  const ios = await mkdtemp(prefix)
  try {
    process.chdir(ios)
    const native = await buildFullSurfaceFramework(fixtureEntry, { platform: 'ios' }, ['nitro-ui-core/fixture'])
    process.chdir(fixtureDir)
    const ota = await buildFullSurfaceFramework(fixtureEntry, { platform: 'ios' }, native.specifiers)
    expect(ota.frameworkId).toBe(native.frameworkId)
    expect(ota.framework).toBe(native.framework)
  } finally {
    process.chdir(original)
    await rm(ios, { recursive: true, force: true })
  }
})

test('OTA app build fails when importing a framework subpath outside the native framework contract', async () => {
  const scratchDir = await mkdtemp(join(fixtureDir, '.ota-bad-'))
  try {
    const badApp = join(scratchDir, 'bad.ts')
    await writeFile(badApp, `import { secret } from 'nitro-ui-core/internal-only'\nexport const value = secret\n`)
    const framework = await buildFullSurfaceFramework(fixtureEntry, { mode: 'production', platform: 'ios' }, ['nitro-ui-core/fixture'])
    await expect(
      bundleAppForStaticFramework(
        badApp,
        { mode: 'production', platform: 'ios' },
        { frameworkId: framework.frameworkId, specifiers: framework.specifiers },
      ),
    ).rejects.toThrow('is not exported by the native static framework')
  } finally {
    await rm(scratchDir, { recursive: true, force: true })
  }
})

test('full-surface static framework builds the real example app framework surface per platform', async () => {
  const ios = await buildFullSurfaceFramework(exampleEntry, { mode: 'production', platform: 'ios' })
  const android = await buildFullSurfaceFramework(exampleEntry, { mode: 'production', platform: 'android' })
  expect(ios.specifiers).toContain('react')
  expect(ios.specifiers).toContain('react/jsx-runtime')
  expect(ios.specifiers).toContain('react/compiler-runtime')
  expect(ios.specifiers).toContain('nitro-ui-renderer')
  expect(ios.specifiers).toContain('nitro-ui-renderer/hybrids')
  expect(ios.specifiers).toContain('nitro-ui-navigation')
  expect(ios.specifiers).toEqual(android.specifiers)
  expect(ios.frameworkId).not.toBe(android.frameworkId)
})

test('embedded manifest and SVG validation enforce Decision 2A', async () => {
  const svgBytes = Buffer.from('<svg viewBox="0 0 24 24"></svg>', 'utf8')
  const embeddedSvg: NativeAsset = { kind: 'vector', name: 'nitro_image_svg1', data: svgBytes }
  const embeddedBitmap: NativeAsset = {
    kind: 'bitmap',
    name: 'nitro_image_bmp1',
    format: 'png',
    variants: [{ scale: 2, data: Buffer.from([1, 2, 3, 4]) }],
  }
  const manifest = buildEmbeddedManifest({
    platform: 'ios',
    frameworkId: 'fw-id',
    frameworkSpecifiers: ['react', 'nitro-ui-renderer'],
    hbcVersion: 100,
    bytecode: Buffer.from('fake-hbc'),
    assets: [embeddedSvg, embeddedBitmap],
  })

  // Unchanged SVG plus new bitmap and font are allowed.
  const validOtaAssets: NativeAsset[] = [
    embeddedSvg,
    {
      kind: 'bitmap',
      name: 'nitro_image_bmp_new',
      format: 'webp',
      variants: [{ scale: 3, data: Buffer.from([9, 8, 7]) }],
    },
    { kind: 'font', name: 'nitro_font_new', format: 'ttf', data: Buffer.from([5, 6, 7]) },
  ]
  expect(() => validateOTAAssetsAgainstEmbedded(validOtaAssets, manifest)).not.toThrow()

  // New or modified SVG must fail OTA validation.
  const modifiedSvg: NativeAsset = {
    kind: 'vector',
    name: 'nitro_image_svg2',
    data: Buffer.from('<svg viewBox="0 0 48 48"></svg>', 'utf8'),
  }
  expect(() => validateOTAAssetsAgainstEmbedded([modifiedSvg], manifest)).toThrow('OTA updates cannot add or modify SVG assets')

  const nitroHermesDir = dirname(Bun.resolveSync('nitro-hermes/package.json', import.meta.dir))
  const hbcVersion = await readHermesBytecodeVersion(nitroHermesDir)
  expect(hbcVersion).toBe(100)
})

test('observing retained assets does not let a plain release omit its native output', async () => {
  const prefix = join(fixtureDir, '.release-assets-')
  const scratch = await mkdtemp(prefix)
  try {
    const entry = join(scratch, 'app.ts')
    const font = join(scratch, 'Font.ttf')
    const bytecode = join(scratch, 'main.hbc')
    await writeFile(font, 'fixture')
    await writeFile(entry, "import font from './Font.ttf'\nconsole.log(font)")
    const { bundleReleaseWithOptions } = await import('../src/release')
    let observed = 0
    const release = bundleReleaseWithOptions(entry, bytecode, {
      onAssets: assets => {
        observed = assets.length
      },
    })
    await expect(release).rejects.toThrow('Image and font imports require --asset-catalog or --android-assets-dir')
    expect(observed).toBe(1)
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
})

test('two framework entry points re-exporting a CommonJS getter both resolve its binding at runtime', async () => {
  const prefix = join(fixtureDir, '.ota-getter-')
  const root = await mkdtemp(prefix)
  try {
    const pkg = { name: 'nitro-ui-core', exports: { './a': './a.js', './b': './b.js' } }
    const files = {
      'package.json': JSON.stringify(pkg),
      'value.cjs': 'module.exports = { get value() { return 42 } }',
      'wrapper.js': "globalThis.loaded = true; export { value } from './value.cjs'",
      'a.js': "export { value } from './wrapper.js'",
      'b.js': "export { value } from './a.js'",
      'app.js': `import { value as a } from 'nitro-ui-core/a'
        import { value as b } from 'nitro-ui-core/b'
        export function run() { return [a, b, globalThis.loaded] }`,
    }
    const entries = Object.entries(files)
    for (const [file, contents] of entries) {
      const path = join(root, file)
      await writeFile(path, contents)
    }
    const entry = join(root, 'app.js')
    const specifiers = ['nitro-ui-core/a', 'nitro-ui-core/b']
    const result = await splitStaticFramework(entry, { mode: 'production', platform: 'ios' }, false, true, specifiers)
    const actual = run(`${result.framework}\n${result.app}\nJSON.stringify(NitroExample.run())`)
    expect(actual).toEqual([42, 42, true])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('full-surface static framework shares @react-navigation/core with app code that imports it directly', async () => {
  const prefix = join(fixtureDir, '.ota-navigation-')
  const root = await mkdtemp(prefix)
  try {
    const files = {
      'node_modules/@react-navigation/core/package.json': JSON.stringify({ name: '@react-navigation/core', exports: './index.js' }),
      'node_modules/@react-navigation/core/index.js': 'export const NavigationContext = {}',
      'node_modules/nitro-ui-navigation/package.json': JSON.stringify({ name: 'nitro-ui-navigation', exports: './index.js' }),
      'node_modules/nitro-ui-navigation/index.js': "export { NavigationContext as ContainerContext } from '@react-navigation/core'",
      'app.js': `import { NavigationContext } from '@react-navigation/core'
        import { ContainerContext } from 'nitro-ui-navigation'
        export function run() { return NavigationContext === ContainerContext }`,
    }
    for (const [file, contents] of Object.entries(files)) {
      const path = join(root, file)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, contents)
    }
    const entry = join(root, 'app.js')
    const specifiers = defaultFrameworkSpecifiers.filter((specifier) => specifier === '@react-navigation/core' || specifier === 'nitro-ui-navigation')
    expect(specifiers).toEqual(['@react-navigation/core', 'nitro-ui-navigation'])
    const result = await splitStaticFramework(entry, { mode: 'production', platform: 'ios' }, false, true, specifiers)
    expect(run(`${result.framework}\n${result.app}\nJSON.stringify(NitroExample.run())`)).toBe(true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
