import { afterEach, expect, mock, test } from 'bun:test'
import type { HybridObject } from 'nitro-core'
import type { EdgeInsets } from '../src/specs/EdgeInsets'
import type { ListenerSubscription } from '../src/specs/ListenerSubscription'
import type { Size } from '../src/specs/Size'
import type { ModifierKey, ViewController } from '../src/specs/ViewController.nitro'
import { FakeView } from './listHarness'

const { renderRoot } = await import('../src/renderRoot')

class FakeViewController implements ViewController {
  readonly view: FakeView
  readonly keyboardInset = 0
  readonly memorySize = 0
  readonly name = 'FakeViewController'
  private readonly sizeListeners = new Set<(size: Size) => void>()

  constructor() {
    this.view = new FakeView('root')
  }

  addOnKeyboardInsetChangedListener(_listener: (inset: number) => void): ListenerSubscription {
    return { remove: () => {} }
  }

  addOnSafeAreaInsetsChangedListener(_listener: (insets: EdgeInsets) => void): ListenerSubscription {
    return { remove: () => {} }
  }

  addOnSizeChangedListener(listener: (size: Size) => void): ListenerSubscription {
    this.sizeListeners.add(listener)
    return {
      remove: () => {
        this.sizeListeners.delete(listener)
      },
    }
  }

  present(_other: ViewController, _animated: boolean, completion: () => void): void {
    completion()
  }

  dismiss(_animated: boolean, completion: () => void): void {
    completion()
  }

  addOnKeyPressedListener(_key: string, _modifiers: ModifierKey[], _onPress: () => void): ListenerSubscription {
    return { remove: () => {} }
  }

  dispose(): void {}

  equals(other: HybridObject): boolean {
    return other === this
  }
}

const originalConsoleError = console.error
const originalReporter = globalThis.reportError

afterEach(() => {
  globalThis.reportError = originalReporter
  console.error = originalConsoleError
})

test('renderRoot reports an uncaught render error once with its original value', async () => {
  console.error = mock(() => {})
  const failure = new Error('render failed')
  const received: unknown[] = []
  globalThis.reportError = (error: unknown) => {
    received.push(error)
  }
  function BrokenComponent(): null {
    throw failure
  }
  const controller = new FakeViewController()
  const unmount = renderRoot(<BrokenComponent />, controller)
  await Bun.sleep(25)
  unmount()
  expect(received).toEqual([failure])
})
