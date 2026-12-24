import type { InputOptions } from 'rolldown'
import type { BundleMode, BundleOptions } from './bundle'
import { envDefines } from './env'
import { inlinePlatform } from './inlinePlatform'
import { missingCrypto } from './missingCrypto'
import type { NativeAsset } from './NativeAsset'
import { androidResources, nativeAssets } from './nativeAssets'
import { optimizeNitroReexports } from './optimizeNitroReexports'
import { appPlugins } from './plugins'
import { publicEnvWrites } from './publicEnvWrites'
import { reactCompiler } from './reactCompiler'
import { removeRuntimeImports } from './removeRuntimeImports'
import { resolveOptions } from './resolveOptions'
import { shareMemoCache } from './shareMemoCache'
import { widgetNetworking } from './widgetNetworking'

// Selects React's development or production build.
function define(mode: BundleMode) {
  return {
    __DEV__: mode === 'development' ? 'true' : 'false',
    'process.env.NODE_ENV': JSON.stringify(mode),
  }
}

/**
 * The dev server emits ESM, where Rolldown keeps `import.meta` as valid syntax.
 * Hermes evaluates that bundle as a script and rejects the syntax, so it has to be replaced here.
 */
export const devServerDefine = {
  ...define('development'),
  // Rolldown rewrites this for Fast Refresh. Mapping it to itself keeps the next entry from replacing it first.
  'import.meta.hot': 'import.meta.hot',
  // The value Rolldown gives it in the IIFE Release bundle.
  'import.meta': '{}',
}

export interface BuildOptions extends BundleOptions {
  /** OTA builds collect assets for the release's content-addressed object directory. */
  otaAssets?: NativeAsset[]
}

/** `appEnvironment: false` leaves out the app's `.env` values, for framework bundles such as the dev client. */
export function buildOptions(entry: string, options: BuildOptions, appEnvironment = true): InputOptions {
  const mode = options.mode ?? 'development'
  const development = mode === 'development'
  const assets = nativeAssets(entry, {
    assetCatalog: options.assetCatalog,
    androidAssetsDirectory: options.androidAssetsDirectory,
    onAssets: options.onAssets,
    otaAssets: options.otaAssets,
  })
  const resources = androidResources(options.androidAssetsDirectory)
  const plugins = options.platform === undefined ? [assets, resources, optimizeNitroReexports()] : [inlinePlatform(options.platform), assets, resources, optimizeNitroReexports()]
  const compiler = options.reactCompiler === false ? [] : [reactCompiler({ development: development })]
  const networking = options.target === 'widget' ? [widgetNetworking()] : []
  return {
    input: entry,
    plugins: [appPlugins(options.appPlugins, options.platform, mode, options.target), missingCrypto(options.appPlugins?.root ?? process.cwd()), ...(appEnvironment ? [publicEnvWrites()] : []), ...networking, ...plugins, ...compiler, shareMemoCache(), removeRuntimeImports()],
    platform: 'neutral',
    resolve: resolveOptions(options.platform),
    transform: {
      // Also inlines the app's public environment.
      define: { ...(appEnvironment ? envDefines(entry, mode, options.envFile) : {}), ...define(mode) },
      jsx: { runtime: 'automatic', development: development, importSource: options.jsxImportSource },
    },
    onLog(level, log, handler) {
      // Rolldown would otherwise turn it into a missing global at runtime.
      handler(log.code === 'UNRESOLVED_IMPORT' ? 'error' : level, log)
    },
  }
}
