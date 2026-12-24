import { expect, test } from 'bun:test'
import { Activity, Suspense, useState } from 'react'
import type { Size } from '../src/specs/Size'
import { Text, View, fakeView, mount, texts } from './listHarness'

const { useViewSize } = await import('../src/hooks/useViewSize')

test('useViewSize tracks the attached ref and releases it on replacement, detach and unmount', () => {
  const tree = mount()
  const sizes: (Size | undefined)[] = []
  function Probe({ target }: { target?: string }) {
    const { ref, size } = useViewSize()
    sizes.push(size)
    return <View>{target !== undefined && <View key={target} ref={ref} />}</View>
  }

  tree.render(<Probe target="first" />)
  const parent = fakeView(tree.root.children[0])
  const first = fakeView(parent.children[0])
  expect(sizes).toEqual([undefined, { width: 320, height: 60 }])
  expect(first.sizeListeners.size).toBe(1)
  const [listener] = first.sizeListeners
  if (listener === undefined) throw new Error('Missing size listener')

  tree.render(<Probe target="first" />)
  const stillSubscribed = first.sizeListeners.has(listener)
  expect(stillSubscribed).toBe(true)
  expect(sizes[2]).toBe(sizes[1])
  const resized = { width: 120, height: 0 }
  tree.renderer.flushSync(() => listener(resized))
  const latest = sizes.at(-1)
  expect(latest).toEqual(resized)

  tree.render(<Probe target="second" />)
  const second = fakeView(parent.children[0])
  expect(first.sizeListeners.size).toBe(0)
  expect(second.sizeListeners.size).toBe(1)
  const replacement = sizes.at(-1)
  expect(replacement).toEqual({ width: 320, height: 60 })
  const renderCount = sizes.length
  tree.renderer.flushSync(() => listener(resized))
  expect(sizes.length).toBe(renderCount)

  tree.render(<Probe />)
  expect(second.sizeListeners.size).toBe(0)
  const detached = sizes.at(-1)
  expect(detached).toBe(replacement)
  tree.render(<Probe target="third" />)
  const third = fakeView(parent.children[0])
  expect(third.sizeListeners.size).toBe(1)
  tree.unmount()
  expect(third.sizeListeners.size).toBe(0)
})

test('a size-dependent child can suspend and resume with Suspense above the measured view', () => {
  const tree = mount()
  const pending = new Promise<void>(() => {})
  function Chart({ ready }: { ready: boolean }) {
    if (!ready) throw pending
    return <Text>Chart</Text>
  }
  function Probe({ ready }: { ready: boolean }) {
    const { ref, size } = useViewSize()
    return <View ref={ref}>{size && <Chart ready={ready} />}</View>
  }

  tree.render(<Suspense fallback={<Text>Loading</Text>}><Probe ready={false} /></Suspense>)
  const loading = texts(tree.root)
  expect(loading).toEqual(['Loading'])
  tree.render(<Suspense fallback={<Text>Loading</Text>}><Probe ready /></Suspense>)
  const loaded = texts(tree.root)
  expect(loaded).toEqual(['Chart'])
  tree.unmount()
})

test('Activity pauses observation while hidden and preserves the state of size-dependent children', () => {
  const tree = mount()
  let mounts = 0
  function Chart() {
    const [id] = useState(() => ++mounts)
    return <Text>{`Chart ${id}`}</Text>
  }
  function Probe() {
    const { ref, size } = useViewSize()
    return <View ref={ref}>{size && <Chart />}</View>
  }

  tree.render(<Activity mode="visible"><Probe /></Activity>)
  const measured = fakeView(tree.root.children[0])
  expect(measured.sizeListeners.size).toBe(1)
  tree.render(<Activity mode="hidden"><Probe /></Activity>)
  expect(measured.sizeListeners.size).toBe(0)
  tree.render(<Activity mode="visible"><Probe /></Activity>)
  expect(measured.sizeListeners.size).toBe(1)
  const visible = texts(tree.root)
  expect(visible).toEqual(['Chart 1'])
  tree.unmount()
})
