import 'nitro-ui-runtime'
import { PerformanceAnalytics } from '@callstack/nitro-performance-analytics'
import { useEffect, useState } from 'react'
import { Appearance, Application, renderRoot, ViewController, Window, type WindowScene } from 'nitro-ui-renderer'
import { finishCollection, resetCollection } from '../../../../packages/nitro-ui-harness/src/collect'
import { execute, serializeError } from '../../../../packages/nitro-ui-harness/src/execute'
import { restoreAllMocks } from '../../../../packages/nitro-ui-harness/src/mock'
import type { TestResultMessage } from '../../../../packages/nitro-ui-harness/src/protocol'
import { cleanup, HarnessRoot } from '../../../../packages/nitro-ui-harness/src/render'
import { captureUncaughtErrors, takeUncaughtErrors } from '../../../../packages/nitro-ui-harness/src/uncaught'
import { registerSuite } from './scenarios/suite'
import { PaintContent } from './scenarios/paint'
import { fixtureSha256, suiteSha256 } from './provenance'
import { post, registerWorkloads, resultHost } from './workloads'

async function run(scene: WindowScene, showHarness: () => void) {
  const config = await fetch(`${resultHost}/config`)
  const text = await config.text()
  const [nonce, count, mode, sceneURLs, viewSize] = text.split(' ')
  if (nonce === undefined || count === undefined) throw new Error('Missing benchmark configuration')

  try {
    if (__DEV__) throw new Error('The benchmark requires a production bundle')
    const framework: unknown = Reflect.get(globalThis, '__nitroUIFramework')
    if (typeof framework !== 'object' || framework === null || !('id' in framework) || typeof framework.id !== 'string') {
      throw new Error('The benchmark requires the compiled Static Hermes framework')
    }
    const readPasses = Number(count)
    if (!Number.isSafeInteger(readPasses) || readPasses < 1) throw new Error('Invalid MMKV pass count')
    if (mode === 'suite' || mode === 'paint') {
      const current = Appearance.getColorScheme()
      await post('/startup-paint', { nonce: nonce, colorScheme: current })
      const next = current === 'light' ? 'dark' : 'light'
      Appearance.setColorScheme(next)
      await post('/theme-paint', { nonce: nonce, colorScheme: next })
    }

    const report = {
      nonce: nonce, fixtureSha256: fixtureSha256, suiteSha256: suiteSha256,
      staticFrameworkId: framework.id, readPasses: readPasses,
    }
    if (mode === 'paint') {
      await post('/complete', { ...report, tests: [], fileErrors: [] })
      return
    }

    showHarness()
    captureUncaughtErrors()
    const root = resetCollection()
    const register: (nonce: string, passes: number, counters: boolean) => void = registerWorkloads
    register(nonce, readPasses, mode === 'counters' || mode === 'suite')
    if (mode === 'suite') registerSuite(nonce, sceneURLs === 'true' ? scene : undefined, viewSize === 'true')
    finishCollection()
    const tests: TestResultMessage[] = []
    const fileErrors = await execute(root, {
      testTimeout: 60_000,
      testNamePattern: undefined,
      async onTestStart() {},
      async onTestResult(path, status, duration, errors) {
        tests.push({ type: 'test-result', path: path, status: status, duration: duration, errors: errors })
      },
      async afterEachTest() {
        restoreAllMocks()
        await cleanup()
      },
      takeUncaughtErrors: () => takeUncaughtErrors(serializeError),
    })
    await post('/complete', { ...report, tests: tests, fileErrors: fileErrors })
  } catch (error) {
    const detail = serializeError(error)
    await post('/failure', { nonce: nonce, error: detail })
  }
}

function BenchmarkRoot({ scene }: { scene: WindowScene }) {
  const [harness, setHarness] = useState(false)
  useEffect(() => {
    run(scene, () => setHarness(true)).catch((error: unknown) => console.error(error))
  }, [scene])
  return harness ? <HarnessRoot /> : <PaintContent />
}

Application.registerRoot((scene) => {
  PerformanceAnalytics.init({
    host: resultHost,
    apiKey: 'ps_local_benchmark',
    sampleIntervalMs: 60_000,
    autoInjectFCP: true,
    enableTouchTracking: false,
  })
  const controller = new ViewController()
  controller.view.setBackgroundColor(0xffffffff)
  renderRoot(<BenchmarkRoot scene={scene} />, controller)
  return new Window(scene, controller)
})
