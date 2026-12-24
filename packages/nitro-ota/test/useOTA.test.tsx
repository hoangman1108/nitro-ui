import { expect, mock, test } from 'bun:test'
import { act, useEffect } from 'react'
import type { EdgeInsets } from '../../nitro-ui-renderer/src/specs/EdgeInsets'
import type { ListenerSubscription } from '../../nitro-ui-renderer/src/specs/ListenerSubscription'
import type { Size } from '../../nitro-ui-renderer/src/specs/Size'
import type { ModifierKey, ViewController } from '../../nitro-ui-renderer/src/specs/ViewController.nitro'
import { FakeView } from '../../nitro-ui-renderer/test/listHarness'
import type { NativeOTAState } from '../src/specs/OTANative.nitro'
import type { OTANativeBridge, OTATelemetryEvent, UpdateDriver, UpdatePlan } from '../src/types'

if (!('__DEV__' in globalThis)) {
  Object.defineProperty(globalThis, '__DEV__', { value: true, configurable: true })
}
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true })

mock.module('../src/specs/OTANative.nitro', () => ({ OTANative: {} }))

const { renderRoot } = await import('../../nitro-ui-renderer/src/renderRoot')
const { OTAClient } = await import('../src/otaClient')
const { useOTA } = await import('../src/useOTA')

class StubViewController implements ViewController {
  readonly view: FakeView
  readonly keyboardInset = 0
  readonly memorySize = 0
  readonly name = 'StubViewController'

  constructor() {
    this.view = new FakeView('root')
  }

  addOnKeyboardInsetChangedListener(_listener: (inset: number) => void): ListenerSubscription {
    return { remove: () => {} }
  }

  addOnSafeAreaInsetsChangedListener(_listener: (insets: EdgeInsets) => void): ListenerSubscription {
    return { remove: () => {} }
  }

  addOnSizeChangedListener(_listener: (size: Size) => void): ListenerSubscription {
    return { remove: () => {} }
  }

  present(_other: ViewController, _animated: boolean, completion: () => void): void {
    completion()
  }

  dismiss(_animated: boolean, completion: () => void): void {
    completion()
  }

  setBackgroundColor(_color: number): void {}
  setTitle(_title: string): void {}
  setKeyCommands(_commands: ReadonlyArray<{ input: string; modifierFlags: number }>): void {}
  addOnKeyCommandListener(_listener: (index: number) => void): ListenerSubscription {
    return { remove: () => {} }
  }
  addOnKeyPressedListener(_key: string, _modifiers: ModifierKey[], _onPress: () => void): ListenerSubscription {
    return { remove: () => {} }
  }
  dispose(): void {}
  equals(_other: ViewController): boolean {
    return false
  }
}

function makeStubBridge(): { bridge: OTANativeBridge; confirmCalls: () => number } {
  let confirmCount = 0
  const state: NativeOTAState = {
    embeddedBuildId: 'build-1',
    embeddedAssetNames: ['nitro_image_embedded'],
    embeddedChannel: '',
    embeddedBaseSha256: 'a'.repeat(64),
    embeddedBuiltAt: '2026-01-01T00:00:00.000Z',
    fingerprint: 'fp-ios-1',
    frameworkId: 'fw-1',
    hbcVersion: 100,
    installId: 'install-1',
    lastSeenCatalogVersion: 0,
    runningReleaseId: 'rel_1',
    activeReleaseId: '',
    stagedReleaseId: '',
    previousHealthyReleaseId: '',
    launchState: 'launching',
    launchAttempts: 1,
    failedReleaseIds: [],
  }
  const bridge: OTANativeBridge = {
    getState: () => ({ ...state, failedReleaseIds: [...state.failedReleaseIds] }),
    hasObject: () => false,
    stageRawBytes: async () => {},
    stageCompressedLaunchAsset: async () => {},
    applyPatchAndStageLaunchAsset: async () => {},
    commitStagedRelease: () => {},
    confirmLaunchReady: () => {
      confirmCount += 1
      state.launchState = 'healthy'
      return true
    },
    reportLaunchError: () => {},
    rollbackToEmbedded: () => {},
    rollbackToRelease: () => false,
    applyRevocations: () => false,
    getLastSeenCatalogVersion: () => 0,
    updateLastSeenCatalogVersion: () => {},
    collectGarbage: () => 0,
  }
  return { bridge: bridge, confirmCalls: () => confirmCount }
}

test('useOTA({ checkOnMount: true }) checks exactly once on mount and defaults autoConfirm to false', async () => {
  let checkCalls = 0
  const driver: UpdateDriver = {
    name: 'stub',
    async checkForUpdate(): Promise<UpdatePlan> {
      checkCalls += 1
      return { kind: 'noop' }
    },
  }
  const stub = makeStubBridge()
  const client = new OTAClient()
  client.configure({
    driver: driver,
    platform: 'ios',
    nativeBridge: stub.bridge,
  })

  let latestStatus = ''
  let confirmFn: (() => boolean) | undefined

  function Harness() {
    const ota = useOTA({ client: client, checkOnMount: true })
    latestStatus = ota.status
    confirmFn = ota.confirmReady
    return null
  }

  const controller = new StubViewController()
  await act(async () => {
    renderRoot(<Harness />, controller)
  })
  // Allow any potential re-render loop ticks to settle.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60))
  })

  expect(checkCalls).toBe(1)
  expect(latestStatus).toBe('up-to-date')
  expect(stub.confirmCalls()).toBe(0)

  // Manual confirmReady works explicitly.
  await act(async () => {
    expect(confirmFn?.()).toBe(true)
  })
  expect(stub.confirmCalls()).toBe(1)
})

test('the documented root effect is safe in builds without an OTA identity', async () => {
  const stub = makeStubBridge()
  stub.bridge.getState = () => undefined
  const client = new OTAClient()
  const check = mock(async (): Promise<UpdatePlan> => ({ kind: 'noop' }))
  client.configure({
    driver: { name: 'stub', checkForUpdate: check },
    platform: 'android',
    nativeBridge: stub.bridge,
  })

  let confirmed: boolean | undefined
  let latestStatus = ''
  function Harness() {
    const { status, confirmReady } = useOTA({ client: client, checkOnMount: true })
    latestStatus = status
    useEffect(() => {
      confirmed = confirmReady()
    }, [confirmReady])
    return null
  }

  const controller = new StubViewController()
  await act(async () => {
    renderRoot(<Harness />, controller)
  })
  expect(confirmed).toBe(false)
  expect(latestStatus).toBe('up-to-date')
  expect(check).not.toHaveBeenCalled()
  const confirmations = stub.confirmCalls()
  expect(confirmations).toBe(0)
  const plan = await client.checkForUpdate()
  expect(plan).toEqual({ kind: 'noop' })
  const result = await client.downloadAndStage(plan)
  expect(result.applied).toBe(false)
})

test('a noop check keeps a staged update ready until it is cleared', async () => {
  const stub = makeStubBridge()
  const state = stub.bridge.getState()
  if (state === undefined) throw new Error('Missing fixture state')
  state.stagedReleaseId = 'rel_2'
  stub.bridge.getState = () => state
  const client = new OTAClient()
  client.configure({
    driver: { name: 'stub', checkForUpdate: async () => ({ kind: 'noop' }) },
    platform: 'ios',
    nativeBridge: stub.bridge,
  })
  let latestStatus = ''
  let check: (() => Promise<UpdatePlan | undefined>) | undefined
  function Harness() {
    const ota = useOTA({ client: client, checkOnMount: true })
    latestStatus = ota.status
    check = ota.checkForUpdate
    return null
  }

  const controller = new StubViewController()
  await act(async () => {
    renderRoot(<Harness />, controller)
  })
  expect(latestStatus).toBe('ready')
  state.stagedReleaseId = ''
  await act(async () => {
    await check?.()
  })
  expect(latestStatus).toBe('up-to-date')
})

test('state lookup failures emit check errors before channel selection', async () => {
  const stub = makeStubBridge()
  stub.bridge.getState = () => {
    throw new Error('Cannot read OTA storage')
  }
  const events: OTATelemetryEvent[] = []
  const client = new OTAClient()
  client.configure({
    driver: { name: 'stub', checkForUpdate: async () => ({ kind: 'noop' }) },
    nativeBridge: stub.bridge,
    platform: 'ios',
    onEvent: (event) => events.push(event),
  })
  const check = client.checkForUpdate()
  await expect(check).rejects.toThrow('Cannot read OTA storage')
  expect(events).toEqual([{ type: 'error', phase: 'check', message: 'Cannot read OTA storage' }])
})
