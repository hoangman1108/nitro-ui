import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import type { OutputBundle, Plugin } from 'rolldown'
import type { ImageAsset } from './ImageAsset'
import type { NativeAsset } from './NativeAsset'
import { isImageAsset, readImageAsset } from './readImageAsset'
import { type AndroidResource, writeAndroidAssets, writeAndroidResources, writeAssetCatalog } from './writeAssets'

/** Assets the dev server sends to the app instead of packaging them. */
export interface DevServerAssets {
  /** Filled with every imported bitmap family, keyed by name, for the dev server's `/assets/<name>`. */
  images: Map<string, Extract<ImageAsset, { kind: 'bitmap' }>>
  /** Filled with every imported font, keyed by name, for the dev server's `/assets/<name>`. */
  fonts: Map<string, Extract<NativeAsset, { kind: 'font' }>>
}

/** Packages the images and fonts retained in the JavaScript bundle, or sends them from a dev server. */
export function nativeAssets(
  entry: string,
  options: {
    assetCatalog?: string
    androidAssetsDirectory?: string
    devServer?: DevServerAssets
    otaAssets?: NativeAsset[]
    onAssets?: (assets: ReadonlyArray<NativeAsset>) => void
  },
): Plugin {
  const { assetCatalog, androidAssetsDirectory, devServer, onAssets } = options
  if (assetCatalog !== undefined && androidAssetsDirectory !== undefined) {
    throw new Error('Select one native asset output: --asset-catalog or --android-assets-dir.')
  }
  if (options.otaAssets !== undefined && (assetCatalog !== undefined || androidAssetsDirectory !== undefined)) {
    throw new Error('An OTA build cannot write native assets.')
  }
  const assets = new Map<string, NativeAsset>()
  const prefix = '\0nitro-asset:'
  const namePrefix = '\0nitro-image-name:'
  const nameModule = 'nitro:asset-name'
  const templateUrl = new URL('./runtime/imageAsset.ts', import.meta.url)
  const templatePath = fileURLToPath(templateUrl)
  const devTemplateUrl = new URL('./runtime/devImageAsset.ts', import.meta.url)
  const devTemplatePath = fileURLToPath(devTemplateUrl)
  const devFontTemplateUrl = new URL('./runtime/devFontAsset.ts', import.meta.url)
  const devFontTemplatePath = fileURLToPath(devFontTemplateUrl)
  const entryPath = resolve(entry)
  let template: Promise<string> | undefined
  let devTemplate: Promise<string> | undefined
  let devFontTemplate: Promise<string> | undefined

  return {
    name: 'native-assets',
    resolveId(source, importer) {
      if (source.startsWith(prefix) || source.startsWith(namePrefix)) return source
      if (importer !== undefined && assets.has(importer)) {
        if (source === nameModule) {
          const name = importer.slice(prefix.length)
          return `${namePrefix}${name}`
        }
        // Apps depend on the renderer, but only the bundler depends on nitro-ui-dev.
        const importerPath = source.startsWith('.') || source === 'nitro-ui-dev' ? templatePath : entryPath
        return this.resolve(source, importerPath)
      }
      return null
    },
    async load(id) {
      if (id.startsWith(namePrefix)) {
        const name = id.slice(namePrefix.length)
        return assetNameModule(name)
      }
      const importedAsset = assets.get(id)
      if (importedAsset !== undefined) {
        if (importedAsset.kind === 'font') {
          if (devServer === undefined) return assetNameModule(importedAsset.name)
          devServer.fonts.set(importedAsset.name, importedAsset)
          this.addWatchFile(devFontTemplatePath)
          if (devFontTemplate === undefined) devFontTemplate = readFile(devFontTemplatePath, 'utf8')
          const code = await devFontTemplate
          return { code: code, moduleType: 'ts' }
        }
        // Debug apps still load SVGs from the native resources the app build packages.
        if (devServer !== undefined && importedAsset.kind === 'bitmap') {
          devServer.images.set(importedAsset.name, importedAsset)
          this.addWatchFile(devTemplatePath)
          if (devTemplate === undefined) devTemplate = readFile(devTemplatePath, 'utf8')
          const code = await devTemplate
          return { code: code, moduleType: 'ts', moduleSideEffects: false }
        }
        this.addWatchFile(templatePath)
        if (template === undefined) template = readFile(templatePath, 'utf8')
        const code = await template
        return { code: code, moduleType: 'ts', moduleSideEffects: false }
      }

      const extension = extname(id)
      const suffix = extension.slice(1)
      const format = suffix.toLowerCase()
      let asset: NativeAsset
      if (format === 'ttf' || format === 'otf') {
        this.addWatchFile(id)
        const data = await readFile(id)
        const hash = createHash('sha256')
        hash.update(format)
        hash.update(data)
        const digest = hash.digest('hex')
        asset = { kind: 'font', name: `nitro_font_${digest}`, format: format, data: data }
      } else if (isImageAsset(id)) {
        asset = await readImageAsset(id, path => this.addWatchFile(path))
      } else {
        return null
      }
      const moduleId = `${prefix}${asset.name}`
      assets.set(moduleId, asset)

      const serializedModuleId = JSON.stringify(moduleId)
      const code = `
export { default } from ${serializedModuleId};
`.trim()
      return { code: code, moduleSideEffects: false }
    },
    async generateBundle(_options, bundle) {
      // The dev server sends the assets, so there is nothing to package.
      if (devServer !== undefined) return
      const includedAssets = new Set<NativeAsset>()
      const outputs = Object.values(bundle)
      for (const output of outputs) {
        if (output.type !== 'chunk') continue
        const modules = Object.entries(output.modules)
        for (const [id, module] of modules) {
          if (module.renderedLength === 0) continue
          const asset = assets.get(id)
          if (asset !== undefined) includedAssets.add(asset)
        }
      }

      if (options.otaAssets !== undefined) {
        for (const asset of includedAssets) options.otaAssets.push(asset)
        return
      }
      if (onAssets !== undefined) {
        const retained = Array.from(includedAssets)
        onAssets(retained)
      }

      if (androidAssetsDirectory !== undefined) {
        await writeAndroidAssets(androidAssetsDirectory, includedAssets)
        return
      }

      if (assetCatalog === undefined) {
        if (includedAssets.size > 0) {
          this.error('Image and font imports require --asset-catalog or --android-assets-dir. Rebuild the app to package its native assets.')
        }
        return
      }

      await writeAssetCatalog(assetCatalog, includedAssets)
    },
  }
}

/**
 * Adds the files app plugins emit under `android/res/` to the Android assets folder after `native-assets` has replaced it,
 * and removes them from the output, so they aren't written next to the bundle.
 * Builds that don't write Android native assets ignore them, like the iOS app and `nitro-ui bundle` without `--android-assets-dir`.
 */
export function androidResources(androidAssetsDirectory: string | undefined): Plugin {
  return {
    name: 'android-resources',
    generateBundle: {
      // Runs after every app plugin's hooks, including those ordered `post`, so it sees each emitted file.
      order: 'post',
      async handler(_options, bundle) {
        const resources = takeAndroidResources(bundle, message => this.error(message))
        if (androidAssetsDirectory !== undefined) await writeAndroidResources(androidAssetsDirectory, resources)
      },
    },
  }
}

const androidResourcePrefix = 'android/res/'
// The folders the Android app build copies into `res/`, which can't have subfolders, and a file name aapt accepts.
const androidResourcePath = /^android\/res\/(drawable-[\w+]+(?:-[\w+]+)*|font)\/([a-z][a-z0-9_]*)((?:\.9)?\.[a-z]+)$/
const drawableExtensions = new Set(['.xml', '.png', '.9.png', '.jpg', '.jpeg', '.gif', '.webp'])
const fontExtensions = new Set(['.xml', '.ttf', '.ttc', '.otf'])
// The Android Gradle plugin rejects resource names that are Java keywords or literals.
const reservedNames = new Set([
  'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum',
  'extends', 'false', 'final', 'finally', 'float', 'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int', 'interface', 'long', 'native',
  'new', 'null', 'package', 'private', 'protected', 'public', 'return', 'short', 'static', 'strictfp', 'super', 'switch', 'synchronized', 'this',
  'throw', 'throws', 'transient', 'true', 'try', 'void', 'volatile', 'while',
])

function takeAndroidResources(bundle: OutputBundle, error: (message: string) => never): AndroidResource[] {
  const resources: AndroidResource[] = []
  const names = new Map<string, string>()
  for (const [fileName, output] of Object.entries(bundle)) {
    if (output.type !== 'asset' || !fileName.startsWith(androidResourcePrefix)) continue
    const match = androidResourcePath.exec(fileName)
    const [, folder, name, extension] = match ?? []
    const extensions = folder === 'font' ? fontExtensions : drawableExtensions
    if (folder === undefined || name === undefined || extension === undefined || !extensions.has(extension)) {
      const hint = fileName.startsWith('android/res/drawable/') ? ' Use drawable-anydpi or drawable-nodpi for a drawable without a density.' : ''
      error(`Can't add ${fileName} to the Android app. Emit Android resources as android/res/drawable-<qualifiers>/<name>.<xml|png|9.png|jpg|jpeg|gif|webp> or android/res/font/<name>.<xml|ttf|ttc|otf>, where <name> has only lowercase letters, digits and underscores and starts with a letter.${hint}`)
    }
    if (reservedNames.has(name)) error(`Can't add ${fileName} to the Android app. ${name} is a Java keyword, which Android doesn't allow as a resource name.`)
    if (name.startsWith('nitro_')) error(`Can't add ${fileName} to the Android app. NitroUI uses resource names that start with nitro_ for imported images and fonts.`)
    // Folder names are case-insensitive on macOS and Windows.
    const key = `${folder.toLowerCase()}/${name}`
    const existing = names.get(key)
    if (existing !== undefined) error(`Can't add both ${existing} and ${fileName} to the Android app. They are the same resource.`)
    names.set(key, fileName)
    resources.push({ path: fileName.slice(androidResourcePrefix.length), source: output.source })
    delete bundle[fileName]
  }
  return resources
}

function assetNameModule(name: string) {
  const serializedName = JSON.stringify(name)
  const code = `
export default ${serializedName};
`.trim()
  return { code: code, moduleSideEffects: false }
}
