import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { readAppConfig } from './appConfig'
import { xcconfigEnvSettings } from './env'
import { writeChanged } from './files'
import { appGroupSettings, urlSchemeSettings } from './iosWidgetsProject'

/** The base build settings of the app's Xcode targets, relative to the app root. */
export const xcodeSettingsFile = '.nitro/NitroUI.xcconfig'

/** Records which environment settings Xcode read, so build phases can tell whether the `.env` files changed since. */
const fingerprintSetting = 'NITRO_ENV_FINGERPRINT'

function environmentSettings(root: string, envFile: string | undefined): { settings: string[]; fingerprint: string } {
  const settings = xcconfigEnvSettings(root, envFile)
  const fingerprint = createHash('sha256').update(settings.join('\n')).digest('hex').slice(0, 16)
  return { settings: settings, fingerprint: fingerprint }
}

async function writeXcodeSettingsFile(root: string, environment: { settings: string[]; fingerprint: string }): Promise<void> {
  const config = await readAppConfig(root)
  const settings = [
    `NITRO_PROJECT_ROOT = ${root}`,
    `NITRO_CLI_PATH = ${resolve(import.meta.dir, 'cli.ts')}`,
    `NITRO_BUN_BINARY = ${process.execPath}`,
    ...appGroupSettings(config),
    ...urlSchemeSettings(config),
    ...environment.settings,
    `${fingerprintSetting} = ${environment.fingerprint}`,
  ]
  await writeChanged(join(root, xcodeSettingsFile), `${settings.join('\n')}\n`)
}

/** Writes {@linkcode xcodeSettingsFile}: where Bun and the CLI are, the App Group and URL scheme, and the app's public environment. */
export async function writeXcodeSettings(root: string, envFile: string | undefined): Promise<void> {
  await writeXcodeSettingsFile(root, environmentSettings(root, envFile))
}

/** The env file that `prepare` selected. Xcode gives build phases the build settings as environment variables. */
export function xcodeEnvFile(environment: Record<string, string | undefined>): string | undefined {
  const selected = environment.NITRO_ENV_FILE
  if (selected === undefined || selected === '') return undefined
  return selected
}

/**
 * Keeps the build settings in step with the `.env` files in builds that Xcode starts. Xcode reads the settings before
 * it runs any build phase, so when the files changed since `prepare`, this updates the settings and fails the build
 * instead of shipping native code and JavaScript with different values. The next build reads the new settings.
 */
export async function updateXcodeSettings(root: string, envFile: string | undefined, environment: Record<string, string | undefined>): Promise<void> {
  const used = environment[fingerprintSetting]
  // Targets that do not use NitroUI.xcconfig have no environment build settings to update.
  if (used === undefined) return
  const current = environmentSettings(root, envFile)
  if (current.fingerprint === used) return
  await writeXcodeSettingsFile(root, current)
  throw new Error('The .env files changed after Xcode read the build settings. NitroUI updated them, so build again for native code to get the new values too.')
}
