import { join } from 'node:path'
import { run } from '../run'

export function buildAndOpenAndroid(root: string, signal: AbortSignal) {
  return startAndroid(root, signal, true)
}

/** Launches the installed app without building or reinstalling it. */
export function openAndroid(root: string, signal: AbortSignal) {
  return startAndroid(root, signal, false)
}

async function startAndroid(root: string, signal: AbortSignal, build: boolean) {
  const adb = Bun.which('adb')
  if (adb == null) throw new Error('Add the Android SDK platform-tools directory to PATH so the dev server can run adb.')
  // After its header, `adb devices` prints one "<serial>\t<state>" line per device.
  const devices = (await run([adb, 'devices'], { signal })).split('\n').slice(1)
    .map((line) => line.trim().split('\t'))
    .filter(([, state]) => state === 'device')
  const [device] = devices
  const serial = device?.[0]
  if (serial == null) throw new Error('Connect an Android device or start an emulator first.')
  const model = (await run([adb, '-s', serial, 'shell', 'getprop', 'ro.product.model'], { signal })).trim()

  console.log(build ? `Building for ${model}…` : `Opening on ${model}…`)
  // The CLI's Android build installs and opens the app.
  const command = [join(root, 'node_modules', '.bin', 'nitro-ui'), 'android', '--device', serial]
  if (build === false) command.push('--launch-only')
  await run(command, { signal, cwd: root })
  console.log('Android app running.')
}
