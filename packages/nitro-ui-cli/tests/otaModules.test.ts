import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { writeAppPackage } from '../src/appPackage'
import { discoverModules } from '../src/nativeModules'
import { prepareAndroid } from '../src/prepareAndroid'

test('an app installing nitro-ota links Quick Crypto once and registers both native hosts', async () => {
  const temp = tmpdir()
  const prefix = join(temp, 'nitro-ota-app-')
  const root = await mkdtemp(prefix)
  try {
    const framework = resolve(import.meta.dir, '..')
    const ota = resolve(framework, '../nitro-ota')
    const manifest = join(root, 'package.json')
    const modulesDir = join(root, 'node_modules')
    const link = join(modulesDir, 'nitro-ota')
    await mkdir(modulesDir)
    await symlink(ota, link, 'junction')
    await writeFile(manifest, '{"dependencies":{"nitro-ota":"*"}}')
    const modules = await discoverModules(root, ['node_modules/nitro-ota'])
    const names = modules.map((module) => module.name)
    names.sort()
    expect(names).toEqual(['NitroOTA', 'QuickCrypto'])

    await writeAppPackage(root, modules)
    const source = join(root, '.nitro/app/Modules/NitroOTARuntimeModule/Cxx/NitroOTARuntimeModuleCxx.cpp')
    const registration = await readFile(source, 'utf8')
    expect(registration).toContain('std::call_once(once, nitroOTAInstallHost)')
    const android = join(root, 'android')
    await prepareAndroid(root, framework, modules, root, undefined, android, true)
    const kotlin = join(root, '.nitro/android/kotlin/NitroUIActivityInitializers.kt')
    const initializers = await readFile(kotlin, 'utf8')
    expect(initializers).toContain('`ota`.`OTAModule`')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
