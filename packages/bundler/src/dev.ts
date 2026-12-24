import { serve, type ServerWebSocket } from 'bun'
import { createHash } from 'node:crypto'
import type { BundleError, Plugin } from 'rolldown'
import { dev, type DevEngine } from 'rolldown/experimental'
import launchEditor from 'launch-editor'
import { devServerDefine } from './buildOptions'
import { bundleDevClient } from './bundle'
import { clientRuntime } from './clientRuntime'
import { inlinePlatform, type BundlePlatform } from './inlinePlatform'
import { missingCrypto } from './missingCrypto'
import { nativeAssets, type DevServerAssets } from './nativeAssets'
import { optimizeNitroReexports } from './optimizeNitroReexports'
import { appPlugins, parsePluginEntries, type AppPlugins } from './plugins'
import { publicEnvWrites } from './publicEnvWrites'
import { reactCompiler } from './reactCompiler'
import { resolveOptions } from './resolveOptions'
import { devServerPort } from './config'
import { envDefines } from './env'
import type { BuildError, ConsoleLog, Connected, DevMenuCommand, Manifest, Update } from './protocol'
import { startTerminal } from './terminal'
import { refreshPlugin } from './refreshPlugin'
import { shareMemoCache } from './shareMemoCache'
import { basename, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { SourceMaps } from './sourceMaps'

// The latest full build: the app bundle with its ID, or the error that stopped it. Missing before the first build.
type BuildOutput = { code: string; id: string } | Promise<BuildError>
type BundleState = { output: BuildOutput | undefined; clients: Map<string, ServerWebSocket<Client>> }
type PlatformBundle = BundleState & { engine: Promise<DevEngine> }
type Client = { id: string; platform: BundlePlatform; bundle: PlatformBundle; ready: boolean; updates: Update[] }

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    'ios-project': { type: 'string' }, 'ios-scheme': { type: 'string' }, 'react-compiler': { type: 'string' },
    root: { type: 'string' }, plugins: { type: 'string' }, 'env-file': { type: 'string' },
  },
})
const [entry] = positionals
const iosProject = values['ios-project']
const iosScheme = values['ios-scheme']
const reactCompilerSetting = values['react-compiler']
const root = values.root
const pluginsSetting = values.plugins
const envFile = values['env-file']
if (entry === undefined || iosProject === undefined || iosScheme === undefined || reactCompilerSetting === undefined || root === undefined || pluginsSetting === undefined) {
  throw new Error('Start the dev server with nitro-ui start.')
}
let reactTransform: Plugin
if (reactCompilerSetting === 'true') {
  // Run the React Compiler and Fast Refresh in one Oxc pass so JSX is only transformed once.
  reactTransform = reactCompiler({ development: true, refresh: true })
} else {
  reactTransform = refreshPlugin
}
const plugins: AppPlugins = { root: root, entries: parsePluginEntries(pluginsSetting) }
// The app's root, not the entry's grandparent: app.json can put a custom entry anywhere below it.
const project = resolve(root)
const sourceMaps = new SourceMaps(project)
const assets: DevServerAssets = { images: new Map(), fonts: new Map() }
// Each platform gets its own bundle, so `Platform.select` keeps only that platform's value.
const bundles = new Map<BundlePlatform, PlatformBundle>()
const fullReload: Update = { type: 'FullReload' }

// Queue patches until the client has finished loading its first bundle.
function sendUpdate(socket: ServerWebSocket<Client>, update: Update) {
  if (socket.data.ready === true) {
    const payload = JSON.stringify(update)
    socket.send(payload)
  } else socket.data.updates.push(update)
}

function broadcast(bundle: BundleState, update: Update) {
  for (const socket of bundle.clients.values()) sendUpdate(socket, update)
}

const startEngine = async (platform: BundlePlatform, bundle: BundleState) => {
  const engine = await dev({
    input: entry,
    plugins: [
      clientRuntime, appPlugins(plugins, platform, 'development'), missingCrypto(project), publicEnvWrites(),
      inlinePlatform(platform), nativeAssets(entry, { devServer: assets }), optimizeNitroReexports(), reactTransform, shareMemoCache(),
    ],
    platform: 'neutral',
    resolve: resolveOptions(platform),
    onLog(level, log, handler) {
      // Rolldown would otherwise turn it into a missing global at runtime.
      handler(log.code === 'UNRESOLVED_IMPORT' ? 'error' : level, log)
    },
    transform: {
      // Read once at startup. Restart the dev server after editing a .env file.
      define: { ...envDefines(entry, 'development', envFile), ...devServerDefine },
      jsx: { runtime: 'automatic', development: true },
    },
    preserveEntrySignatures: false,
    experimental: {
      devMode: {
        // The app loads our separate dev client before this bundle.
        implement: '',
        // The app requests one full bundle and has no lazy-module endpoint.
        lazy: false,
      },
    },
  }, {
    file: 'app.js',
    sourcemap: 'hidden',
    // Hermes evaluates this file as one script, with no module loader.
    // Rolldown only adds the module graph that HMR walks to ESM bundles.
    format: 'esm',
    codeSplitting: false,
  }, {
    watch: { skipWrite: true },
    async onOutput(result) {
      if (result instanceof Error) {
        // Rolldown doesn't wait for this callback, so /app.js must see the failure before it is formatted.
        const failure = buildFailure(result)
        bundle.output = failure
        broadcast(bundle, await failure)
        return console.error(result)
      }
      const recovering = bundle.output instanceof Promise
      const chunk = result.output[0]
      if (chunk?.map == null) throw new Error('App bundle has no source map.')
      // The bundle ID, as protocol.ts describes for Manifest.
      const id = createHash('sha256').update(clientID).update('\0').update(chunk.code).digest('hex')
      bundle.output = { code: sourceMaps.add(chunk.code, chunk.map), id: id }
      // A failed first build needs a full bundle before HMR can work.
      if (recovering === true) broadcast(bundle, fullReload)
    },
    async onHmrUpdates(result) {
      if (result instanceof Error) {
        broadcast(bundle, await buildFailure(result))
        return console.error(result)
      }
      if (result.updates.some(({ update }) => update.type !== 'Noop') === true) console.log('Update ready.')
      for (const { clientId, update } of result.updates) {
        const socket = bundle.clients.get(clientId)
        if (socket != null && update.type !== 'Noop') {
          if (update.type === 'Patch') {
            const { sourcemap, sourcemapFilename, ...patch } = update
            if (sourcemap == null) throw new Error('HMR patch has no source map.')
            sendUpdate(socket, { ...patch, code: sourceMaps.add(patch.code, sourcemap) })
          } else sendUpdate(socket, update)
        }
      }
    },
  })
  // Rolldown's run() starts the engine and returns while watching continues.
  await engine.run()
  return engine
}

// Starts a platform's engine when its first device connects.
function platformBundle(platform: BundlePlatform) {
  const existing = bundles.get(platform)
  if (existing !== undefined) return existing
  const state: BundleState = { output: undefined, clients: new Map() }
  const bundle = Object.assign(state, { engine: startEngine(platform, state) })
  bundles.set(platform, bundle)
  return bundle
}

function requestPlatform(url: URL) {
  const platform = url.searchParams.get('platform')
  if (platform === 'ios' || platform === 'android') return platform
  return undefined
}

const clientBundle = await bundleDevClient()
const clientCode = clientBundle.output[0]?.code
if (clientCode === undefined) throw new Error('Dev client bundle is empty.')
const clientID = createHash('sha256').update(clientCode).digest('hex')

function entityTag(version: string) {
  return `"${version}"`
}

function builtBundle(bundle: BundleState) {
  return bundle.output instanceof Promise ? undefined : bundle.output
}

// The ID of the bundle /app.js would send now, if that is known without building.
async function currentBundleID(bundle: PlatformBundle) {
  const built = builtBundle(bundle)
  if (built === undefined) return undefined
  const state = await (await bundle.engine).getBundleState()
  if (state.hasStaleOutput || state.lastErrorStage !== undefined) return undefined
  return built.id
}

// HMR can leave the last full bundle stale, and a failed hot update keeps the last good one.
async function buildLatestBundle(engine: DevEngine) {
  const state = await engine.getBundleState()
  if (state.lastErrorStage === 'Hmr') engine.triggerFullBuild()
  await engine.ensureLatestBuildOutput()
}

const server = serve<Client>({
  port: devServerPort,
  async fetch(request, server) {
    const url = new URL(request.url)

    if (url.pathname === '/symbolicate' && request.method === 'POST') {
      return Response.json(await sourceMaps.symbolicate(await request.text()))
    }

    if (url.pathname === '/open-in-editor' && request.method === 'POST') {
      if (request.headers.get('content-type') !== 'application/json') return new Response('Expected JSON', { status: 415 })
      const body = await request.json()
      const location = body instanceof Object && 'location' in body ? body.location : undefined
      const file = typeof location === 'string' ? sourceMaps.editorFile(location) : undefined
      if (file == null) return new Response('Unknown source location', { status: 404 })
      launchEditor(file)
      return new Response(null, { status: 204 })
    }

    if (url.pathname === '/hmr') {
      const platform = requestPlatform(url)
      if (platform === undefined) return new Response('Expected ?platform=ios or ?platform=android', { status: 400 })
      const bundle = platformBundle(platform)
      const engine = await bundle.engine
      // Builds first, so Connected can usually report a current bundle ID.
      await buildLatestBundle(engine)
      const id = crypto.randomUUID()
      await engine.registerClient(id)
      if (server.upgrade(request, { data: { id, platform, bundle, ready: false, updates: [] } }) === true) return
      await engine.removeClient(id)
      return new Response('WebSocket upgrade failed', { status: 400 })
    }
    if (url.pathname.startsWith('/assets/')) {
      const name = url.pathname.slice('/assets/'.length)
      const font = assets.fonts.get(name)
      if (font !== undefined) return new Response(font.data, { headers: { 'Content-Type': `font/${font.format}` } })
      const image = assets.images.get(name)
      if (image === undefined) return new Response(`No image named ${name}`, { status: 404 })
      // The app loads it at scale 1, so the smallest file shows at the right size.
      const variant = image.variants[0]
      if (variant === undefined) throw new Error(`Image ${name} has no files.`)
      const contentType = image.format === 'jpg' ? 'image/jpeg' : `image/${image.format}`
      return new Response(variant.data, { headers: { 'Content-Type': contentType } })
    }

    if (url.pathname === '/client.js') {
      return new Response(clientCode, {
        headers: { 'Cache-Control': 'no-store', 'Content-Type': 'application/javascript', ETag: entityTag(clientID) },
      })
    }
    if (url.pathname === '/app.js') {
      const platform = requestPlatform(url)
      if (platform === undefined) return new Response('Expected ?platform=ios or ?platform=android', { status: 400 })
      const bundle = platformBundle(platform)
      await buildLatestBundle(await bundle.engine)
      const output = bundle.output
      if (output instanceof Promise) return Response.json(await output, { status: 500 })
      if (output === undefined) return new Response('The app bundle has not been built.', { status: 503 })
      // The app stores the bundle under this ID, which can be newer than the manifest it asked for first.
      return new Response(output.code, {
        headers: { 'Cache-Control': 'no-store', 'Content-Type': 'application/javascript', ETag: entityTag(output.id) },
      })
    }
    // A cold start asks for this first. It runs its stored bundle without downloading when the server answers 304,
    // and otherwise downloads only the files whose versions changed.
    if (url.pathname === '/manifest') {
      const platform = requestPlatform(url)
      if (platform === undefined) return new Response('Expected ?platform=ios or ?platform=android', { status: 400 })
      // This starts the platform's engine on the first request, so its first build runs while the app downloads.
      const bundle = platformBundle(platform)
      const headers: Record<string, string> = { 'Cache-Control': 'no-store' }
      // The answer never waits for a build, so the app can wait for it with a short timeout. Without a current,
      // successful build the server can't vouch for app.js and leaves it out, so the app downloads it, which builds
      // and reports errors. The client doesn't depend on the build, so it is always listed.
      const manifest: Manifest = { versions: { 'client.js': clientID } }
      const id = await currentBundleID(bundle)
      if (id !== undefined) {
        manifest.versions['app.js'] = id
        headers.ETag = entityTag(id)
        if (request.headers.get('If-None-Match') === headers.ETag) return new Response(null, { status: 304, headers: headers })
      }
      return Response.json(manifest, { headers: headers })
    }

    return new Response('Not found', { status: 404 })
  },
  websocket: {
    idleTimeout: 0,
    async open(socket) {
      socket.data.bundle.clients.set(socket.data.id, socket)
      // Patches reach this socket only once it is listed. An earlier edit leaves the build stale, so the ID is left
      // out and the client reloads instead of keeping code that misses the edit.
      const bundleID = await currentBundleID(socket.data.bundle)
      const connected: Connected = bundleID === undefined
        ? { type: 'Connected', clientId: socket.data.id }
        : { type: 'Connected', clientId: socket.data.id, bundleID: bundleID }
      const payload = JSON.stringify(connected)
      socket.send(payload)
    },
    async message(socket, message) {
      // Console output arrives as JSON. The other messages are plain text.
      if (typeof message === 'string' && message.startsWith('{')) {
        const log: ConsoleLog = JSON.parse(message)
        return console.log(`[JS ${socket.data.platform}] ${log.level}: ${log.message}`)
      }
      const bundle = socket.data.bundle
      const engine = await bundle.engine
      if (message === 'ready:app' || message === 'ready:empty') {
        if (message === 'ready:app' && builtBundle(bundle) !== undefined) await engine.notifyPayloadDelivered('app.js')
        socket.data.ready = true
        for (const update of socket.data.updates) {
          const payload = JSON.stringify(update)
          socket.send(payload)
        }
        socket.data.updates = []
      } else {
        await engine.notifyPayloadDelivered(message.toString())
      }
    },
    async close(socket) {
      const bundle = socket.data.bundle
      bundle.clients.delete(socket.data.id)
      const engine = await bundle.engine
      await engine.removeClient(socket.data.id)
    },
  },
})

const advertisement = process.platform === 'darwin'
  ? Bun.spawn(['dns-sd', '-R', basename(project), '_nitroui._tcp', 'local.', String(devServerPort)], {
    stdout: 'ignore', stderr: 'ignore',
  })
  : undefined
process.on('exit', () => advertisement?.kill())

// React Native calls parse failures syntax errors. The refresh plugin reports them as plugin errors.
async function buildFailure(error: BundleError): Promise<BuildError> {
  const syntax = error.errors?.some(({ code, pluginCode }) => code === 'PARSE_ERROR' || pluginCode === 'PARSE_ERROR')
  const title = syntax === true ? 'Syntax Error' : 'Build Error'
  return { type: 'BuildError', title, message: await sourceMaps.buildError(error) }
}

function reload() {
  for (const bundle of bundles.values()) broadcast(bundle, fullReload)
}

startTerminal(project, { project: iosProject, scheme: iosScheme }, {
  reload,
  toggleDevMenu() {
    const command: DevMenuCommand = { type: 'ToggleDevMenu' }
    const payload = JSON.stringify(command)
    // Menu commands do not wait for the first app bundle or advance HMR.
    for (const bundle of bundles.values()) {
      for (const socket of bundle.clients.values()) socket.send(payload)
    }
  },
  async close() {
    advertisement?.kill()
    await server.stop(true)
    for (const bundle of bundles.values()) {
      const engine = await bundle.engine
      await engine.close()
    }
  },
})
