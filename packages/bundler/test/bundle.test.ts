import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { bundle, type BundleMode } from '../src/bundle'

const entry = resolve(import.meta.dir, 'fixtures/app.tsx')

async function bundledModules(mode?: BundleMode) {
  const temporaryRoot = tmpdir()
  const prefix = join(temporaryRoot, 'nitro-bundle-test-')
  const assetCatalog = await mkdtemp(prefix)
  try {
    const result = await bundle(entry, undefined, { mode: mode, assetCatalog: assetCatalog })
    const modules: string[] = []
    for (const output of result.output) {
      if (output.type !== 'chunk') continue
      const names = Object.keys(output.modules)
      modules.push(...names)
    }
    return modules
  } finally {
    await rm(assetCatalog, { recursive: true, force: true })
  }
}

test('production mode selects production React, Reconciler, Scheduler and JSX runtime', async () => {
  const modules = await bundledModules('production')
  for (const name of ['react.production.js', 'react-reconciler.production.js', 'scheduler.production.js', 'react-jsx-runtime.production.js']) {
    const included = modules.some(id => id.endsWith(`/${name}`))
    expect(included).toBe(true)
  }
  const development = modules.filter(id => id.endsWith('.development.js'))
  const profiling = modules.filter(id => id.endsWith('.profiling.js'))
  expect(development).toEqual([])
  expect(profiling).toEqual([])
})

test('development is the default bundle mode', async () => {
  const modules = await bundledModules()
  for (const name of ['react.development.js', 'react-reconciler.development.js', 'scheduler.development.js', 'react-jsx-dev-runtime.development.js']) {
    const included = modules.some(id => id.endsWith(`/${name}`))
    expect(included).toBe(true)
  }
  const production = modules.filter(id => id.endsWith('.production.js'))
  expect(production).toEqual([])
})
