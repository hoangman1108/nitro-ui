import 'nitro-ui-runtime'
import { Platform } from 'nitro-ui-core'
import { DevBundles, DevErrors, DevLoadingView, DevMenu, DevToast } from 'nitro-ui-dev'
import { WebSocket } from 'nitro-networking'
import { Application } from 'nitro-ui-renderer/hybrids'
import { addConsoleOutputListener } from 'nitro-ui-runtime/internal'
import type { ConsoleLog, Connected, DevMenuCommand, Update } from '../protocol'
import { installErrors } from './errors'
import { createHMR } from './hmr'

const loadingView = DevLoadingView
const bundles = DevBundles
const toast = DevToast
const errors = DevErrors
const menu = DevMenu
const serverURL = bundles.getServerURL()
const applyUpdate = createHMR('pending')
let sequence = 0
let reloading = false
let rendering = true
let disconnectedShown = false
let connected = false
let launcherOpen = false
// The current server's messages wait while the user picks another server, so they can't cover or close the picker.
let switchingServer = false
let resumeServer: () => void
let disconnectServer: (() => void) | undefined
let reconnectTimer: ReturnType<typeof setTimeout> | undefined
let logSocket: WebSocket
let logs = Promise.resolve()
const disposeErrors = installErrors(serverURL)

// Copies console output to the dev server terminal, in order.
addConsoleOutputListener((level, message) => {
  const log: ConsoleLog = { level: level, message: message }
  const payload = JSON.stringify(log)
  const socket = logSocket
  // A closed socket rejects the send. The line is still in the device log.
  logs = logs.then(() => socket.send(payload)).catch(() => {})
})

function cleanup() {
  disposeErrors()
  errors.setOnReload(undefined)
  menu.setOnSwitchServer(undefined)
  menu.setConnected(false)
  menu.hide()
  hideLauncher()
  toast.hide()
  disconnectServer?.()
}

// React Refresh installs this hook before the app registers its renderer.
const hook = globalThis.__REACT_DEVTOOLS_GLOBAL_HOOK__
const onCommitFiberRoot = hook.onCommitFiberRoot
hook.onCommitFiberRoot = (...args) => {
  if (rendering) {
    rendering = false
    loadingView.hide()
  }
  onCommitFiberRoot.apply(hook, args)
}

function reload() {
  bundles.openAfterRestart(serverURL)
  restart()
}

function restart() {
  if (reloading) return
  reloading = true
  if (reconnectTimer !== undefined) clearTimeout(reconnectTimer)
  cleanup()
  loadingView.showReload()
  Application.reloadRuntime()
}

function open(url: string) {
  bundles.openAfterRestart(url)
  restart()
}

function showLauncher() {
  menu.hide()
  launcherOpen = true
  disconnectedShown = false
  bundles.showLauncher(open, bundles.hasAppBundle() ? () => {
    launcherOpen = false
    switchingServer = false
    resumeServer()
    showDisconnected()
  } : undefined)
}

function hideLauncher() {
  launcherOpen = false
  bundles.hideLauncher()
}

function connect(reconnecting = false) {
  reconnectTimer = undefined
  const socket = new WebSocket(`${serverURL.replace(/^http/, 'ws')}/hmr?platform=${Platform.OS}`)
  logSocket = socket
  let active = true
  const held: (Update | Connected)[] = []
  disconnectServer = disconnect
  resumeServer = resume
  const listeners = [
    socket.addOnMessageReceivedListener((data) => {
      try { receive(data) } catch (error) { console.error(error) }
    }),
    socket.addOnClosedListener(() => {
      onClosed()
    }),
  ]

  function onClosed() {
    active = false
    listeners.forEach((listener) => listener.remove())
    if (disconnectServer !== disconnect) return
    disconnectServer = undefined
    if (reloading) return
    connected = false
    menu.setConnected(false)
    loadingView.hide()
    if (bundles.hasAppBundle()) {
      if (disconnectedShown === false) showDisconnected()
    } else {
      errors.hideBuildError()
      showLauncher()
    }
    reconnectTimer = setTimeout(() => connect(true), 1000)
  }

  function receive(data: string | ArrayBuffer) {
    if (active === false || reloading) return
    if (typeof data !== 'string') throw new Error('Expected a text dev server update.')
    const update: Update | Connected | DevMenuCommand = JSON.parse(data)
    if (update.type === 'ToggleDevMenu') return menu.toggle()
    if (switchingServer) return void held.push(update)
    deliver(update)
  }

  function deliver(update: Update | Connected) {
    if (update.type === 'Connected') {
      connected = true
      menu.setConnected(true)
      disconnectedShown = false
      toast.hide()
      // The running app keeps running only when the server would send the same bundle. That covers a stored
      // bundle, code edited before the socket connected, and updates missed while disconnected. A missing ID on
      // either side can't be compared, so it reloads.
      if (bundles.hasAppBundle()) {
        const isCurrent = update.bundleID !== undefined && update.bundleID === bundles.getBundleID()
        if (isCurrent === false) return reload()
      } else if (reconnecting) return reload()
      // The server numbers patches for each connection, so a kept app starts counting again.
      sequence = 0
      globalThis.__rolldown_runtime__.clientId = update.clientId
      socket.send(bundles.hasAppBundle() ? 'ready:app' : 'ready:empty').catch(console.error)
      return
    }
    handle(update)
  }

  function handle(update: Update) {
    if (update.type === 'BuildError') return errors.showBuildError(update.title, update.message)
    errors.hideBuildError()
    if (bundles.hasAppBundle() === false || update.type === 'FullReload' || update.seq !== sequence + 1) {
      return reload()
    }
    loadingView.showRefresh()
    // Errors the old code logged are cleared, so ones the updated code logs again show once.
    errors.hide()
    try {
      if (applyUpdate(update) === false) return reload()
      sequence = update.seq
      socket.send(update.filename).catch(console.error)
      loadingView.hide()
    } catch (error) {
      console.error(error)
      reload()
    }
  }

  function resume() {
    for (const update of held.splice(0)) {
      if (active === false || reloading) return
      try { deliver(update) } catch (error) { console.error(error) }
    }
  }

  function disconnect() {
    active = false
    if (disconnectServer === disconnect) disconnectServer = undefined
    listeners.forEach((listener) => listener.remove())
    socket.close()
  }
}

// An offline bundle always has an app, even while it is still starting.
function hasApp() {
  return bundles.hasAppBundle() || bundles.isOfflineBundle()
}

function showDisconnected() {
  if (connected || launcherOpen || reloading || hasApp() === false) return
  disconnectedShown = true
  toast.show(bundles.isOfflineBundle() ? 'Cached bundle · Offline' : 'Bundler disconnected', 'wifi.slash', showLauncher)
}

errors.setOnReload(reload)
menu.setOnSwitchServer(() => {
  errors.hide()
  switchingServer = true
  showLauncher()
})
connect()
// An offline bundle runs because its server didn't answer, so say so now. The socket can take minutes to give up
// on an address that drops packets.
if (bundles.isOfflineBundle()) showDisconnected()
