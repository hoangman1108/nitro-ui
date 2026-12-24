import { resolve } from 'node:path'
import { runHarness, type RunSummary } from 'nitro-ui-harness/host'
import { z } from 'zod'
import { readAppConfig } from './appConfig'
import { buildAndroidApp, deviceOutput, findAdb, launcherActivity } from './buildAndroid'
import { buildIOSApp, findIOSDevice, localHostName } from './buildIOS'

const platformSchema = z.enum(['ios', 'android'])
const millisecondsSchema = z.coerce.number().int().positive()

function parseOption<T>(schema: z.ZodType<T>, value: unknown, message: string): T {
  const result = schema.safeParse(value)
  if (result.success === false) throw new Error(message)
  return result.data
}
const simulatorsSchema = z.object({
  devices: z.record(z.string(), z.array(z.object({ udid: z.string(), name: z.string(), state: z.string() }))),
})

async function quiet(command: string[], root: string) {
  await deviceOutput(command, root)
}

// Selects the simulator named by --device, booting it if needed, or the booted one.
async function selectSimulator(requested: string | undefined, root: string) {
  const output = await deviceOutput(['xcrun', 'simctl', 'list', 'devices', 'available', '--json'], root)
  const contents: unknown = JSON.parse(output)
  const { devices } = simulatorsSchema.parse(contents)
  const simulators = Object.entries(devices)
    .filter(([runtime]) => runtime.includes('SimRuntime.iOS-'))
    .flatMap(([, runtimeDevices]) => runtimeDevices)
  if (requested !== undefined) {
    const matches = simulators.filter((device) => device.udid === requested || device.name === requested)
    const [device] = matches
    if (device === undefined) throw new Error(`No available simulator has the UDID or name ${requested}. Run xcrun simctl list devices to see them.`)
    if (matches.length > 1) throw new Error(`Several simulators are named ${requested}. Pass a UDID instead.`)
    if (device.state !== 'Booted') {
      console.log(`Booting ${device.name}…`)
      await deviceOutput(['xcrun', 'simctl', 'bootstatus', device.udid, '-b'], root)
    }
    return device.udid
  }
  const booted = simulators.filter((device) => device.state === 'Booted')
  const [device] = booted
  if (device === undefined) throw new Error('Boot a simulator, or pass --device <simulator UDID or name>.')
  if (booted.length > 1) console.log(`Using ${device.name} (${device.udid}). Pass --device to choose another simulator.`)
  return device.udid
}

async function connectedAndroidDevice(adb: string, root: string) {
  const output = await deviceOutput([adb, 'devices'], root)
  const serials = output.split(/\r?\n/).slice(1).flatMap((line) => {
    const [serial, state] = line.trim().split(/\s+/)
    return serial !== undefined && state === 'device' ? [serial] : []
  })
  const [serial] = serials
  if (serial === undefined) throw new Error('Start an emulator or connect a device, or pass --device <adb serial>.')
  if (serials.length > 1) throw new Error(`Several Android devices are connected (${serials.join(', ')}). Pass --device <adb serial>.`)
  return serial
}

// Installing a large Debug APK takes many seconds on a phone, so skip it when the device already has the same APK.
async function installAndroidApp(adb: string, device: string, apk: string, applicationId: string, root: string) {
  const paths = await deviceOutput([adb, '-s', device, 'shell', 'pm', 'path', applicationId], root).catch(() => '')
  const installed = paths.split(/\r?\n/).filter((line) => line.startsWith('package:'))
  const [path] = installed
  if (installed.length === 1 && path !== undefined) {
    const remote = await deviceOutput([adb, '-s', device, 'shell', 'sha256sum', path.slice('package:'.length)], root).catch(() => '')
    const [remoteHash] = remote.split(/\s+/)
    const local = new Bun.CryptoHasher('sha256').update(await Bun.file(apk).arrayBuffer()).digest('hex')
    if (remoteHash === local) return
  }
  await quiet([adb, '-s', device, 'install', '-r', apk], root)
}

type TestServer = { command: string[]; port: number }

async function isListening(port: number) {
  try {
    const socket = await Bun.connect({ hostname: '127.0.0.1', port: port, socket: { data() {} } })
    socket.end()
    return true
  } catch {
    return false
  }
}

// Starts the app's test servers, or reuses one that already listens on its port, and waits until each accepts connections.
async function startTestServers(servers: TestServer[], root: string) {
  const processes: Bun.Subprocess[] = []
  const stop = () => {
    for (const child of processes) child.kill()
  }
  try {
    for (const server of servers) {
      if (await isListening(server.port)) {
        console.log(`Using the server already listening on port ${server.port}.`)
        continue
      }
      const child = Bun.spawn(server.command, { cwd: root, stdin: 'ignore', stdout: 'ignore', stderr: 'inherit' })
      processes.push(child)
      const deadline = Date.now() + 30_000
      while (await isListening(server.port) === false) {
        if (child.exitCode !== null) throw new Error(`${server.command.join(' ')} exited with status ${child.exitCode} before listening on port ${server.port}.`)
        if (Date.now() > deadline) throw new Error(`${server.command.join(' ')} did not listen on port ${server.port} within 30 s.`)
        await Bun.sleep(100)
      }
    }
  } catch (error) {
    stop()
    throw error
  }
  return stop
}

/** Builds the Debug app, installs it, and runs `*.harness.ts(x)` files inside it. */
export async function test(options: {
  root: string
  platform: string | undefined
  device: string | undefined
  patterns: string[]
  build: boolean
  testNamePattern: string | undefined
  testTimeout: string | undefined
  launchTimeout: string | undefined
  envFile: string | undefined
}): Promise<void> {
  const { root, patterns, build } = options
  const platform = parseOption(platformSchema, options.platform, 'Specify --platform ios or --platform android.')
  const testTimeout = parseOption(millisecondsSchema, options.testTimeout ?? 5_000, '--test-timeout must be a positive number of milliseconds.')
  const launchTimeout = parseOption(millisecondsSchema, options.launchTimeout ?? 120_000, '--launch-timeout must be a positive number of milliseconds.')
  const config = await readAppConfig(root)
  const ignored = [resolve(root, config.ios.project), resolve(root, config.android.project), resolve(root, '.nitro')]
  let launch: (serverURL: string, port: number) => Promise<void>

  const iPhone = platform === 'ios' && options.device !== undefined ? await findIOSDevice(options.device, root) : undefined
  if (iPhone?.physical === true) {
    if (config.harness.servers.length > 0) {
      throw new Error('An iPhone can\'t reach the test servers in app.json, because they listen on the Mac\'s localhost. Run these tests on a simulator.')
    }
    const app = await buildIOSApp({ root: root, release: false, device: iPhone, build: build, envFile: options.envFile })
    await quiet(['xcrun', 'devicectl', 'device', 'install', 'app', '--device', iPhone.udid, app.path], root)
    const host = await localHostName(root)
    launch = async (_, port) => {
      // The iPhone reaches the harness server through the Mac's name on the local network.
      await quiet([
        'xcrun', 'devicectl', 'device', 'process', 'launch', '--terminate-existing', '--device', iPhone.udid, app.bundleIdentifier,
        '--', '-NitroUIDevServerURL', `http://${host}:${port}`, '-NitroUITestRun', 'YES',
      ], root)
    }
  } else if (platform === 'ios') {
    const device = await selectSimulator(options.device, root)
    const app = await buildIOSApp({ root: root, release: false, device: { udid: device, physical: false }, build: build, envFile: options.envFile })
    await quiet(['xcrun', 'simctl', 'install', device, app.path], root)
    launch = async (serverURL) => {
      // The dev launcher opens a server passed as this launch argument instead of showing its list, and saves nothing for a test run.
      await quiet(['xcrun', 'simctl', 'launch', '--terminate-running-process', device, app.bundleIdentifier, '-NitroUIDevServerURL', serverURL, '-NitroUITestRun', 'YES'], root)
    }
  } else {
    const adb = findAdb()
    const device = options.device ?? await connectedAndroidDevice(adb, root)
    const app = await buildAndroidApp({ root: root, release: false, device: device, abi: undefined, variant: undefined, build: build, envFile: options.envFile })
    await installAndroidApp(adb, device, app.apk, app.applicationId, root)
    const component = await launcherActivity(adb, device, app.applicationId, root)
    launch = async (serverURL, port) => {
      // The app reaches the harness and test servers at localhost through forwarded ports.
      for (const forwarded of [port, ...config.harness.servers.map((server) => server.port)]) {
        await quiet([adb, '-s', device, 'reverse', `tcp:${forwarded}`, `tcp:${forwarded}`], root)
      }
      // -S stops a running instance first, so each launch starts a fresh process.
      await quiet([adb, '-s', device, 'shell', 'am', 'start', '-S', '-n', component, '--es', 'NitroUIDevServerURL', serverURL, '--ez', 'NitroUITestRun', 'true'], root)
    }
  }

  const stopServers = await startTestServers(config.harness.servers, root)
  let summary: RunSummary
  try {
    summary = await runHarness({
      root: root,
      entry: resolve(root, config.entry),
      reactCompiler: config.reactCompiler,
      plugins: config.bundler.plugins,
      envFile: options.envFile,
      platform: platform,
      patterns: patterns,
      ignored: ignored,
      testNamePattern: options.testNamePattern,
      testTimeout: testTimeout,
      launchTimeout: launchTimeout,
      launch: launch,
    })
  } finally {
    stopServers()
  }
  if (summary.files.failed > 0) process.exitCode = 1
}
