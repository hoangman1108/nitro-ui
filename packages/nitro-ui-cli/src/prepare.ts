import { rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { readAppConfig } from './appConfig'
import { readEnvFiles } from 'nitro-ui-bundler/env'
import { writeEnvTypes } from './env'
import { writeAppPackage, type AppWidgets } from './appPackage'
import { directoryExists, writeChanged } from './files'
import { prepareAppGroup, prepareURLScheme } from './iosWidgetsProject'
import { linkNativePackages } from './linkNativePackages'
import { discoverModules, generateModules, linkIOSModules, linkSwiftPackage, type NativeModule } from './nativeModules'
import { packageDirectory } from './packageDirectory'
import { prepareAndroid } from './prepareAndroid'
import { upgradeStatus } from './upgrade'
import { findWidgetFiles, findWidgetNativeDependencies, readWidgetDeclarations, writeLinkedWidgetModules } from './widgets'
import { writeXcodeSettings } from './xcodeSettings'

/** Prepares the native projects. `envFile` is the file `--env-file` selected, or undefined for the app root's `.env` files. */
export async function prepare(root: string, clean: boolean, envFile: string | undefined): Promise<void> {
  const config = await readAppConfig(root)
  // A missing or malformed env file fails here, before any native build starts.
  if (envFile !== undefined) readEnvFiles(root, 'development', envFile)
  await writeEnvTypes(root)
  const frameworkDirectory = resolve(import.meta.dir, '..')
  const providerName = config.layoutEngine ?? 'nitro-ui-layout-starlight'
  const providerRoot = config.layoutEngine === undefined ? frameworkDirectory : root
  const provider = packageDirectory(providerName, providerRoot)
  const modules = await discoverModules(root, config.modules)
  await generateModules({ root: root, frameworkDirectory: frameworkDirectory, modules: modules, clean: clean })
  const ios = resolve(root, config.ios.project)
  // Xcode doesn't run on Windows, and the Swift package links include file links that need Developer Mode there.
  if (process.platform !== 'win32' && await directoryExists(ios)) {
    const iosModules: NativeModule[] = []
    for (const module of modules) {
      const header = join(module.directory, 'nitrogen/generated/apple/c++/include', module.name, `${module.name}Autolinking.hpp`)
      if (await Bun.file(header).exists()) iosModules.push(module)
    }
    const nativeDirectory = join(root, '.nitro/native')
    const moduleNames = iosModules.map((module) => module.wrapper)
    moduleNames.push('layout-provider')
    await linkNativePackages({ directory: nativeDirectory, frameworkDirectory: frameworkDirectory, moduleNames: moduleNames })
    const linkedProvider = join(nativeDirectory, 'layout-provider')
    await linkSwiftPackage(linkedProvider, provider, true)
    await linkIOSModules(root, iosModules)
    const widgetFiles = await findWidgetFiles(root, config.widgets)
    const declarations = await readWidgetDeclarations(widgetFiles)
    let widgets: AppWidgets | undefined
    if (declarations.length === 0) {
      widgets = undefined
    } else {
      if (iosModules.some((module) => module.name === 'NitroWidgets') === false) {
        throw new Error('The app has *.widget.tsx files but does not depend on nitro-ui-widgets. Run bun add nitro-ui-widgets.')
      }
      const dependencies = await findWidgetNativeDependencies({ root: root, frameworkDirectory: frameworkDirectory, files: widgetFiles, modules: iosModules, envFile: envFile })
      widgets = { declarations: declarations, dependencies: dependencies }
      await writeLinkedWidgetModules(root, dependencies)
    }
    await writeAppPackage(root, iosModules, widgets)
    await prepareAppGroup(root, config)
    await prepareURLScheme(root, config)
    await writeXcodeSettings(root, envFile)
  }
  const android = resolve(root, config.android.project)
  if (await directoryExists(android)) await prepareAndroid(root, frameworkDirectory, modules, provider, envFile, android, config.ota.enabled)
  const status = await upgradeStatus(root)
  const statusPath = join(root, '.nitro/upgrade.json')
  const contents = JSON.stringify(status, undefined, 2)
  await writeChanged(statusPath, `${contents}\n`)
  if (clean) {
    const buildDirectory = join(root, '.nitro/build')
    const androidBuild = join(root, '.nitro/android/runtime-build')
    const androidCxx = join(root, '.nitro/android/cxx')
    await rm(buildDirectory, { recursive: true, force: true })
    await rm(androidBuild, { recursive: true, force: true })
    await rm(androidCxx, { recursive: true, force: true })
  }
  console.log(`Prepared ${config.name}: resolved framework sources and ${modules.length} app modules.`)
  if (status.status === 'pending') console.log('Native project changes are pending. Run nitro-ui upgrade to read the migration guides.')
}
