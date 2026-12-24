import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { devServerPort } from '../config'
import { run } from '../run'
import type { IOSBuild } from './build'

/** Installs a built app on its simulator. */
export async function installIOS({ udid, app }: IOSBuild, signal: AbortSignal) {
  await run(['xcrun', 'simctl', 'install', udid, app], { signal })
}

/** Launches an installed app. */
export async function openIOS({ udid, app }: IOSBuild, signal: AbortSignal) {
  const bundleId = (await run(['plutil', '-extract', 'CFBundleIdentifier', 'raw', '-o', '-', join(app, 'Info.plist')], { signal })).trim()
  await run(['xcrun', 'simctl', 'get_app_container', udid, bundleId, 'data'], { signal }).catch((error: unknown) => {
    // simctl reports "No such file or directory" when the app isn't installed on this simulator.
    if (error instanceof Error && error.message.includes('No such file or directory')) {
      throw new Error('The app isn\'t installed on this simulator. Press i to build and install it.')
    }
    throw error
  })
  await run([
    'xcrun', 'simctl', 'launch', '--terminate-running-process', udid, bundleId,
    // The dev launcher opens this server instead of showing its list.
    '-NitroUIDevServerURL', `http://localhost:${devServerPort}`,
  ], { signal })
  const developer = (await run(['xcode-select', '-p'], { signal })).trim()
  const deviceHub = resolve(developer, '../Applications/DeviceHub.app')
  const destination = existsSync(deviceHub)
    ? [deviceHub, `devices:///manage/select?id=${udid}`]
    : [join(developer, 'Applications/Simulator.app'), '--args', '-CurrentDeviceUDID', udid]
  await run(['open', '-a', ...destination], { signal })
  console.log('iOS app running.')
}
