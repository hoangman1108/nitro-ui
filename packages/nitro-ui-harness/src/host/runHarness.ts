import type { BundlePlatform, PluginEntry } from 'nitro-ui-bundler/internal'
import type { ConsoleMessage, SerializedError, TestResultMessage } from '../protocol'
import { findTestFiles, type TestFile } from './findTestFiles'
import { startHarnessServer, type HarnessConnection, type HarnessServer } from './server'

export type RunHarnessOptions = {
  /** The project folder to search for `*.harness.ts(x)` files. */
  root: string
  /** The app's entry file, which resolves packages for bundled assets. */
  entry: string
  platform: BundlePlatform
  /** Runs only files whose relative path matches one of these regular expressions. */
  patterns: string[]
  /** Absolute folders to leave out of the search, such as the native projects. */
  ignored: string[]
  /** Runs only tests whose full name matches this regular expression. */
  testNamePattern: string | undefined
  /** Default timeout in milliseconds for each test and hook. */
  testTimeout: number
  /** How long to wait for the app to connect after a launch, in milliseconds. */
  launchTimeout: number
  /** Runs the React Compiler on the test files, as the app's own build does. */
  reactCompiler: boolean
  /** The app's bundler plugins from app.json, resolved from `root`. */
  plugins: PluginEntry[]
  /** Reads the app's public environment from this file instead of the `.env` files in its root. */
  envFile: string | undefined
  /** Starts the app, or restarts it after a crash, so it loads the harness from `serverURL`. */
  launch(serverURL: string, port: number): Promise<void>
}

export type RunSummary = {
  files: { passed: number; failed: number }
  tests: { passed: number; failed: number; skipped: number; todo: number }
}

type FileReport = {
  file: TestFile
  results: TestResultMessage[]
  logs: ConsoleMessage[]
  errors: SerializedError[]
  /** The app stopped responding, so it must restart before the next file. */
  crashed: boolean
  duration: number
}

const color = process.stdout.isTTY === true && process.env.NO_COLOR === undefined
const paint = (code: string) => (text: string) => color ? `\x1b[${code}m${text}\x1b[0m` : text
const red = paint('31')
const green = paint('32')
const yellow = paint('33')
const dim = paint('2')
const bold = paint('1')
const passLabel = paint('1;42;30')
const failLabel = paint('1;41;37')

// The app needs a moment after the last message to report a slow test, so the watchdog waits longer than the test.
const watchdogMargin = 10_000

function seconds(milliseconds: number) {
  return `${(milliseconds / 1000).toFixed(milliseconds < 10_000 ? 2 : 1)} s`
}

type Connected = { connection: HarnessConnection; logs: ConsoleMessage[] }

// Waits for a runtime to say hello. Console output it printed while starting goes to the next file's report.
async function connect(server: HarnessServer, timeout: number): Promise<Connected> {
  const deadline = Date.now() + timeout
  const failure = () => new Error(`The app did not connect within ${seconds(timeout)}. Check that a Debug build of the app is installed and running.`)
  for (;;) {
    const remaining = deadline - Date.now()
    const connection = remaining > 0 ? await server.nextConnection(remaining) : undefined
    if (connection === undefined) throw failure()
    const logs: ConsoleMessage[] = []
    for (;;) {
      const message = await connection.next(Math.max(deadline - Date.now(), 1))
      if (message.type === 'hello') return { connection: connection, logs: logs }
      if (message.type === 'console') logs.push(message)
      else if (message.type === 'timeout') throw failure()
      // A runtime that closed before saying hello belonged to an earlier launch.
      else if (message.type === 'closed') break
    }
  }
}

async function runFile({ connection, logs }: Connected, file: TestFile, options: RunHarnessOptions): Promise<FileReport> {
  const report: FileReport = { file: file, results: [], logs: logs, errors: [], crashed: false, duration: 0 }
  const start = performance.now()
  const idleTimeout = options.testTimeout + watchdogMargin
  let currentTest: string[] | undefined
  let collected: string[][] = []
  let testStart = start
  let watchdog = idleTimeout
  connection.send({ type: 'run', file: file.id, testNamePattern: options.testNamePattern ?? null, testTimeout: options.testTimeout })
  for (;;) {
    const message = await connection.next(watchdog)
    if (message.type === 'collected') {
      collected = message.paths
    } else if (message.type === 'test-start') {
      currentTest = message.path
      testStart = performance.now()
      watchdog = message.timeout + watchdogMargin
    } else if (message.type === 'test-result') {
      report.results.push(message)
      currentTest = undefined
      watchdog = idleTimeout
    } else if (message.type === 'console') {
      report.logs.push(message)
    } else if (message.type === 'file-done') {
      report.errors.push(...message.errors)
      break
    } else if (message.type === 'closed' || message.type === 'timeout') {
      const during = currentTest === undefined ? '' : ` during "${currentTest.join(' › ')}"`
      const reason = message.type === 'closed'
        ? `The app disconnected${during}. It may have crashed; check the device log.`
        : `The app stopped responding${during} for ${seconds(watchdog)}.`
      // Tests after the one that stopped the app never ran, so list them instead of dropping them.
      const reported = new Set(report.results.map((result) => JSON.stringify(result.path)))
      if (currentTest !== undefined) reported.add(JSON.stringify(currentTest))
      const notRun = collected.filter((path) => reported.has(JSON.stringify(path)) === false)
      const suffix = notRun.length === 0 ? '' : ` ${notRun.length} later test${notRun.length === 1 ? '' : 's'} did not run.`
      const error = { message: reason + suffix, stack: reason + suffix }
      // The test that was running fails; a crash between tests fails the file.
      if (currentTest === undefined) report.errors.push(error)
      else report.results.push({ type: 'test-result', path: currentTest, status: 'failed', duration: performance.now() - testStart, errors: [error] })
      for (const path of notRun) report.results.push({ type: 'test-result', path: path, status: 'skipped', duration: 0, errors: [] })
      report.crashed = true
      break
    }
  }
  report.duration = performance.now() - start
  return report
}

// Keeps the message and the stack frames in the project's own files.
async function formatError(server: HarnessServer, error: SerializedError) {
  const stack = await server.symbolicate(error.stack)
  const lines = stack.split('\n')
  const firstFrame = lines.findIndex((line) => /^\s+at /.test(line))
  const message = firstFrame === -1 ? lines : lines.slice(0, firstFrame)
  const frames = firstFrame === -1 ? [] : lines.slice(firstFrame).filter((line) => {
    return line.includes('node_modules/') === false && line.includes('(../') === false &&
      line.includes(' ../') === false && line.includes('nitro:///') === false &&
      line.trimEnd().endsWith('(native)') === false && line.includes('(address at ') === false
  })
  const body = message.join('\n').split('\n').map((line) => `    ${line}`).join('\n')
  const location = frames.slice(0, 4).map((line) => `      ${dim(line.trim())}`).join('\n')
  return location === '' ? body : `${body}\n\n${location}`
}

function statusIcon(status: TestResultMessage['status']) {
  switch (status) {
    case 'passed': return green('✓')
    case 'failed': return red('✕')
    case 'skipped': return yellow('○')
    case 'todo': return yellow('✎')
  }
}

async function printReport(server: HarnessServer, report: FileReport) {
  const failed = report.errors.length > 0 || report.results.some((result) => result.status === 'failed')
  const label = failed ? failLabel(' FAIL ') : passLabel(' PASS ')
  console.log(`${label} ${bold(report.file.id)} ${dim(`(${seconds(report.duration)})`)}`)
  for (const result of report.results) {
    const name = result.path.join(' › ')
    const duration = result.status === 'passed' || result.status === 'failed' ? dim(` (${Math.round(result.duration)} ms)`) : ''
    console.log(`  ${statusIcon(result.status)} ${result.status === 'skipped' || result.status === 'todo' ? dim(name) : name}${duration}`)
  }
  for (const result of report.results) {
    if (result.status !== 'failed') continue
    console.log(`\n  ${red(`● ${result.path.join(' › ')}`)}\n`)
    for (const error of result.errors) console.log(`${await formatError(server, error)}\n`)
  }
  for (const error of report.errors) {
    console.log(`\n  ${red('● Test file failed')}\n`)
    console.log(`${await formatError(server, error)}\n`)
  }
  if (report.logs.length > 0) {
    console.log(dim('\n  Console output:'))
    for (const log of report.logs) {
      const level = log.level === 'error' ? red(log.level) : log.level === 'warn' ? yellow(log.level) : dim(log.level)
      console.log(`    ${level} ${log.message.split('\n').join('\n      ')}`)
    }
  }
  console.log('')
}

function summaryLine(label: string, counts: [string, number, (text: string) => string][], total: number) {
  const parts = counts.filter(([, count]) => count > 0).map(([name, count, style]) => style(`${count} ${name}`))
  return `${bold(label.padEnd(11))}${parts.join(dim(' | '))} ${dim(`(${total})`)}`
}

/**
 * Bundles the test files, launches the app, runs each file in a fresh runtime, and prints the results.
 * A file that crashes or hangs the app fails, and the app restarts for the next file.
 */
export async function runHarness(options: RunHarnessOptions): Promise<RunSummary> {
  const summary: RunSummary = { files: { passed: 0, failed: 0 }, tests: { passed: 0, failed: 0, skipped: 0, todo: 0 } }
  const files = await findTestFiles(options.root, options.platform, options.patterns, options.ignored)
  if (files.length === 0) {
    const filter = options.patterns.length === 0 ? '' : ` matching ${options.patterns.join(', ')}`
    throw new Error(`No *.harness.ts or *.harness.tsx files${filter} found for ${options.platform}.`)
  }
  const start = performance.now()
  console.log(dim(`Bundling ${files.length} test file${files.length === 1 ? '' : 's'} for ${options.platform}…`))
  const server = await startHarnessServer({ root: options.root, entry: options.entry, platform: options.platform, files: files, reactCompiler: options.reactCompiler, plugins: options.plugins, envFile: options.envFile })
  try {
    console.log(dim(`Launching the app with ${server.url}…\n`))
    await options.launch(server.url, server.port)
    let connected: Connected | undefined
    for (const [index, file] of files.entries()) {
      connected ??= await connect(server, options.launchTimeout)
      const report = await runFile(connected, file, options)
      await printReport(server, report)
      const failed = report.errors.length > 0 || report.results.some((result) => result.status === 'failed')
      summary.files[failed ? 'failed' : 'passed']++
      for (const result of report.results) summary.tests[result.status]++
      if (index === files.length - 1) break
      if (report.crashed) {
        connected.connection.close()
        await options.launch(server.url, server.port)
      } else {
        connected.connection.send({ type: 'reload' })
      }
      connected = undefined
    }
  } finally {
    await server.stop()
  }
  const { tests } = summary
  const totalTests = tests.passed + tests.failed + tests.skipped + tests.todo
  console.log(summaryLine('Test Files', [['failed', summary.files.failed, red], ['passed', summary.files.passed, green]], files.length))
  console.log(summaryLine('Tests', [['failed', tests.failed, red], ['passed', tests.passed, green], ['skipped', tests.skipped, yellow], ['todo', tests.todo, yellow]], totalTests))
  console.log(`${bold('Time'.padEnd(11))}${seconds(performance.now() - start)}`)
  return summary
}
