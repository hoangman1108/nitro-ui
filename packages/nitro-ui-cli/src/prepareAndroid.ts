import { join } from 'node:path'
import { z } from 'zod'
import { writeChanged } from './files'
import { nativePackages } from './nativePackages'
import type { NativeModule } from './nativeModules'
import { packageDirectory, readPackageManifest } from './packageDirectory'

const versionSchema = z.object({ version: z.string() })
const initializerName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+$/, 'Use the fully qualified name of a Kotlin object.')
const modulePackageSchema = z.object({
  nitroUI: z.object({
    android: z.object({ activityInitializer: initializerName.optional() }).optional(),
  }).optional(),
})

function cmakeString(value: string): string {
  const slashes = value.replaceAll('\\', '/')
  const quotes = slashes.replaceAll('"', '\\"')
  const dollars = quotes.replaceAll('$', '\\$')
  return dollars.replaceAll(';', '\\;')
}

export async function prepareAndroid(root: string, frameworkDirectory: string, modules: NativeModule[], layoutProvider: string, envFile: string | undefined, androidProject: string, otaEnabled: boolean): Promise<void> {
  const { hermescPath, shermesPath } = await import('nitro-hermes')
  const directory = join(root, '.nitro/android')
  const packages: Record<string, string> = {}
  const names = nativePackages.map((item) => item.name)
  names.push('nitro-core')
  for (const name of names) packages[name] = packageDirectory(name, frameworkDirectory)
  const nitroCore = packageDirectory('nitro-core', frameworkDirectory)
  const manifestPath = join(nitroCore, 'package.json')
  const manifestFile = Bun.file(manifestPath)
  const contents: unknown = await manifestFile.json()
  const manifest = versionSchema.parse(contents)
  const androidModules: NativeModule[] = []
  const initializers: string[] = []
  for (const module of modules) {
    const generated = join(module.directory, 'nitrogen/generated/android', `${module.androidLibrary}+autolinking.cmake`)
    const generatedFile = Bun.file(generated)
    const exists = await generatedFile.exists()
    if (exists === false) continue
    androidModules.push(module)
    const packagePath = join(module.directory, 'package.json')
    const packageContents = await readPackageManifest(packagePath)
    const modulePackage = modulePackageSchema.parse(packageContents)
    const initializer = modulePackage.nitroUI?.android?.activityInitializer
    if (initializer !== undefined) {
      const segments = initializer.split('.')
      const escaped = segments.map((segment) => `\`${segment}\``)
      const qualifiedName = escaped.join('.')
      initializers.push(`  ${qualifiedName},`)
    }
  }
  const initializerLines = [
    'package com.margelo.nitroui.runtime',
    '',
    'internal val activityInitializers = listOf<NitroActivityInitializer>(',
    ...initializers,
    ')',
  ]
  const initializerSource = initializerLines.join('\n')
  const initializerPath = join(directory, 'kotlin/NitroUIActivityInitializers.kt')
  await writeChanged(initializerPath, `${initializerSource}\n`)
  const bundlerDirectory = packageDirectory('nitro-ui-bundler', frameworkDirectory)
  const metadata = {
    projectRoot: root,
    androidProject: androidProject,
    otaEnabled: otaEnabled,
    cliDirectory: frameworkDirectory,
    bundlerDirectory: bundlerDirectory,
    bun: process.execPath,
    hermescPath: hermescPath,
    shermesPath: shermesPath,
    nitroVersion: manifest.version,
    packages: packages,
    modules: androidModules,
    // The Gradle plugin passes this to `nitro-ui env` and `nitro-ui bundle`.
    envFile: envFile ?? null,
  }
  const serialized = JSON.stringify(metadata, undefined, 2)
  const metadataPath = join(directory, 'packages.json')
  await writeChanged(metadataPath, `${serialized}\n`)
  const runtime = packageDirectory('nitro-ui-runtime', frameworkDirectory)
  const properties = [
    `cliDirectory=${frameworkDirectory}`,
    `runtimeDirectory=${runtime}/android`,
    `configDirectory=${directory}`,
  ]
  const escapedProperties = properties.map((property) => property.replaceAll('\\', '\\\\'))
  const propertyContents = escapedProperties.join('\n')
  const propertiesPath = join(directory, 'paths.properties')
  await writeChanged(propertiesPath, `${propertyContents}\n`)
  const configuration: string[] = []
  for (const [name, path] of Object.entries(packages)) {
    const uppercase = name.replaceAll('-', '_').toUpperCase()
    const escaped = cmakeString(path)
    configuration.push(`set(${uppercase} "${escaped}")`)
  }
  const hermesc = cmakeString(hermescPath)
  const shermes = cmakeString(shermesPath)
  configuration.push(`set(NITRO_HERMESC "${hermesc}")`, `set(NITRO_SHERMES "${shermes}")`)
  const provider = cmakeString(layoutProvider)
  configuration.push(`set(NITRO_UI_LAYOUT_PROVIDER "${provider}")`)
  const sourceLines: string[] = []
  const includes: string[] = []
  const registrations: string[] = []
  for (const module of androidModules) {
    const name = module.androidLibrary
    const path = cmakeString(module.directory)
    sourceLines.push(`
add_library(${name} STATIC)
include("${path}/nitrogen/generated/android/${name}+autolinking.cmake")
target_include_directories(${name} PUBLIC "${path}/nitrogen/generated/shared/c++/include" "${path}/nitrogen/generated/android/c++/include" "${path}/nitrogen/generated/android/include" "${path}/cpp" "${path}/android/src/main/cpp/include")
target_link_libraries(${name} NitroUICore NitroUINetworking NitroUIRenderer NitroUINavigation)
file(GLOB_RECURSE ${name}_SOURCES CONFIGURE_DEPENDS "${path}/cpp/*.cpp" "${path}/android/src/main/cpp/*.cpp")
if(${name}_SOURCES)
  target_sources(${name} PRIVATE \${${name}_SOURCES})
endif()
include("${path}/android/nitro-ui.cmake" OPTIONAL)
target_link_libraries(NitroUIRuntime PRIVATE ${name})
`.trim())
    includes.push(`#include <${name}/private/${name}OnLoad.hpp>`)
    registrations.push(`  margelo::nitro::${module.namespace}::registerAllNatives();`)
  }
  const configurationPath = join(directory, 'config.cmake')
  const configurationContents = configuration.join('\n')
  await writeChanged(configurationPath, `${configurationContents}\n`)
  const modulesPath = join(directory, 'modules.cmake')
  const moduleContents = sourceLines.join('\n')
  await writeChanged(modulesPath, `${moduleContents}\n`)
  const registration = `
#include "NitroUIAppOnLoad.hpp"
${includes.join('\n')}

void nitroUIRegisterAppNatives() {
${registrations.join('\n')}
}
`.trim()
  const sourcePath = join(directory, 'NitroUIAppOnLoad.cpp')
  await writeChanged(sourcePath, `${registration}\n`)
  const headerPath = join(directory, 'NitroUIAppOnLoad.hpp')
  const header = `
#pragma once
void nitroUIRegisterAppNatives();
`.trim()
  await writeChanged(headerPath, `${header}\n`)
}
