import { join, resolve } from 'node:path'
import { devServerPort } from 'nitro-ui-bundler/internal'
import { z } from 'zod'
import { readAppConfig, type AppConfig } from './appConfig'
import { deviceOutput } from './buildAndroid'
import { prepare } from './prepare'
import { run } from './run'

const buildSettingsSchema = z.array(z.object({
  target: z.string(),
  buildSettings: z.object({
    PRODUCT_TYPE: z.string().optional(),
    PRODUCT_BUNDLE_IDENTIFIER: z.string().optional(),
    DEVELOPMENT_TEAM: z.string().optional(),
    TARGET_BUILD_DIR: z.string(),
    FULL_PRODUCT_NAME: z.string(),
  }),
}))

const devicesSchema = z.object({
  result: z.object({
    // A phone that Xcode hasn't prepared for development yet has no reality.
    devices: z.array(z.object({ hardwareProperties: z.object({ udid: z.string(), reality: z.string().optional() }) })),
  }),
})

/** A simulator, or an iPhone connected to the Mac. */
export type IOSDevice = { udid: string; physical: boolean }

/** A built app. */
export type IOSApp = { path: string; bundleIdentifier: string }

/** Any UDID that devicectl doesn't list, or lists as simulated, is a simulator, because devicectl doesn't list every simulator. */
export async function findIOSDevice(udid: string, root: string): Promise<IOSDevice> {
  const output = await deviceOutput(['xcrun', 'devicectl', 'list', 'devices', '--quiet', '--json-output', '-'], root)
  const { result } = devicesSchema.parse(JSON.parse(output))
  const physical = result.devices.some((device) => device.hardwareProperties.udid === udid && device.hardwareProperties.reality !== 'simulated')
  return { udid: udid, physical: physical }
}

/** The Mac's name on the local network, which an iPhone uses to reach servers on the Mac. */
export async function localHostName(root: string): Promise<string> {
  return `${await deviceOutput(['scutil', '--get', 'LocalHostName'], root)}.local`
}

/**
 * Builds the app for a simulator or an iPhone, or with `build: false` only locates the last build, and returns its bundle.
 */
export async function buildIOSApp(options: { root: string; release: boolean; device: IOSDevice; build: boolean; envFile: string | undefined }): Promise<IOSApp> {
  const { root, release, device, build, envFile } = options
  if (build) await prepare(root, false, envFile)
  const config = await readAppConfig(root)
  const destination = device.physical ? `platform=iOS,id=${device.udid}` : `platform=iOS Simulator,id=${device.udid}`
  const arguments_ = xcodebuildArguments(root, config, release, destination)
  const query = Bun.spawn([...arguments_, '-showBuildSettings', '-json', '-quiet'], { cwd: root, stdout: 'pipe', stderr: 'inherit' })
  const response = new Response(query.stdout)
  const contents = await response.text()
  const code = await query.exited
  if (code !== 0) throw new Error('Could not read the app build settings from Xcode.')
  const settings = buildSettingsSchema.parse(JSON.parse(contents))
  const apps = settings.filter((item) => {
    return item.buildSettings.PRODUCT_TYPE === 'com.apple.product-type.application' &&
      (config.ios.target === undefined || item.target === config.ios.target)
  })
  const [app] = apps
  if (apps.length !== 1 || app === undefined) throw new Error('Set ios.target in app.json to select the application target to launch.')
  if (device.physical && app.buildSettings.DEVELOPMENT_TEAM === undefined) {
    throw new Error(`Building for an iPhone needs a development team. Open ${config.ios.project} in Xcode, select the ${app.target} target, and choose a team under Signing & Capabilities.`)
  }
  // Xcode creates the signing profile and registers the iPhone with the team when they're missing.
  if (build) await run([...arguments_, ...(device.physical ? ['-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration'] : []), 'build'], root)
  const bundleIdentifier = app.buildSettings.PRODUCT_BUNDLE_IDENTIFIER
  if (bundleIdentifier === undefined) throw new Error('The application target has no PRODUCT_BUNDLE_IDENTIFIER.')
  const path = join(app.buildSettings.TARGET_BUILD_DIR, app.buildSettings.FULL_PRODUCT_NAME)
  if (await Bun.file(join(path, 'Info.plist')).exists() === false) throw new Error(`No build at ${path}. Build the app first.`)
  return { path: path, bundleIdentifier: bundleIdentifier }
}

function xcodebuildArguments(root: string, config: AppConfig, release: boolean, destination: string) {
  return [
    'xcodebuild', '-project', resolve(root, config.ios.project), '-scheme', config.ios.scheme,
    '-configuration', release ? 'Release' : 'Debug', '-destination', destination,
    '-derivedDataPath', join(root, '.nitro/build'),
  ]
}

export async function buildIOS(options: {
  root: string
  release: boolean
  device: string | undefined
  buildOnly: boolean
  envFile: string | undefined
}): Promise<void> {
  const { root, release, device, buildOnly, envFile } = options
  if (buildOnly === false && device === undefined) throw new Error('Specify --device <simulator or iPhone UDID>, or use --build-only.')
  if (device === undefined) {
    await prepare(root, false, envFile)
    const config = await readAppConfig(root)
    await run([...xcodebuildArguments(root, config, release, 'generic/platform=iOS Simulator'), 'build'], root)
    return
  }
  const target = await findIOSDevice(device, root)
  const app = await buildIOSApp({ root: root, release: release, device: target, build: true, envFile: envFile })
  if (buildOnly) return
  if (target.physical) {
    await run(['xcrun', 'devicectl', 'device', 'install', 'app', '--device', device, app.path], root)
    const launch = ['xcrun', 'devicectl', 'device', 'process', 'launch', '--device', device, app.bundleIdentifier]
    // The iPhone reaches the dev server through the Mac's name on the local network.
    if (release === false) launch.push('--', '-NitroUIDevServerURL', `http://${await localHostName(root)}:${devServerPort}`)
    await run(launch, root)
    return
  }
  await run(['xcrun', 'simctl', 'install', device, app.path], root)
  const launch = ['xcrun', 'simctl', 'launch', device, app.bundleIdentifier]
  // The dev launcher opens this server instead of showing its list. The simulator shares the Mac's localhost.
  if (release === false) launch.push('-NitroUIDevServerURL', `http://localhost:${devServerPort}`)
  await run(launch, root)
}
