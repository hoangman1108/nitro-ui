import { z } from 'zod'
import { driveInteraction } from './drive'

const argsSchema = z.tuple([
  z.string(), z.enum(['com.margelo.nitroui.example.baseline', 'com.margelo.nitroui.example.candidate']),
  z.string(), z.coerce.number().int().positive().optional(), z.enum(['timing', 'counters', 'suite', 'paint']).optional(),
])
const [serial, applicationId, output, readPasses = 128, mode = 'timing'] = argsSchema.parse(process.argv.slice(2))
const measurePaint = mode === 'suite' || mode === 'paint'
const nonce = crypto.randomUUID()
const base = z.object({ nonce: z.literal(nonce) })
const beforeSchema = base.extend({ requestedAt: z.number() })
const counterSchema = z.object({
  name: z.string(),
  elapsedMs: z.number().positive(),
  countersAvailable: z.literal(true),
  cycles: z.number().int().positive(),
  instructions: z.number().int().positive(),
  timeEnabledNs: z.number().int().positive(),
  timeRunningNs: z.number().int().positive(),
  threadCpuMs: z.number().positive(),
  threadId: z.number().int().positive(),
}).refine((counter) => counter.timeRunningNs <= counter.timeEnabledNs, 'Invalid PMU scheduling times')
// Keep the on-disk representation shared with previously recorded calibration runs.
const recordedWindow = counterSchema.transform((window) => ({
  name: window.name, elapsedMs: window.elapsedMs, tid: window.threadId, threadCpuMs: window.threadCpuMs,
  cycles: window.cycles, instructions: window.instructions, enabledNs: window.timeEnabledNs, runningNs: window.timeRunningNs,
}))
const timingFields = base.extend({
  startedAt: z.number(), endedAt: z.number(), mmkvReadMs: z.number().positive(), renderUpdateMs: z.number().positive(),
})
const timingSchema = z.union([
  timingFields.extend({ mmkvCounters: recordedWindow, renderCounters: recordedWindow }),
  timingFields.extend({ mmkvCounters: z.undefined().optional(), renderCounters: z.undefined().optional() }),
])
const errorSchema = z.object({ message: z.string(), stack: z.string() })
const completedSchema = base.extend({
  tests: z.array(z.object({ status: z.string(), errors: z.array(errorSchema), path: z.array(z.string()), duration: z.number() })),
  fileErrors: z.array(errorSchema),
  fixtureSha256: z.string().regex(/^[a-f0-9]{64}$/),
  suiteSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  staticFrameworkId: z.string().regex(/^[a-f0-9]{64}$/),
  readPasses: z.literal(readPasses),
})
const sampleSchema = z.looseObject({
  type: z.string(),
  timestamp: z.number(),
  metrics: z.record(z.string(), z.number()),
  dimensions: z.record(z.string(), z.string()).optional(),
})
const sessionSchema = z.looseObject({
  sessionId: z.string().uuid(),
  samples: z.array(sampleSchema),
})
const paintRequest = base.extend({ colorScheme: z.enum(['light', 'dark']) })
const imageCacheRequest = base.extend({ color: z.enum(['red', 'blue']), count: z.number().int().positive() })
const scrollContentRequest = base.extend({ height: z.number().int().positive() })
const hapticsRequest = base.extend({ rounds: z.number().int().positive() })

async function adb(...command: string[]) {
  const proc = Bun.spawn(['adb', '-s', serial, ...command], { stdout: 'pipe', stderr: 'inherit' })
  const stream = new Response(proc.stdout)
  const contents = await stream.text()
  const code = await proc.exited
  if (code !== 0) {
    const diagnostic = contents.trim().slice(0, 500)
    throw new Error(`adb ${command.join(' ')} exited with ${code}: ${diagnostic}`)
  }
  return contents.trim()
}

async function readSnapshot(paintCount = 0) {
  const receiver = `${applicationId}/com.margelo.nitroui.example.BenchmarkSnapshot`
  const response = await adb('shell', 'am', 'broadcast', '--receiver-foreground', '-n', receiver, '--ei', 'paint-count', String(paintCount))
  const result = /^Broadcast completed: result=0(?:, data="([A-Za-z0-9+/=]+)")?$/m.exec(response)
  if (result === null) throw new Error(`Android rejected the SDK snapshot request: ${response.slice(0, 300)}`)
  const encoded = result[1]
  if (encoded === undefined) return undefined
  const bytes = Buffer.from(encoded, 'base64')
  const content = bytes.toString('utf8')
  const json: unknown = JSON.parse(content)
  return sessionSchema.parse(json)
}

/** Asks the app until its native views are in the state the extras describe. */
async function awaitNativeState(extras: string[], failure: string) {
  const receiver = `${applicationId}/com.margelo.nitroui.example.BenchmarkSnapshot`
  const deadline = performance.now() + 8_000
  while (performance.now() < deadline) {
    const response = await adb('shell', 'am', 'broadcast', '--receiver-foreground', '-n', receiver, ...extras)
    if (/^Broadcast completed: result=0, data="ready"$/m.test(response)) return
    await Bun.sleep(16)
  }
  throw new Error(failure)
}

async function verifyImageCache(color: string, count: number) {
  await awaitNativeState(
    ['--es', 'image-cache-color', color, '--ei', 'image-cache-count', String(count)],
    `Expected ${count} visible native images showing the cached ${color} pixels`,
  )
}

async function verifyScrollContent(height: number) {
  await awaitNativeState(
    ['--ei', 'scroll-content-height', String(height)],
    `Expected the native scroll view to scroll over content ${height} points tall`,
  )
}

async function hapticFeedbackHistory() {
  const dump = await adb('shell', 'dumpsys', 'vibrator_manager')
  const caller = ` ${applicationId} (uid=`
  return dump.split('\n').filter((line) => line.includes(caller) && line.includes('reason: performHapticFeedback('))
}

/** The `HapticFeedbackConstants` that `Haptics` plays for one round of the haptics scenario on this device. */
async function expectedHapticFeedback(rounds: number) {
  const sdk = Number(await adb('shell', 'getprop', 'ro.build.version.sdk'))
  const impacts = [6, 1, 0, 6, 1]
  const notifications = sdk >= 30 ? [16, 0, 17] : [6, 0, 0]
  const selection = sdk >= 34 ? 26 : 4
  const round = [...impacts, ...notifications, selection]
  return Array.from({ length: rounds }, () => round).flat()
}

let hapticsBefore: Set<string> | undefined

/**
 * The vibrator service records a vibration when it ends, and a newer one ends the one playing, so the history keeps
 * neither the call order nor the last calls until they finish. Compares sorted constants until every call is there.
 */
async function verifyHaptics(rounds: number) {
  if (hapticsBefore === undefined) throw new Error('Missing the vibration history from before the haptics scenario')
  const before = hapticsBefore
  const expected = (await expectedHapticFeedback(rounds)).sort((a, b) => a - b).join(',')
  let played = ''
  const deadline = performance.now() + 8_000
  while (performance.now() < deadline) {
    const added = (await hapticFeedbackHistory()).filter((line) => !before.has(line))
    const constants = added.map((line) => Number(/performHapticFeedback\(constant=(\d+)\)/.exec(line)?.[1]))
    played = constants.sort((a, b) => a - b).join(',')
    if (played === expected) return
    await Bun.sleep(16)
  }
  throw new Error(`Expected the vibrator to record haptic feedback ${expected}, it recorded ${played}`)
}

async function snapshotAtOrAfter(timestamp: number) {
  const deadline = performance.now() + 15_000
  while (performance.now() < deadline) {
    const sdk = await readSnapshot()
    if (sdk !== undefined) {
      const cpu = sdk.samples.findLast((s) => s.type === 'cpu' && s.timestamp >= timestamp)
      if (cpu !== undefined) return { sdk: sdk, cpu: cpu }
    }
    await Bun.sleep(100)
  }
  throw new Error('The SDK did not produce the requested CPU sample')
}

function findPaint(samples: z.infer<typeof sampleSchema>[], name: string) {
  const entries = samples.filter((entry) => entry.type === 'performance' && entry.dimensions?.entryName === name)
  if (entries.length > 1) throw new Error(`The SDK returned more than one ${name} measurement`)
  return entries[0]
}

async function paintSnapshot(firstName: string, readyName: string, colorScheme: string, paintCount: number) {
  const deadline = performance.now() + 8_000
  while (performance.now() < deadline) {
    const sdk = await readSnapshot(paintCount)
    if (sdk !== undefined) {
      const first = findPaint(sdk.samples, firstName)
      const ready = findPaint(sdk.samples, readyName)
      if (first !== undefined && ready !== undefined) {
        const firstScheme = first.dimensions?.colorScheme
        if (firstName === 'app.fcp' && first.dimensions?.appStartType !== 'cold') {
          throw new Error('The SDK did not classify the paint sample as a cold start')
        }
        if ((firstName === 'theme.firstDraw' && firstScheme !== colorScheme) || ready.dimensions?.colorScheme !== colorScheme) {
          throw new Error(`Expected native paint in ${colorScheme} mode`)
        }
        const duration = z.number().positive()
        const firstMs = duration.parse(first.metrics.performanceDurationMs)
        const readyMs = duration.parse(ready.metrics.performanceDurationMs)
        if (firstName === 'theme.firstDraw' && readyMs < firstMs) throw new Error('The theme settled before its first draw')
        return { firstMs: firstMs, readyMs: readyMs, sdk: sdk, colorScheme: colorScheme }
      }
    }
    await Bun.sleep(100)
  }
  throw new Error(`The SDK did not produce ${firstName} and ${readyName} in ${colorScheme} mode`)
}

type Snapshot = Awaited<ReturnType<typeof snapshotAtOrAfter>>

function measure(before: Snapshot, after: Snapshot, timings: z.infer<typeof timingSchema>) {
  if (before.sdk.sessionId !== after.sdk.sessionId || before.cpu.timestamp > timings.startedAt || timings.startedAt > timings.endedAt) {
    throw new Error('The SDK snapshots do not bracket this workload in one session')
  }
  const memory = after.sdk.samples.find((s) => s.type === 'memory' && s.timestamp === after.cpu.timestamp)
  const processPssBytes = z.number().positive().parse(memory?.metrics.processPssBytes)
  const start = z.number().nonnegative().parse(before.cpu.metrics.cpuTotalTimeMs)
  const end = z.number().positive().parse(after.cpu.metrics.cpuTotalTimeMs)
  const processCpuMs = end - start
  if (processCpuMs <= 0) throw new Error('SDK process CPU counter did not advance')
  const mmkv = timings.mmkvCounters
  const render = timings.renderCounters
  const metrics = {
    mmkvReadMs: timings.mmkvReadMs,
    renderUpdateMs: timings.renderUpdateMs,
    processCpuMs: processCpuMs,
    processPssBytes: processPssBytes,
  }
  const window = { startedAt: timings.startedAt, endedAt: timings.endedAt, sdkStartedAt: before.cpu.timestamp, sdkEndedAt: after.cpu.timestamp }
  const readings = { metrics: metrics, window: window, sdk: after.sdk }
  if (mmkv === undefined || render === undefined) {
    if (mode !== 'timing') throw new Error('The selected fixture did not return PerformanceAnalytics thread counters')
    return readings
  }
  if (mmkv.name !== 'mmkv' || render.name !== 'render') throw new Error('Unexpected PerformanceAnalytics window names')
  return {
    ...readings,
    counters: { mmkv: mmkv, render: render },
    metrics: {
      ...metrics,
      mmkvCycles: mmkv.cycles,
      mmkvInstructions: mmkv.instructions,
      mmkvThreadCpuMs: mmkv.threadCpuMs,
      renderCycles: render.cycles,
      renderInstructions: render.instructions,
      renderThreadCpuMs: render.threadCpuMs,
    },
  }
}

const viewSize = process.env.NITRO_BENCHMARK_VIEW_SIZE === '1'
const sizeScenarios: 'view-size'[] = viewSize ? ['view-size'] : []
const measuredScenarioNames = [
  'mount', 'update', 'android-view-layout', ...sizeScenarios, 'image-cache-rebind', 'list-equivalent-update', 'box-shadow-mount', 'scroll-view-text-mount',
  'scroll-view-content-update', 'memoized-rerender', 'ota-native-bridge', 'linkingCanOpenURL', 'haptics',
] as const
const photoActions = ['images', 'hardware-images'] as const
// The comparison runs the same suite on both revisions. Only opt in when both have scene URL delivery.
const sceneURLs = process.env.NITRO_BENCHMARK_SCENE_URLS === '1'
const sceneActions: 'links'[] = sceneURLs ? ['links'] : []
const interactionNames = ['text-input', 'self-sizing-input', 'scroll', 'pan-in-scroll', 'pan-with-scroll', ...photoActions, ...sceneActions] as const
const scenarioNames = [...measuredScenarioNames, ...interactionNames] as const
type ScenarioName = typeof scenarioNames[number]
type SdkWindow = z.infer<typeof recordedWindow>
type NativeInteraction = Awaited<ReturnType<typeof driveInteraction>>
type ScenarioReading = { window: SdkWindow, frames?: NativeInteraction['frames'], readings?: NativeInteraction['readings'] }
const scenarios: Partial<Record<ScenarioName, ScenarioReading>> = {}
let nextScenario = 0

function beginScenario(name: ScenarioName) {
  if (mode !== 'suite' || scenarioNames[nextScenario] !== name || readings === undefined) {
    throw new Error(`Unexpected benchmark scenario: ${name}`)
  }
  nextScenario++
}

function suiteMetrics() {
  const metrics: Record<string, number> = {}
  for (const name of scenarioNames) {
    const sample = scenarios[name]
    if (sample === undefined) throw new Error(`Missing benchmark scenario: ${name}`)
    let key: string
    if (name === 'text-input') key = 'textInput'
    else if (name === 'self-sizing-input') key = 'selfSizingInput'
    else if (name === 'pan-in-scroll') key = 'panInScroll'
    else if (name === 'pan-with-scroll') key = 'panWithScroll'
    else if (name === 'android-view-layout') key = 'androidViewLayout'
    else if (name === 'view-size') key = 'viewSize'
    else if (name === 'image-cache-rebind') key = 'imageCacheRebind'
    else if (name === 'list-equivalent-update') key = 'listEquivalentUpdate'
    else if (name === 'box-shadow-mount') key = 'boxShadowMount'
    else if (name === 'scroll-view-text-mount') key = 'scrollViewTextMount'
    else if (name === 'scroll-view-content-update') key = 'scrollViewContentUpdate'
    else if (name === 'memoized-rerender') key = 'memoizedRerender'
    else if (name === 'hardware-images') key = 'hardwareImages'
    else key = name
    const window = sample.window
    if (window.enabledNs !== window.runningNs) throw new Error(`Incomplete hardware counter coverage for ${name}`)
    metrics[key + 'ElapsedMs'] = window.elapsedMs
    metrics[key + 'ThreadCpuMs'] = window.threadCpuMs
    metrics[key + 'Cycles'] = window.cycles
    metrics[key + 'Instructions'] = window.instructions
    const frames = sample.frames
    if (frames !== undefined) {
      metrics[key + 'TotalFrames'] = frames.totalFrames
      metrics[key + 'JankyFrames'] = frames.jankyFrames
      metrics[key + 'DroppedReports'] = frames.droppedReports
      metrics[key + 'TotalFrameTimeMs'] = frames.totalFrameTimeMs
      metrics[key + 'DeadlineOverrunMs'] = frames.deadlineOverrunMs
      metrics[key + 'JankPct'] = 100 * frames.jankyFrames / frames.totalFrames
    }
    for (const [reading, value] of Object.entries(sample.readings ?? {})) {
      metrics[key + reading.charAt(0).toUpperCase() + reading.slice(1)] = value
    }
  }
  return metrics
}

let before: Snapshot | undefined
let readings: ReturnType<typeof measure> | undefined
let startupPaint: Awaited<ReturnType<typeof paintSnapshot>> | undefined
let themePaint: Awaited<ReturnType<typeof paintSnapshot>> | undefined
const completion = Promise.withResolvers<z.infer<typeof completedSchema> | Error>()
const receiver = Bun.serve({
  hostname: '127.0.0.1', port: 0, idleTimeout: 60, maxRequestBodySize: 8 * 1024 * 1024,
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === '/config' && request.method === 'GET') return new Response(`${nonce} ${readPasses} ${mode} ${sceneURLs} ${viewSize}`)
    if (request.method !== 'POST') return new Response(null, { status: 405 })
    if (url.pathname === '/api/v1/sessions') return new Response(null, { status: 201 })
    try {
      const json: unknown = await request.json()
      switch (url.pathname) {
        case '/startup-paint': {
          if (!measurePaint || startupPaint !== undefined) throw new Error('Unexpected startup paint request')
          const { colorScheme } = paintRequest.parse(json)
          startupPaint = await paintSnapshot('app.fcp', 'app.lcp', colorScheme, 1)
          break
        }
        case '/theme-paint': {
          if (startupPaint === undefined || themePaint !== undefined) throw new Error('Unexpected theme paint request')
          const { colorScheme } = paintRequest.parse(json)
          if (colorScheme === startupPaint.colorScheme) throw new Error('The benchmark did not request a different color scheme')
          themePaint = await paintSnapshot('theme.firstDraw', 'theme.ready', colorScheme, 2)
          if (themePaint.sdk.sessionId !== startupPaint.sdk.sessionId) throw new Error('The theme switch restarted the benchmark process')
          break
        }
        case '/before': {
          const start = beforeSchema.parse(json)
          before = await snapshotAtOrAfter(start.requestedAt)
          break
        }
        case '/result': {
          if (before === undefined) throw new Error('Missing initial SDK sample')
          const timings = timingSchema.parse(json)
          const after = await snapshotAtOrAfter(timings.endedAt)
          readings = measure(before, after, timings)
          break
        }
        case '/scenario': {
          const record = base.extend({ name: z.enum(measuredScenarioNames), window: recordedWindow }).parse(json)
          beginScenario(record.name)
          if (record.name !== record.window.name) throw new Error('The benchmark window name differs from the scenario')
          scenarios[record.name] = { window: record.window }
          break
        }
        case '/verify-image-cache': {
          const request = imageCacheRequest.parse(json)
          if (mode !== 'suite' || scenarioNames[nextScenario] !== 'image-cache-rebind') {
            throw new Error('Unexpected image cache verification request')
          }
          await verifyImageCache(request.color, request.count)
          break
        }
        case '/verify-scroll-content': {
          const request = scrollContentRequest.parse(json)
          if (mode !== 'suite' || scenarioNames[nextScenario] !== 'scroll-view-content-update') {
            throw new Error('Unexpected scroll content verification request')
          }
          await verifyScrollContent(request.height)
          break
        }
        case '/haptics-history': {
          base.parse(json)
          if (mode !== 'suite' || scenarioNames[nextScenario] !== 'haptics') throw new Error('Unexpected haptics history request')
          hapticsBefore = new Set(await hapticFeedbackHistory())
          break
        }
        case '/verify-haptics': {
          const request = hapticsRequest.parse(json)
          if (mode !== 'suite' || scenarioNames[nextScenario] !== 'haptics') throw new Error('Unexpected haptics verification request')
          await verifyHaptics(request.rounds)
          break
        }
        case '/drive': {
          const request = base.extend({ action: z.enum(interactionNames) }).parse(json)
          beginScenario(request.action)
          const record = await driveInteraction(adb, applicationId, request.action)
          const window = recordedWindow.parse(record.window)
          scenarios[request.action] = { window: window, frames: record.frames, readings: record.readings }
          break
        }
        case '/verify-photos': {
          const request = base.extend({ action: z.enum(photoActions), hardwareBitmaps: z.number().int().nonnegative() }).parse(json)
          const shown = scenarios[request.action]?.readings?.hardwareBitmaps
          if (shown !== request.hardwareBitmaps) {
            throw new Error(`Expected ${request.hardwareBitmaps} photos in graphics memory for ${request.action}, the image views show ${shown}`)
          }
          break
        }
        case '/complete': {
          const report = completedSchema.parse(json)
          completion.resolve(report)
          break
        }
        case '/failure': {
          const failure = base.extend({ error: errorSchema }).parse(json)
          throw new Error(failure.error.stack)
        }
        default:
          return new Response(null, { status: 404 })
      }
      return new Response('OK')
    } catch (error) {
      const cause = error instanceof Error ? error : new Error(String(error))
      completion.resolve(cause)
      return new Response(cause.message, { status: 500 })
    }
  },
})

const devicePort = 'tcp:9875'
const deadline = setTimeout(() => completion.resolve(new Error('Release benchmark timed out')), 120_000)
try {
  await adb('reverse', devicePort, `tcp:${receiver.port}`)
  const activity = measurePaint ? 'BenchmarkPaintActivity' : 'MainActivity'
  const component = `${applicationId}/com.margelo.nitroui.example.${activity}`
  await adb('shell', 'am', 'start', '-W', '-S', '-n', component)
  const report = await completion.promise
  if (report instanceof Error) throw report
  let expectedTests = 1
  if (mode === 'suite') expectedTests = scenarioNames.length + 1
  if (mode === 'paint') expectedTests = 0
  if (report.tests.length !== expectedTests || report.tests.some((test) => test.status !== 'passed') || report.fileErrors.length !== 0) {
    throw new Error(`Harness failed: ${JSON.stringify(report)}`)
  }
  if (mode !== 'paint' && readings === undefined) throw new Error('The release benchmark finished without SDK readings')
  const extended = mode === 'suite' ? suiteMetrics() : {}
  const metrics = { ...readings?.metrics, ...extended }
  if (startupPaint !== undefined && themePaint !== undefined) {
    Object.assign(metrics, {
      startupFcpMs: startupPaint.firstMs,
      startupLcpMs: startupPaint.readyMs,
      themeFirstDrawMs: themePaint.firstMs,
      themeReadyMs: themePaint.readyMs,
    })
  } else if (measurePaint) {
    throw new Error('The benchmark finished without both paint readings')
  }
  if (mode === 'suite' && readings !== undefined && 'counters' in readings) {
    for (const sample of Object.values(readings.counters)) {
      if (sample.runningNs !== sample.enabledNs) throw new Error(`Incomplete hardware counter coverage for ${sample.name}`)
    }
  }
  const serialized = JSON.stringify({
    ...report, ...readings, metrics: metrics, scenarios: mode === 'suite' ? scenarios : undefined,
    startupColorScheme: startupPaint?.colorScheme,
    themeColorScheme: themePaint?.colorScheme,
    paintSdk: mode === 'paint' ? themePaint?.sdk : undefined,
  })
  await Bun.write(output, serialized)
} finally {
  clearTimeout(deadline)
  await receiver.stop()
  await adb('reverse', '--remove', devicePort)
}
