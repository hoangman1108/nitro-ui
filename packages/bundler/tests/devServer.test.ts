import { afterAll, beforeAll, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { Connected, Manifest, Update } from '../src/protocol'

type ServerMessage = Connected | Update

const devServerPath = resolve(import.meta.dir, '../src/dev.ts')
const dependencySource = (value: string) => `export const value = ${JSON.stringify(value)}\nimport.meta.hot.accept()\n`
// The bundler only hashes and sends a font's bytes, so they don't need to form a valid font.
const fontData = Uint8Array.from({ length: 64 }, (_, index) => (index * 37 + 11) % 256)
const fontName = `nitro_font_${createHash('sha256').update('ttf').update(fontData).digest('hex')}`

let app: string
let iosDependency: string
let androidDependency: string
let url: string
let server: Bun.Subprocess<'ignore', 'pipe', 'inherit'>

// The app resolves packages from the bundler's node_modules, so it lives next to this file.
beforeAll(async () => {
  app = await mkdtemp(join(import.meta.dir, 'dev-server-'))
  await mkdir(join(app, 'src'))
  const entry = join(app, 'src/index.ts')
  // Both engines watch the app concurrently. A broken iOS edit must never reach an Android socket.
  iosDependency = join(app, 'src/dependency.ios.ts')
  androidDependency = join(app, 'src/dependency.android.ts')
  await writeFile(join(app, 'src/font.ttf'), fontData)
  await writeFile(entry, [
    "import { Platform } from 'nitro-ui-core'",
    "import { value } from './dependency'",
    "import font from './font.ttf'",
    "globalThis.devServerTest = [value, Platform.select({ ios: 'ios-value', android: 'android-value' }), font]",
  ].join('\n'))
  const iosSource = dependencySource('ios-before')
  const androidSource = dependencySource('android-before')
  await writeFile(iosDependency, iosSource)
  await writeFile(androidDependency, androidSource)

  const probe = Bun.serve({ port: 0, fetch: () => new Response() })
  const port = probe.port
  await probe.stop()
  if (port === undefined) throw new Error('The port probe has no port.')
  url = `http://localhost:${port}`

  server = Bun.spawn([
    process.execPath, devServerPath, entry,
    '--ios-project', join(app, 'ios/App.xcodeproj'),
    '--ios-scheme', 'App',
    '--react-compiler', 'true',
    '--root', app,
    '--plugins', '[]',
  ], {
    cwd: app,
    env: { ...process.env, NITRO_DEV_SERVER_URL: url },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'inherit',
  })
  await printed(server.stdout, `NitroUI waiting on ${url}`)
}, 30000)

afterAll(async () => {
  server.kill('SIGTERM')
  await server.exited
  await rm(app, { recursive: true, force: true })
})

// Keeps reading so the server never blocks on a full pipe.
function printed(stream: ReadableStream<Uint8Array>, text: string) {
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  const decoder = new TextDecoder()
  let output = ''
  void (async () => {
    for await (const chunk of stream) {
      output += decoder.decode(chunk, { stream: true })
      if (output.includes(text)) resolve()
    }
    reject(new Error(`The dev server exited before printing "${text}":\n${output}`))
  })()
  return promise
}

function nextMessage<Type extends ServerMessage['type']>(socket: WebSocket, type: Type) {
  return new Promise<Extract<ServerMessage, { type: Type }>>((resolve) => {
    socket.addEventListener('message', function listener(event) {
      const message: ServerMessage = JSON.parse(String(event.data))
      if (message.type !== type) return
      socket.removeEventListener('message', listener)
      resolve(message as Extract<ServerMessage, { type: Type }>)
    })
  })
}

test('serves the dev client', async () => {
  const response = await fetch(`${url}/client.js`)
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('application/javascript')
  expect(await response.text()).not.toBe('')
})

test('serves each platform its own app bundle', async () => {
  const ios = await fetch(`${url}/app.js?platform=ios`).then(response => response.text())
  expect(ios).toContain('ios-value')
  expect(ios).toContain('ios-before')
  expect(ios).not.toContain('android-value')

  const android = await fetch(`${url}/app.js?platform=android`).then(response => response.text())
  expect(android).toContain('android-value')
  expect(android).toContain('android-before')
  expect(android).not.toContain('ios-value')
}, 15000)

test('serves an imported font from /assets instead of putting its bytes in the bundle', async () => {
  const bundle = await fetch(`${url}/app.js?platform=ios`).then(response => response.text())
  expect(bundle).toContain(fontName)
  expect(bundle).not.toContain(Array.from(fontData).join(','))

  const response = await fetch(`${url}/assets/${fontName}`)
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('font/ttf')
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(fontData)
}, 15000)

test('rejects an app bundle request without a platform', async () => {
  const response = await fetch(`${url}/app.js`)
  expect(response.status).toBe(400)
})

async function fetchManifest(platform: string) {
  const response = await fetch(`${url}/manifest?platform=${platform}`)
  expect(response.status).toBe(200)
  const manifest: Manifest = JSON.parse(await response.text())
  return { manifest: manifest, tag: response.headers.get('etag') }
}

test('lists the version of each file it would send, and answers 304 for the current bundle', async () => {
  const bundle = await fetch(`${url}/app.js?platform=ios`)
  const client = await fetch(`${url}/client.js`)
  const { manifest, tag } = await fetchManifest('ios')
  expect(tag).not.toBeNull()
  expect(tag).toBe(bundle.headers.get('etag'))
  expect(tag).toBe(`"${manifest.versions['app.js']}"`)
  expect(client.headers.get('etag')).toBe(`"${manifest.versions['client.js']}"`)

  const current = await fetch(`${url}/manifest?platform=ios`, { headers: { 'If-None-Match': String(tag) } })
  expect(current.status).toBe(304)
  const outdated = await fetch(`${url}/manifest?platform=ios`, { headers: { 'If-None-Match': '"outdated"' } })
  expect(outdated.status).toBe(200)
}, 15000)

// The server only builds an edit once its file watcher reports it.
async function bundleWith(text: string) {
  for (;;) {
    const response = await fetch(`${url}/app.js?platform=ios`)
    if (response.ok && (await response.text()).includes(text)) return
    await Bun.sleep(20)
  }
}

test('rejects a manifest request without a platform', async () => {
  const response = await fetch(`${url}/manifest`)
  expect(response.status).toBe(400)
})

test('sends a patch after a file changes, then a syntax error', async () => {
  const socket = new WebSocket(`${url.replace('http:', 'ws:')}/hmr?platform=ios`)
  try {
    await nextMessage(socket, 'Connected')
    socket.send('ready:app')

    const patch = nextMessage(socket, 'Patch')
    const afterSource = dependencySource('after')
    await writeFile(iosDependency, afterSource)
    expect((await patch).code).toContain('after')

    const failure = nextMessage(socket, 'BuildError')
    await writeFile(iosDependency, 'export const value = \n')
    expect((await failure).title).toBe('Syntax Error')

    const response = await fetch(`${url}/app.js?platform=ios`)
    expect(response.status).toBe(500)
    expect(await response.json()).toMatchObject({ type: 'BuildError', title: 'Syntax Error' })

    const android = await fetch(`${url}/app.js?platform=android`)
    expect(android.status).toBe(200)
    const code = await android.text()
    expect(code).toContain('android-before')
  } finally {
    socket.close()
  }
}, 15000)

test('reports an import that cannot be resolved, until it is removed', async () => {
  const socket = new WebSocket(`${url.replace('http:', 'ws:')}/hmr?platform=android`)
  try {
    await nextMessage(socket, 'Connected')
    socket.send('ready:app')

    const failure = nextMessage(socket, 'BuildError')
    await writeFile(androidDependency, "import { readFile } from 'node:fs'\nexport const value = readFile\n")
    expect((await failure).message).toContain("Could not resolve 'node:fs' in src/dependency.android.ts\n    at compile (nitro:///")

    const broken = await fetch(`${url}/app.js?platform=android`)
    expect(broken.status).toBe(500)
    expect(await broken.json()).toMatchObject({ type: 'BuildError', title: 'Build Error' })

    const reload = nextMessage(socket, 'FullReload')
    const resolvedSource = dependencySource('resolved')
    await writeFile(androidDependency, resolvedSource)
    await reload
    const fixed = await fetch(`${url}/app.js?platform=android`)
    expect(fixed.status).toBe(200)
    expect(await fixed.text()).toContain('resolved')
  } finally {
    socket.close()
  }
}, 15000)

test('still builds a require of a missing module inside a try block', async () => {
  await writeFile(androidDependency, "let fs\ntry { fs = require('node:fs') } catch {}\nexport const value = fs\n")
  // The previous build may still be current, so wait for the one with this change.
  let code = ''
  while (!code.includes('node:fs')) {
    await Bun.sleep(20)
    const response = await fetch(`${url}/app.js?platform=android`)
    expect(response.status).toBe(200)
    code = await response.text()
  }
}, 15000)

test('recommends react-native-quick-crypto for an import of crypto, with its source location', async () => {
  const socket = new WebSocket(`${url.replace('http:', 'ws:')}/hmr?platform=android`)
  try {
    await nextMessage(socket, 'Connected')
    socket.send('ready:app')
    const failure = nextMessage(socket, 'BuildError')
    await writeFile(androidDependency, "import { createHash } from 'crypto'\nexport const value = createHash\n")
    const [advice, location] = (await failure).message.split('\n')
    expect(advice).toContain('src/dependency.android.ts imports `crypto`, but NitroUI has no built-in crypto module. We recommend react-native-quick-crypto')
    expect(location).toStartWith('    at compile (nitro:///')
  } finally {
    socket.close()
  }
}, 15000)

// The last good bundle stays in memory after a failed hot update, so nothing may report it as current.
test('leaves the app bundle out until a failed hot update is fixed', async () => {
  const socketURL = `${url.replace('http:', 'ws:')}/hmr?platform=ios`
  const goodSource = dependencySource('good')
  await writeFile(iosDependency, goodSource)
  await bundleWith('good')
  const socket = new WebSocket(socketURL)
  const sockets = [socket]
  try {
    const connected = await nextMessage(socket, 'Connected')
    const good = await fetchManifest('ios')
    expect(good.manifest.versions['app.js']).toBeDefined()
    expect(connected.bundleID).toBe(good.manifest.versions['app.js'])
    socket.send('ready:app')

    const failure = nextMessage(socket, 'BuildError')
    await writeFile(iosDependency, 'export const value = \n')
    await failure
    expect((await fetchManifest('ios')).manifest.versions['app.js']).toBeUndefined()

    const reconnected = new WebSocket(socketURL)
    sockets.push(reconnected)
    expect((await nextMessage(reconnected, 'Connected')).bundleID).toBeUndefined()
    const responses = await Promise.all([1, 2, 3].map(() => fetch(`${url}/app.js?platform=ios`)))
    expect(responses.map((response) => response.status)).toEqual([500, 500, 500])

    const fixedSource = dependencySource('fixed')
    await writeFile(iosDependency, fixedSource)
    await bundleWith('fixed')
    expect((await fetchManifest('ios')).manifest.versions['app.js']).toBeDefined()
  } finally {
    for (const open of sockets) open.close()
  }
}, 15000)
