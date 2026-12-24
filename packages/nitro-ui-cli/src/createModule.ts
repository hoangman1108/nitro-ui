import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { packageDirectory } from './packageDirectory'
import { run } from './run'

const appManifestSchema = z.object({
  dependencies: z.record(z.string(), z.string()).default({}),
  workspaces: z.array(z.string()).default([]),
}).passthrough()
const versionSchema = z.object({ version: z.string() })
export const reservedNamespaces = new Set([
  'alignas', 'alignof', 'and', 'as', 'asm', 'associatedtype', 'auto', 'bitand', 'bitor', 'bool', 'break', 'case',
  'catch', 'char', 'class', 'compl', 'concept', 'const', 'consteval', 'constexpr', 'constinit', 'continue',
  'decltype', 'default', 'defer', 'deinit', 'delete', 'do', 'double', 'else', 'enum', 'explicit', 'export',
  'extension', 'extern', 'fallthrough', 'false', 'fileprivate', 'float', 'for', 'friend', 'fun', 'func', 'goto',
  'guard', 'if', 'import', 'in', 'init', 'inline', 'inout', 'int', 'interface', 'internal', 'is', 'let', 'linux',
  'long', 'mutable', 'namespace', 'new', 'nil', 'noexcept', 'not', 'null', 'nullptr', 'object', 'operator', 'or',
  'package', 'precedencegroup', 'private', 'protected', 'protocol', 'public', 'register', 'repeat', 'requires',
  'rethrows', 'return', 'self', 'short', 'signed', 'sizeof', 'static', 'struct', 'subscript', 'super', 'switch',
  'template', 'this', 'throw', 'throws', 'true', 'try', 'typealias', 'typedef', 'typeid', 'typename', 'typeof',
  'union', 'unix', 'unsigned', 'using', 'val', 'var', 'virtual', 'void', 'volatile', 'when', 'where', 'while', 'xor',
])

export async function createModule(root: string, name: string, install: boolean): Promise<void> {
  const nameSchema = z.string().regex(/^[A-Z][A-Za-z0-9]*$/, 'Use a module name starting with an uppercase letter, containing letters and numbers.')
  nameSchema.parse(name)
  if (name.startsWith('NitroUI') || name.startsWith('NitroModules')) throw new Error('Choose a module name distinct from the framework.')
  if (reservedNamespaces.has(name.toLowerCase())) throw new Error(`${name} becomes the namespace "${name.toLowerCase()}", a reserved word or macro in C++, Swift or Kotlin. Choose another module name.`)
  const appManifestPath = join(root, 'package.json')
  const appContents: unknown = await Bun.file(appManifestPath).json()
  const appManifest = appManifestSchema.parse(appContents)
  const lowercaseName = name.toLowerCase()
  const packageName = `app-${lowercaseName}`
  if (appManifest.dependencies[packageName] !== undefined) throw new Error(`${packageName} is already a dependency.`)
  const directory = join(root, 'Modules', name)
  const modulesDirectory = join(root, 'Modules')
  await mkdir(modulesDirectory, { recursive: true })
  await mkdir(directory)
  const frameworkDirectory = resolve(import.meta.dir, '..')
  const nitroCore = packageDirectory('nitro-core', frameworkDirectory)
  const nitroManifestPath = join(nitroCore, 'package.json')
  const nitroContents: unknown = await Bun.file(nitroManifestPath).json()
  const nitroManifest = versionSchema.parse(nitroContents)
  const manifest = {
    name: packageName,
    version: '0.0.0',
    private: true,
    type: 'module',
    exports: { '.': './src/index.ts' },
    imports: { '#nitro/*': './nitrogen/generated/shared/javascript/*.cjs' },
    dependencies: { 'nitro-core': nitroManifest.version },
  }
  const config = {
    environment: 'bare',
    cxxNamespace: ['app', lowercaseName],
    apple: { moduleName: name },
    android: { namespace: ['app', lowercaseName], cxxLibName: name },
    ignorePaths: ['**/node_modules', '**/.build', '**/.swiftpm'],
  }
  const spec = `
import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/${name}'

@iOS({ language: 'swift', implementation: { className: 'Hybrid${name}' } })
@Android({ language: 'kotlin', implementation: { className: 'Hybrid${name}' } })
export declare class ${name} extends HybridObject {
  public constructor()
  getMessage(): string
}
`.trim()
  const swift = `
internal import NitroModules

final class Hybrid${name}: Hybrid${name}Spec {
  func getMessage() throws -> String {
    return "Hello from ${name}"
  }
}
`.trim()
  const templatePath = join(frameworkDirectory, 'templates/module/Package.swift')
  const kotlin = `
package com.margelo.nitro.app.${lowercaseName}

class Hybrid${name} : Hybrid${name}Spec() {
  override fun getMessage(): String = "Hello from ${name}"

  companion object : Hybrid${name}Spec.Companion {
    override fun constructor() = Hybrid${name}()
  }
}
`.trim()
  const template = await readFile(templatePath, 'utf8')
  const swiftManifest = template.replaceAll('__NAME__', name)
  const manifestContents = JSON.stringify(manifest, undefined, 2)
  const configContents = JSON.stringify(config, undefined, 2)
  const files = [
    { path: 'package.json', contents: manifestContents },
    { path: 'nitro.json', contents: configContents },
    { path: 'Package.swift', contents: swiftManifest },
    { path: `src/${name}.nitro.ts`, contents: spec },
    { path: 'src/index.ts', contents: `export { ${name} } from './${name}.nitro'` },
    { path: `ios/Hybrid${name}.swift`, contents: swift },
    { path: `android/src/main/java/com/margelo/nitro/app/${lowercaseName}/Hybrid${name}.kt`, contents: kotlin },
    { path: '.gitignore', contents: 'nitrogen/generated/\n.build/\n.swiftpm/' },
  ]
  const sourceDirectory = join(directory, 'src')
  const iosDirectory = join(directory, 'ios')
  await mkdir(sourceDirectory)
  await mkdir(iosDirectory)
  for (const file of files) {
    const path = join(directory, file.path)
    const parent = resolve(path, '..')
    await mkdir(parent, { recursive: true })
    await writeFile(path, `${file.contents}\n`)
  }
  if (appManifest.workspaces.includes('Modules/*') === false) appManifest.workspaces.push('Modules/*')
  appManifest.dependencies[packageName] = 'workspace:*'
  const contents = JSON.stringify(appManifest, undefined, 2)
  await writeFile(appManifestPath, `${contents}\n`)
  if (install) await run([process.execPath, 'install'], root)
  console.log(`Created Modules/${name}. Import { ${name} } from '${packageName}'.${install ? '' : ' Run bun install to link it and generate its bindings.'}`)
}
