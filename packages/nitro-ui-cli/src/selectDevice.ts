import prompts from 'prompts'
import { z } from 'zod'
import { deviceOutput, findAdb } from './buildAndroid'

type Choice = { title: string; value: string }

const simulatorsSchema = z.object({
  devices: z.record(z.string(), z.array(z.object({ udid: z.string(), name: z.string() }))),
})

const phonesSchema = z.object({
  result: z.object({
    devices: z.array(z.object({
      // A phone that Xcode hasn't prepared for development yet has no reality.
      hardwareProperties: z.object({ udid: z.string(), platform: z.string(), reality: z.string().optional() }),
      deviceProperties: z.object({ name: z.string(), osVersionNumber: z.string() }),
      // Phones that aren't connected have no transport.
      connectionProperties: z.object({ transportType: z.string().optional() }),
    })),
  }),
})

async function select(choices: Choice[], missing: string) {
  if (choices.length === 0) throw new Error(missing)
  const answer: { device?: string } = await prompts({ type: 'select', name: 'device', message: 'Select a device', choices: choices })
  // Pressing Escape or Ctrl+C leaves the answer out.
  if (answer.device === undefined) throw new Error('No device selected.')
  return answer.device
}

/** Asks which connected iPhone or booted simulator to use, and returns its UDID. */
export async function selectIOSDevice(root: string): Promise<string> {
  const phones = phonesSchema.parse(JSON.parse(await deviceOutput(['xcrun', 'devicectl', 'list', 'devices', '--quiet', '--json-output', '-'], root)))
  const simulators = simulatorsSchema.parse(JSON.parse(await deviceOutput(['xcrun', 'simctl', 'list', 'devices', 'booted', '--json'], root)))
  const choices = [
    ...phones.result.devices
      .filter((device) => device.hardwareProperties.reality === 'physical' && device.hardwareProperties.platform === 'iOS' && device.connectionProperties.transportType !== undefined)
      .map((device) => ({ title: `${device.deviceProperties.name} (iOS ${device.deviceProperties.osVersionNumber})`, value: device.hardwareProperties.udid })),
    ...Object.entries(simulators.devices)
      .filter(([runtime]) => runtime.includes('SimRuntime.iOS-'))
      .flatMap(([, devices]) => devices)
      .map((device) => ({ title: `${device.name} (simulator)`, value: device.udid })),
  ]
  return select(choices, 'No iPhone is connected and no simulator is booted. Connect an iPhone or boot a simulator, then run this again.')
}

/** Asks which connected Android device or running emulator to use, and returns its adb serial. */
export async function selectAndroidDevice(root: string): Promise<string> {
  const adb = findAdb()
  const output = await deviceOutput([adb, 'devices'], root)
  const serials = output.split(/\r?\n/).slice(1).flatMap((line) => {
    const [serial, state] = line.trim().split(/\s+/)
    return serial !== undefined && state === 'device' ? [serial] : []
  })
  const choices = await Promise.all(serials.map(async (serial) => {
    const model = await deviceOutput([adb, '-s', serial, 'shell', 'getprop', 'ro.product.model'], root)
    return { title: `${model} (${serial})`, value: serial }
  }))
  return select(choices, 'No Android device is connected and no emulator is running. Connect a device or start an emulator, then run this again.')
}
