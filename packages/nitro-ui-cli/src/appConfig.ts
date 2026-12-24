import { join } from 'node:path'
import { z } from 'zod'

export const appConfigSchema = z.object({
  name: z.string().regex(/^[A-Za-z][A-Za-z0-9]*$/),
  layoutEngine: z.string().min(1).optional(),
  /** Runs the React Compiler on the app's own code. Set to false to turn it off. */
  reactCompiler: z.boolean().default(true),
  entry: z.string().min(1).default('src/index.tsx'),
  bundler: z.object({
    plugins: z.array(z.union([z.string().min(1), z.tuple([z.string().min(1), z.unknown()])])).default([]),
  }).prefault({}),
  modules: z.array(z.string().min(1)).default(['Modules/*']),
  /**
   * The app's URL scheme, such as `myapp`, for deep links. `nitro-ui prepare` registers it in the iOS app's
   * Info.plist, and widget links can then use paths such as `/events/42`.
   */
  scheme: z.string().regex(/^[a-z][a-z0-9+.-]*$/, 'scheme must be lowercase, such as myapp.').optional(),
  /** The directory with the app's `*.widget.tsx` files. */
  widgets: z.string().min(1).default('widgets'),
  ios: z.object({
    project: z.string().min(1).default('ios/NitroUI.xcodeproj'),
    scheme: z.string().min(1).default('NitroUI'),
    target: z.string().min(1).optional(),
    /**
     * An App Group, such as `group.com.example.app`, that the app shares with its widget extension.
     * `nitro-ui prepare` adds it to each target's entitlements and Info.plist.
     */
    appGroup: z.string().regex(/^group(?:\.[A-Za-z0-9-]+)+$/, 'ios.appGroup must look like group.com.example.app.').optional(),
  }).prefault({}),
  android: z.object({
    project: z.string().min(1).default('android'),
    module: z.string().regex(/^[A-Za-z][A-Za-z0-9_:]*$/).default('app'),
    debugVariant: z.string().regex(/^[A-Za-z][A-Za-z0-9]*$/).default('debug'),
    releaseVariant: z.string().regex(/^[A-Za-z][A-Za-z0-9]*$/).default('release'),
  }).prefault({}),
  harness: z.object({
    /** Host processes that tests reach at `http://localhost:<port>`, such as a local HTTP test server. */
    servers: z.array(z.object({
      command: z.array(z.string().min(1)).min(1),
      port: z.number().int().min(1).max(65535),
    })).default([]),
  }).prefault({}),
  ota: z.object({
    /** Enables full-surface static framework compilation and OTA artifact generation on Release builds. */
    enabled: z.boolean().default(false),
    /**
     * The update channel each Release build reads, keyed by Xcode configuration or Android variant
     * name (case-insensitive), e.g. `{ "Release": "production", "Staging": "staging" }`.
     * `NITRO_OTA_CHANNEL` overrides it for one build. Builds without an entry read `production`.
     */
    channels: z.record(z.string(), z.string().min(1)).default({}),
  }).prefault({}),
})

export type AppConfig = z.infer<typeof appConfigSchema>

export async function readAppConfig(root: string): Promise<AppConfig> {
  const path = join(root, 'app.json')
  const contents: unknown = await Bun.file(path).json()
  return appConfigSchema.parse(contents)
}
