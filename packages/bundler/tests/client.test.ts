import { expect, test } from 'bun:test'
import { runInNewContext } from 'node:vm'

const modules: Record<string, string> = {
  'nitro-ui-runtime': '',
  'nitro-ui-runtime/internal': 'export const addConsoleOutputListener = globalThis.clientTest.addConsoleOutputListener',
  'nitro-ui-core': "export const Platform = { OS: 'ios' }",
  'nitro-ui-dev': 'export const { DevBundles, DevErrors, DevLoadingView, DevMenu, DevToast } = globalThis.clientTest.hybrids',
  'nitro-networking': 'export const WebSocket = globalThis.clientTest.WebSocket',
  'nitro-ui-renderer/hybrids': 'export const Application = globalThis.clientTest.Application',
  './errors': 'export const installErrors = globalThis.clientTest.installErrors',
  './hmr': 'export const createHMR = globalThis.clientTest.createHMR',
}
const build = await Bun.build({
  entrypoints: [new URL('../src/client/index.ts', import.meta.url).pathname],
  format: 'iife',
  plugins: [{
    name: 'client-test',
    setup(builder) {
      builder.onResolve({ filter: /.*/ }, ({ path }) =>
        path in modules ? { path, namespace: 'client-test' } : undefined,
      )
      builder.onLoad({ filter: /.*/, namespace: 'client-test' }, ({ path }) => ({
        contents: modules[path]!, loader: 'js',
      }))
    },
  }],
})
if (build.success === false) throw new Error(build.logs.join('\n'))
const client = await build.outputs[0]!.text()
const server = 'http://localhost:8081'

function launch({ serverURL = server, offline = false, hasAppBundle = true, bundleID = 'bundle-1' } = {}) {
  const sockets: ReturnType<typeof createSocket>[] = []
  const timers = new Set<() => void>()
  const ui = {
    launcherOpen: false,
    launcherShows: 0,
    toastShows: 0,
    toast: undefined as { message: string; onPress: () => void } | undefined,
    onOpen: undefined as ((url: string) => void) | undefined,
    onClose: undefined as (() => void) | undefined,
    reloads: 0,
    menuOpen: false,
    menuConnected: false,
    onSwitchServer: undefined as (() => void) | undefined,
    onReload: undefined as (() => void) | undefined,
    buildError: undefined as { title: string; message: string } | undefined,
    patchSequences: [] as number[],
    pendingServer: undefined as { url: string } | undefined,
  }
  const toast = {
    show(message: string, _symbol: string, onPress: () => void) {
      ui.toastShows++
      ui.toast = { message, onPress }
    },
    hide() { ui.toast = undefined },
  }
  const bundles = {
    getServerURL: () => serverURL,
    getBundleID: () => hasAppBundle ? bundleID : undefined,
    isOfflineBundle: () => offline,
    hasAppBundle: () => hasAppBundle,
    showLauncher(onOpen: (url: string) => void, onClose?: () => void) {
      toast.hide()
      ui.launcherOpen = true
      ui.launcherShows++
      ui.onOpen = onOpen
      ui.onClose = onClose
    },
    hideLauncher() {
      ui.launcherOpen = false
      ui.onOpen = undefined
      ui.onClose = undefined
    },
    openAfterRestart(url: string) { ui.pendingServer = { url } },
  }
  const hybrids = {
    DevToast: toast,
    DevBundles: bundles,
    DevLoadingView: { showRefresh() {}, showReload() {}, hide() {} },
    DevErrors: {
      setOnReload(onReload?: () => void) { ui.onReload = onReload },
      showBuildError(title: string, message: string) { ui.buildError = { title, message } },
      hideBuildError() { ui.buildError = undefined },
      hide() { ui.buildError = undefined },
    },
    DevMenu: {
      setOnSwitchServer(onSwitchServer?: () => void) { ui.onSwitchServer = onSwitchServer },
      setConnected(connected: boolean) { ui.menuConnected = connected },
      toggle() { ui.menuOpen = !ui.menuOpen },
      hide() { ui.menuOpen = false },
    },
  }
  let output: ((level: string, message: string) => void) | undefined
  runInNewContext(client, {
    clientTest: {
      hybrids,
      WebSocket: function () { const socket = createSocket(); sockets.push(socket); return socket },
      Application: { reloadRuntime() { ui.reloads++ } },
      installErrors: () => () => {},
      addConsoleOutputListener(listener: (level: string, message: string) => void) {
        output = listener
        return () => {}
      },
      createHMR: () => (update: { seq: number }) => { ui.patchSequences.push(update.seq); return true },
    },
    __REACT_DEVTOOLS_GLOBAL_HOOK__: { onCommitFiberRoot() {} },
    __rolldown_runtime__: { clientId: '' },
    setTimeout(callback: () => void) { timers.add(callback); return callback },
    clearTimeout(callback: () => void) { timers.delete(callback) },
    console,
  })
  return {
    ui, sockets,
    log(level: string, message: string) { output!(level, message) },
    open(url: string) { ui.onOpen!(url) },
    closeLauncher() {
      const close = ui.onClose!
      bundles.hideLauncher()
      close()
    },
    retry() {
      expect(timers.size).toBe(1)
      const callback = [...timers][0]!
      timers.delete(callback)
      callback()
    },
  }
}

function createSocket() {
  const messages = new Set<(message: string) => void>()
  const closed = new Set<() => void>()
  const sent: string[] = []
  return {
    sent,
    send: async (data: string) => { sent.push(data) },
    close() {},
    addOnMessageReceivedListener(listener: (message: string) => void) {
      messages.add(listener)
      return { remove() { messages.delete(listener) } }
    },
    addOnClosedListener(listener: () => void) {
      closed.add(listener)
      return { remove() { closed.delete(listener) } }
    },
    fail() { [...closed].forEach((listener) => listener()) },
    receive(message: object) { messages.forEach((listener) => listener(JSON.stringify(message))) },
    connect(bundleID = 'bundle-1') { this.receive({ type: 'Connected', clientId: 'test', bundleID }) },
  }
}

test('shows the disconnected toast over a running bundle', () => {
  const app = launch()
  app.sockets[0]!.connect()
  app.sockets[0]!.fail()

  expect(app.ui.launcherOpen).toBe(false)
  expect(app.ui.toast?.message).toBe('Bundler disconnected')
})

test('shows the offline toast for a cached bundle', () => {
  const app = launch({ offline: true })
  app.sockets[0]!.fail()

  expect(app.ui.launcherOpen).toBe(false)
  expect(app.ui.toast?.message).toBe('Cached bundle · Offline')
})

test('keeps retry failures out of the dev menu and restores the toast on close', () => {
  const app = launch({ offline: true })
  app.sockets[0]!.fail()
  app.ui.toast!.onPress()
  const shows = app.ui.toastShows
  const launcherShows = app.ui.launcherShows

  for (let attempt = 0; attempt < 3; attempt++) {
    app.retry()
    app.sockets.at(-1)!.fail()
    expect(app.ui.launcherOpen).toBe(true)
    expect(app.ui.toast).toBeUndefined()
  }
  expect(app.ui.toastShows).toBe(shows)
  expect(app.ui.launcherShows).toBe(launcherShows)

  app.closeLauncher()
  expect(app.ui.toast?.message).toBe('Cached bundle · Offline')
})

test('restores the offline toast after switching to another cached bundle', () => {
  const other = 'http://localhost:8082'
  const app = launch({ offline: true })
  app.sockets[0]!.fail()
  app.ui.toast!.onPress()
  app.open(other)
  expect(app.ui.reloads).toBe(1)
  expect(app.ui.toast).toBeUndefined()
  expect(app.ui.pendingServer).toEqual({ url: other })

  const next = launch({ serverURL: app.ui.pendingServer!.url, offline: true })
  next.sockets[0]!.fail()
  expect(next.ui.launcherOpen).toBe(false)
  expect(next.ui.toast?.message).toBe('Cached bundle · Offline')
})

test('clears the toast and reloads when the bundler reconnects', () => {
  const app = launch({ offline: true })
  app.sockets[0]!.fail()
  app.ui.toast!.onPress()
  app.retry()
  app.sockets[1]!.connect('bundle-2')

  expect(app.ui.reloads).toBe(1)
  expect(app.ui.pendingServer).toEqual({ url: server })
  expect(app.ui.toast).toBeUndefined()
  expect(app.ui.launcherOpen).toBe(false)
})

test('shows only the dev menu when no bundle is available', () => {
  const app = launch({ hasAppBundle: false })
  app.sockets[0]!.fail()
  app.retry()
  app.sockets[1]!.fail()

  expect(app.ui.launcherOpen).toBe(true)
  expect(app.ui.onClose).toBeUndefined()
  expect(app.ui.toast).toBeUndefined()
})

test('opens the server list from the menu and clears actions before restarting', () => {
  const app = launch()
  const socket = app.sockets[0]!
  socket.connect()
  socket.receive({ type: 'BuildError', title: 'Build Error', message: 'Failed to build' })
  socket.receive({ type: 'ToggleDevMenu' })
  app.ui.onSwitchServer!()

  expect(app.ui.launcherOpen).toBe(true)
  expect(app.ui.menuOpen).toBe(false)
  expect(app.ui.buildError).toBeUndefined()
  app.open('http://localhost:8082')
  expect(app.ui.reloads).toBe(1)
  expect(app.ui.onSwitchServer).toBeUndefined()
  expect(app.ui.onReload).toBeUndefined()
  expect(app.ui.menuConnected).toBe(false)
})

test('holds the current server while the user picks another one and catches up on close', () => {
  const app = launch()
  const socket = app.sockets[0]!
  socket.connect()
  app.ui.onSwitchServer!()
  socket.receive({ type: 'BuildError', title: 'Build Error', message: 'Failed to build' })
  socket.receive({ type: 'FullReload' })

  expect(app.ui.launcherOpen).toBe(true)
  expect(app.ui.buildError).toBeUndefined()
  expect(app.ui.reloads).toBe(0)
  app.closeLauncher()
  expect(app.ui.reloads).toBe(1)
})

test('drops the held messages when the user picks another server', () => {
  const app = launch()
  const socket = app.sockets[0]!
  socket.connect()
  app.ui.onSwitchServer!()
  socket.receive({ type: 'BuildError', title: 'Build Error', message: 'Failed to build' })
  app.open('http://localhost:8082')

  expect(app.ui.buildError).toBeUndefined()
  expect(app.ui.reloads).toBe(1)
  expect(app.ui.pendingServer).toEqual({ url: 'http://localhost:8082' })
})

test('updates the open menu on disconnect and closes it before a reconnect reload', () => {
  const app = launch()
  app.sockets[0]!.connect()
  app.sockets[0]!.receive({ type: 'ToggleDevMenu' })
  expect(app.ui.menuConnected).toBe(true)
  app.sockets[0]!.fail()
  expect(app.ui.menuOpen).toBe(true)
  expect(app.ui.menuConnected).toBe(false)

  app.retry()
  app.sockets[1]!.connect('bundle-2')
  expect(app.ui.reloads).toBe(1)
  expect(app.ui.menuOpen).toBe(false)
  expect(app.ui.onSwitchServer).toBeUndefined()
})

test('toggles the menu over a build error without clearing it or reloading', () => {
  const app = launch({ hasAppBundle: false })
  const socket = app.sockets[0]!
  socket.connect()
  socket.receive({ type: 'BuildError', title: 'Syntax Error', message: 'Unexpected token' })

  socket.receive({ type: 'ToggleDevMenu' })
  expect(app.ui.menuOpen).toBe(true)
  socket.receive({ type: 'ToggleDevMenu' })
  expect(app.ui.menuOpen).toBe(false)
  expect(app.ui.buildError).toEqual({ title: 'Syntax Error', message: 'Unexpected token' })
  expect(app.ui.reloads).toBe(0)
})

test('keeps HMR sequence numbers across a menu command', () => {
  const app = launch()
  const socket = app.sockets[0]!
  socket.connect()
  socket.receive({ type: 'Patch', seq: 1, filename: 'first.js', code: '' })
  socket.receive({ type: 'ToggleDevMenu' })
  socket.receive({ type: 'Patch', seq: 2, filename: 'second.js', code: '' })

  expect(app.ui.patchSequences).toEqual([1, 2])
  expect(app.ui.reloads).toBe(0)
})

test('sends console output to the dev server in order', async () => {
  const app = launch()
  app.log('log', 'first')
  app.log('warn', 'second')
  await Bun.sleep(0)

  expect(app.sockets[0]!.sent).toEqual([
    JSON.stringify({ level: 'log', message: 'first' }),
    JSON.stringify({ level: 'warn', message: 'second' }),
  ])
})
