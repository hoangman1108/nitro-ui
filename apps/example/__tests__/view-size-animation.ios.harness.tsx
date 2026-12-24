import { createRef, useLayoutEffect } from 'react'
import { expect, it, render, waitFor } from 'nitro-ui-harness'
import { AnimationCurve, TextInput, View, useViewSize, type TextInputRef, type ViewRef } from 'nitro-ui-renderer'
import { ViewSizeObserver } from '../../../packages/nitro-ui-renderer/src/specs/ViewSizeObserver.nitro'

it('animates from both a size listener and a layout effect during native layout', async () => {
  const input = createRef<TextInputRef>()
  const listenerBox = createRef<ViewRef>()
  const effectBox = createRef<ViewRef>()
  let initialWidth: number | undefined

  function slide(view: ViewRef) {
    const animator = view.animate(1, AnimationCurve.Linear, () => {
      view.setTranslation(120, 0, 0)
    })
    animator.startAnimation()
  }

  function Field() {
    const { ref, size } = useViewSize()
    useLayoutEffect(() => {
      if (size === undefined) return
      if (initialWidth === undefined) initialWidth = size.width
      if (size.width > initialWidth && effectBox.current) slide(effectBox.current)
    }, [size])
    return (
      <View>
        <View ref={ref} layout={{ alignSelf: 'flex-start' }}>
          <TextInput ref={input} defaultValue="Hi" />
        </View>
        <View ref={listenerBox} layout={{ width: 20, height: 20 }} />
        <View ref={effectBox} layout={{ width: 20, height: 20 }} />
      </View>
    )
  }

  await render(<Field />)
  const field = input.current
  const direct = listenerBox.current
  const effect = effectBox.current
  if (field === null || direct === null || effect === null) throw new Error('Missing test views')
  const before = direct.getFrameInWindow()
  const subscription = ViewSizeObserver.subscribe(field, () => slide(direct))
  try {
    // An edit during a frame reaches viewDidLayoutSubviews before the next run loop flush.
    requestAnimationFrame(() => field.setText('A longer line of text'))
    await waitFor(() => {
      for (const box of [direct, effect]) {
        const frame = box.getFrameInWindow()
        const distance = frame.x - before.x
        expect(distance).toBeGreaterThan(0)
        expect(distance).toBeLessThan(120)
      }
    })
  } finally {
    subscription.remove()
  }
})
