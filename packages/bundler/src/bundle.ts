import { resolve } from 'node:path'
import { build, type InputOptions } from 'rolldown'
import type { BundlePlatform } from './inlinePlatform'
import { buildOptions } from './buildOptions'
import type { NativeAsset } from './NativeAsset'
import type { AppPlugins } from './plugins'

export type { AppPlugins, BundlerPluginContext, BundlerPluginFactory, PluginEntry } from './plugins'

export type BundleTarget = 'app' | 'widget'
export type BundleMode = 'development' | 'production'

/** Controls a {@linkcode bundle} build and its generated native resources. */
export interface BundleOptions {
  /** Whether the bundle runs in the app or a widget extension. Defaults to app. */
  target?: BundleTarget
  /** Selects React's build. Defaults to development. */
  mode?: BundleMode
  /** Output directory for the generated .xcassets catalog. Replaced on each build. */
  assetCatalog?: string
  /** Generated Android inputs for native resource packaging. Replaced on each build. */
  androidAssetsDirectory?: string
  /** Keeps only this platform's values from `Platform.select` calls. */
  platform?: BundlePlatform
  /** Runs the React Compiler on the app's own code. Defaults to true. */
  reactCompiler?: boolean
  /** The app's own bundler plugins, which run before NitroUI's. */
  appPlugins?: AppPlugins
  /** Compiles JSX with this package's automatic runtime instead of React's, for example `nitro-ui-widgets`. */
  jsxImportSource?: string
  /** Reads the public environment from this file instead of the `.env` files in the app root. */
  envFile?: string
  /** Receives every image and font retained in the bundle (used for OTA manifests). */
  onAssets?: (assets: ReadonlyArray<NativeAsset>) => void
}

// The dev server sends this before the app bundle.
export function bundleDevClient(file?: string) {
  // The dev client is framework code, so the app's `.env` values stay out of it.
  return buildBundle(buildOptions(resolve(import.meta.dir, 'client/index.ts'), {}, false), file)
}

export function bundle(entry: string, file?: string, options: BundleOptions = {}) {
  return buildBundle(buildOptions(entry, options), file)
}

function buildBundle(input: InputOptions, file: string | undefined) {
  return build({
    ...input,
    write: Boolean(file),
    output: {
      file,
      format: 'iife',
      name: 'NitroExample',
    },
  })
}
