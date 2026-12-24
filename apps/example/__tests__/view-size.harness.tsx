import { createRef, useLayoutEffect } from 'react'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { SharedElement } from 'nitro-ui-navigation'
import {
  TextInput, View, ViewController, renderRoot, useViewSize,
  type ListenerSubscription, type Size, type TextInputRef, type ViewRef,
} from 'nitro-ui-renderer'
import { ViewSizeObserver } from '../../../packages/nitro-ui-renderer/src/specs/ViewSizeObserver.nitro'

describe('useViewSize', () => {
  it('commits size-dependent content before the first layout effect microtask', async () => {
    const child = createRef<ViewRef>()
    const widths: (number | undefined)[] = []
    function Chart() {
      const { ref, size } = useViewSize()
      useLayoutEffect(() => {
        queueMicrotask(() => {
          const frame = child.current?.getFrame()
          widths.push(frame?.width)
        })
      }, [])
      return (
        <View ref={ref} layout={{ height: 64 }}>
          {size !== undefined && <View ref={child} layout={{ width: size.width / 2, height: 16 }} />}
        </View>
      )
    }

    // renderRoot starts a normal concurrent render. The Harness render helper starts a sync update.
    const controller = new ViewController()
    const unmount = renderRoot(<View layout={{ width: 192 }}><Chart /></View>, controller)
    try {
      await waitFor(() => expect(widths).toEqual([96]))
    } finally {
      unmount()
    }
  })

  it('tracks the width of a custom view registered by nitro-ui-navigation', async () => {
    const parent = createRef<ViewRef>()
    const widths: number[] = []
    function Preview() {
      const { ref, size } = useViewSize()
      useLayoutEffect(() => {
        if (size !== undefined) widths.push(size.width)
      }, [size])
      return (
        <SharedElement id="preview" ref={ref} layout={{ height: 48 }}>
          <View />
        </SharedElement>
      )
    }

    const preview = <Preview />
    const tree = await render(<View ref={parent} layout={{ width: 120 }}>{preview}</View>)
    const container = parent.current
    if (container === null) throw new Error('Missing container')
    const initial = container.getFrame()
    await tree.rerender(<View ref={parent} layout={{ width: 180 }}>{preview}</View>)
    const resized = container.getFrame()
    expect(resized.width).toBeGreaterThan(initial.width)
    expect(widths).toEqual([initial.width, resized.width])
  })

  it('updates with its parent and skips moves and unchanged layouts', async () => {
    const commits: (Size | undefined)[] = []
    function Chart() {
      const { ref, size } = useViewSize()
      useLayoutEffect(() => { commits.push(size) })
      return <View ref={ref} layout={{ flex: 1 }} />
    }
    const chart = <Chart />
    const tree = await render(<View layout={{ width: 128, height: 64 }}>{chart}</View>)
    await tree.rerender(<View layout={{ width: 192, height: 64 }}>{chart}</View>)
    await tree.rerender(<View layout={{ width: 192, height: 96 }}>{chart}</View>)
    await tree.rerender(<View layout={{ width: 192, height: 96, paddingTop: 16, paddingBottom: 16 }}>{chart}</View>)
    await tree.rerender(<View layout={{ width: 192, height: 96, paddingTop: 32 }}>{chart}</View>)
    await tree.rerender(<View style={{ opacity: 0.5 }} layout={{ width: 192, height: 96, paddingTop: 32 }}>{chart}</View>)
    expect(commits).toEqual([
      undefined,
      { width: 128, height: 64 },
      { width: 192, height: 64 },
      { width: 192, height: 96 },
      { width: 192, height: 64 },
    ])
  })

  it('measures zero, keeps the last size while detached and measures the replacement', async () => {
    const sizes: (Size | undefined)[] = []
    function Probe({ width }: { width?: number }) {
      const { ref, size } = useViewSize()
      useLayoutEffect(() => { sizes.push(size) }, [size])
      if (width === undefined) return null
      return <View key={width} ref={ref} layout={{ width: width, height: 0 }} />
    }
    const tree = await render(<Probe width={0} />)
    await tree.rerender(<Probe width={96} />)
    await tree.rerender(<Probe />)
    await tree.rerender(<Probe width={128} />)
    expect(sizes).toEqual([undefined, { width: 0, height: 0 }, { width: 96, height: 0 }, { width: 128, height: 0 }])
  })

  it('commits parent and child sizes together after a native text edit', async () => {
    const input = createRef<TextInputRef>()
    const widths: number[][] = []
    function Field() {
      const outer = useViewSize()
      const inner = useViewSize()
      useLayoutEffect(() => {
        if (outer.size === undefined || inner.size === undefined) return
        const frame = input.current?.getFrame()
        if (frame === undefined) throw new Error('Missing input frame')
        widths.push([outer.size.width, inner.size.width, frame.width])
      })
      return (
        <View ref={outer.ref} layout={{ alignSelf: 'flex-start' }}>
          <View ref={inner.ref}><TextInput ref={input} defaultValue="Hi" /></View>
        </View>
      )
    }
    await render(<Field />)
    const field = input.current
    if (field === null) throw new Error('Missing input')
    const initial = field.getFrame()
    field.setText('A longer line of text')
    await waitFor(() => expect(widths.length).toBeGreaterThan(1))
    const { width } = field.getFrame()
    expect(width).toBeGreaterThan(initial.width)
    expect(widths).toEqual([
      [initial.width, initial.width, initial.width],
      [width, width, width],
    ])
  })
})

it('the native observer reports only applied size changes and removes listeners independently', async () => {
  const ref = createRef<ViewRef>()
  const tree = await render(<View ref={ref} layout={{ width: 128, height: 32 }} />)
  const view = ref.current
  if (view === null) throw new Error('Missing view')
  const sizes: Size[] = []
  const frames: Size[] = []
  const first = ViewSizeObserver.subscribe(view, size => {
    sizes.push(size)
    first.remove()
  })
  const second = ViewSizeObserver.subscribe(view, () => {
    const { width, height } = view.getFrame()
    frames.push({ width: width, height: height })
  })
  await tree.rerender(<View ref={ref} layout={{ left: 16, width: 128, height: 32 }} />)
  expect(frames).toEqual([])
  await tree.rerender(<View ref={ref} layout={{ left: 16, width: 133.25, height: 32 }} />)
  expect(sizes).toEqual(frames)
  expect(sizes.length).toBe(1)
  await tree.rerender(<View ref={ref} layout={{ width: 133.25, height: 64 }} />)
  expect(sizes.length).toBe(1)
  expect(frames.length).toBe(2)
  second.remove()
  await tree.rerender(<View ref={ref} layout={{ width: 192, height: 64 }} />)
  expect(frames.length).toBe(2)
})

it('removing an old subscription twice leaves its replacement active', async () => {
  const ref = createRef<ViewRef>()
  const tree = await render(<View ref={ref} layout={{ width: 64, height: 32 }} />)
  const view = ref.current
  if (view === null) throw new Error('Missing view')
  const sizes: Size[] = []
  let replacement: ListenerSubscription | undefined
  const initial = ViewSizeObserver.subscribe(view, () => {
    initial.remove()
    replacement = ViewSizeObserver.subscribe(view, size => { sizes.push(size) })
    initial.remove()
  })
  await tree.rerender(<View ref={ref} layout={{ width: 96, height: 32 }} />)
  await tree.rerender(<View ref={ref} layout={{ width: 128, height: 32 }} />)
  replacement?.remove()
  expect(sizes).toEqual([{ width: 128, height: 32 }])
})
