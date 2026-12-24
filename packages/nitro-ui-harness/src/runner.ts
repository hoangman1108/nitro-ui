import 'nitro-ui-runtime'
import { createElement } from 'react'
import { Platform } from 'nitro-ui-core'
import { DevBundles, DevLoadingView } from 'nitro-ui-dev'
import { WebSocket } from 'nitro-networking'
import { Application, renderRoot, ViewController, Window } from 'nitro-ui-renderer'
import { finishCollection, listTests, resetCollection } from './collect'
import { execute, serializeError } from './execute'
import { formatArguments } from './format'
import { restoreAllMocks } from './mock'
import type { AppMessage, ConsoleMessage, HostMessage, RunMessage } from './protocol'
import { cleanup, HarnessRoot } from './render'
import { captureUncaughtErrors, takeUncaughtErrors } from './uncaught'

const maxConnectAttempts = 20
const connectRetryDelay = 500

/** Loads one test file, which declares its tests while it evaluates. */
export type TestFileLoader = () => Promise<unknown>

function parseHostMessage(data: string | ArrayBuffer): HostMessage {
  if (typeof data !== 'string') throw new Error('Expected a text message from the harness host.')
  const message: unknown = JSON.parse(data)
  if (typeof message !== 'object' || message === null || !('type' in message)) throw new Error(`Unexpected harness message: ${data}`)
  if (message.type === 'reload') return { type: 'reload' }
  if (message.type === 'run' && 'file' in message && typeof message.file === 'string' &&
    'testTimeout' in message && typeof message.testTimeout === 'number' &&
    'testNamePattern' in message && (typeof message.testNamePattern === 'string' || message.testNamePattern === null)) {
    return { type: 'run', file: message.file, testTimeout: message.testTimeout, testNamePattern: message.testNamePattern }
  }
  throw new Error(`Unexpected harness message: ${data}`)
}

/**
 * Starts the in-app side of a test run. The host's generated entry calls it with every test file.
 * It renders {@linkcode HarnessRoot} in the window, connects to the host, and runs the files it asks for.
 */
export function startHarness(files: Record<string, TestFileLoader>): void {
  const serverURL = DevBundles.getServerURL()
  const original = { ...console }
  const socketURL = `${serverURL.replace(/^http/, 'ws')}/harness?platform=${Platform.OS}`
  // Sends in order: each message waits for the previous one.
  let queue = Promise.resolve()
  function send(message: AppMessage): Promise<void> {
    const payload = JSON.stringify(message)
    queue = queue.then(() => socket.send(payload)).catch((error: unknown) => {
      original.error(`Could not send a harness message: ${String(error)}`)
    })
    return queue
  }

  captureUncaughtErrors()
  Application.registerRoot((scene) => {
    const controller = new ViewController()
    controller.view.setBackgroundColor(0xffffffff)
    const element = createElement(HarnessRoot)
    const unmount = renderRoot(element, controller, scene)
    const window = new Window(scene, controller)
    window.addOnClosedListener(unmount)
    return window
  })

  // Copies console output to the host, which prints it with the file's results.
  for (const level of ['log', 'info', 'debug', 'warn', 'error'] satisfies ConsoleMessage['level'][]) {
    console[level] = (...data: unknown[]) => {
      original[level](...data)
      send({ type: 'console', level: level, message: formatArguments(data) }).catch(() => {})
    }
  }

  async function run(message: RunMessage) {
    const loader = files[message.file]
    const root = resetCollection()
    try {
      if (loader === undefined) throw new Error(`The test bundle has no file named ${message.file}.`)
      await loader()
    } catch (error) {
      await send({ type: 'file-done', errors: [serializeError(error), ...takeUncaughtErrors(serializeError)] })
      return
    }
    finishCollection()
    await send({ type: 'collected', paths: listTests(root) })
    const errors = await execute(root, {
      testNamePattern: message.testNamePattern === null ? undefined : new RegExp(message.testNamePattern),
      testTimeout: message.testTimeout,
      onTestStart: (path, timeout) => send({ type: 'test-start', path: path, timeout: timeout }),
      onTestResult: (path, status, duration, testErrors) => send({ type: 'test-result', path: path, status: status, duration: duration, errors: testErrors }),
      afterEachTest: async () => {
        restoreAllMocks()
        await cleanup()
      },
      takeUncaughtErrors: () => takeUncaughtErrors(serializeError),
    })
    await send({ type: 'file-done', errors: errors })
  }

  let busy = false
  function receive(data: string | ArrayBuffer) {
    let message: HostMessage
    try {
      message = parseHostMessage(data)
    } catch (error) {
      original.error(String(error))
      return
    }
    if (message.type === 'reload') {
      // The next runtime opens the same server without the launcher.
      DevBundles.openAfterRestart(serverURL)
      socket.close()
      Application.reloadRuntime()
      return
    }
    if (busy) return original.error('The harness host started a file while another was running.')
    busy = true
    run(message).catch((error: unknown) => {
      send({ type: 'file-done', errors: [serializeError(error)] }).catch(() => {})
    }).finally(() => {
      busy = false
    })
  }

  // A connection can fail right after a reload, for example when adb reverse refuses it once, so retry until it opens.
  function connect(attempt: number): WebSocket {
    const next = new WebSocket(socketURL)
    let opened = false
    let retrying = false
    function retry() {
      if (opened || retrying) return
      retrying = true
      if (attempt >= maxConnectAttempts) return original.error(`Could not connect to the harness at ${socketURL}.`)
      setTimeout(() => {
        socket = connect(attempt + 1)
      }, connectRetryDelay)
    }
    next.addOnOpenedListener(() => {
      opened = true
      DevLoadingView.hide()
      send({ type: 'hello', platform: Platform.OS }).catch(() => {})
    })
    next.addOnErrorListener((error) => {
      original.error(`Harness connection failed: ${error.message}`)
      retry()
    })
    next.addOnClosedListener(retry)
    next.addOnMessageReceivedListener(receive)
    return next
  }
  let socket = connect(1)
}
