import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { run } from '../run'

type Device = { name: string; udid: string; state: string }
export type IOSProject = { project: string; scheme: string }
export type IOSBuild = { udid: string; app: string }

function isDevice(value: unknown): value is Device {
  return value != null && typeof value === 'object' &&
    'name' in value && typeof value.name === 'string' &&
    'udid' in value && typeof value.udid === 'string' &&
    'state' in value && typeof value.state === 'string'
}

function derivedDataPath(root: string) {
  return join(root, '.nitro', 'ios')
}

function appPath(root: string, scheme: string) {
  return join(derivedDataPath(root), 'Build', 'Products', 'Debug-iphonesimulator', `${scheme}.app`)
}

/** Returns the booted iPhone simulator, or boots the first available one. */
async function bootIPhone(signal: AbortSignal) {
  const response: unknown = JSON.parse(await run(['xcrun', 'simctl', 'list', 'devices', 'available', '--json'], { signal }))
  if (response == null || typeof response !== 'object' || !('devices' in response) ||
      response.devices == null || typeof response.devices !== 'object' || Array.isArray(response.devices)) {
    throw new Error('Could not read available iOS simulators.')
  }
  const iphones = Object.values(response.devices).flatMap((devices) =>
    Array.isArray(devices) ? devices.filter(isDevice) : [],
  ).filter((device) => device.name.startsWith('iPhone'))
  const device = iphones.find((device) => device.state === 'Booted') ?? iphones[0]
  if (device == null) throw new Error('Install an iPhone simulator in Xcode first.')

  if (device.state !== 'Booted') {
    // A cold boot can take a while, and nothing else shows until it finishes.
    console.log(`Booting ${device.name}…`)
    await run(['xcrun', 'simctl', 'boot', device.udid], { signal })
  }
  await run(['xcrun', 'simctl', 'bootstatus', device.udid, '-b'], { signal })
  return device
}

/** Builds the Debug app for a booted iPhone simulator. */
export async function buildIOS(root: string, ios: IOSProject, signal: AbortSignal): Promise<IOSBuild> {
  const { project, scheme } = ios
  const device = await bootIPhone(signal)
  console.log(`Building for ${device.name}…`)
  await run([
    'xcrun', 'xcodebuild', '-quiet', '-project', project, '-scheme', scheme,
    '-configuration', 'Debug', '-destination', `id=${device.udid}`,
    '-derivedDataPath', derivedDataPath(root), 'build',
  ], { signal })
  return { udid: device.udid, app: appPath(root, scheme) }
}

/** Returns the last Debug build for a booted iPhone simulator without building. */
export async function lastIOSBuild(root: string, ios: IOSProject, signal: AbortSignal): Promise<IOSBuild> {
  const app = appPath(root, ios.scheme)
  if (existsSync(app) === false) throw new Error('No iOS build yet. Press i to build and open the app first.')
  const device = await bootIPhone(signal)
  return { udid: device.udid, app }
}
