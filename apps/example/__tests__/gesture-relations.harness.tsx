import { createRef } from 'react'
import { describe, expect, it, render } from 'nitro-ui-harness'
import {
  GestureRecognizerState,
  LongPressGestureRecognizer,
  PanGestureRecognizer,
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  View,
  type GestureRecognizer,
  type ScrollViewRef,
  type ViewRef,
} from 'nitro-ui-renderer'

// Gesture relations compare `other` with a scroll view's `panGestureRecognizer` using `===`, so reading it has to
// give the same JavaScript object every time, on both platforms. The harness cannot drive touches, so these tests do
// not cover the native side passing `other` to a relation during a touch. GestureRelationsTest covers the Android
// touch handling in Kotlin, and UIKit runs it on iOS.

async function renderScrollView() {
  const scrollView = createRef<ScrollViewRef>()
  const handle = createRef<ViewRef>()
  await render(
    <ScrollView ref={scrollView} layout={{ flex: 0, height: 200 }}>
      <ScrollViewContent>
        <View ref={handle} layout={{ height: 400 }} />
      </ScrollViewContent>
    </ScrollView>,
  )
  const scroll = scrollView.current
  const view = handle.current
  if (scroll === null || view === null) throw new Error('The scroll view did not mount.')
  return { scrollView: scroll, handle: view }
}

describe('ScrollView.panGestureRecognizer', () => {
  it('is the same object on every read', async () => {
    const { scrollView } = await renderScrollView()
    const pan = scrollView.panGestureRecognizer
    expect(scrollView.panGestureRecognizer === pan).toBe(true)
    expect(pan.state).toBe(GestureRecognizerState.Possible)
    expect(pan.isEnabled).toBe(true)
  })

  it('keeps a relation that matches it with ===', async () => {
    const { scrollView } = await renderScrollView()
    const pan = new PanGestureRecognizer()
    const others: GestureRecognizer[] = []
    pan.shouldRecognizeSimultaneouslyWith = (_, other) => {
      others.push(other)
      return other === scrollView.panGestureRecognizer
    }
    const relation = pan.shouldRecognizeSimultaneouslyWith
    if (relation === undefined) throw new Error('The relation was not kept.')
    expect(relation(pan, scrollView.panGestureRecognizer)).toBe(true)
    expect(others).toEqual([scrollView.panGestureRecognizer])
    pan.dispose()
  })

  it('can stop drags from scrolling', async () => {
    const { scrollView } = await renderScrollView()
    scrollView.panGestureRecognizer.isEnabled = false
    expect(scrollView.panGestureRecognizer.isEnabled).toBe(false)
    scrollView.panGestureRecognizer.isEnabled = true
    expect(scrollView.panGestureRecognizer.isEnabled).toBe(true)
  })

  it('cannot be attached to a view', async () => {
    const { scrollView, handle } = await renderScrollView()
    expect(() => handle.setGestureRecognizers([scrollView.panGestureRecognizer])).toThrow(
      "A scroll view's panGestureRecognizer cannot be attached to a view.",
    )
  })
})

describe('gesture relations', () => {
  it('keeps each relation on taps, pans and long presses', () => {
    const gestures = [new TapGestureRecognizer(), new PanGestureRecognizer(), new LongPressGestureRecognizer()]
    for (const gesture of gestures) {
      const answer = () => true
      gesture.shouldRecognizeSimultaneouslyWith = answer
      gesture.shouldRequireFailureOf = answer
      gesture.shouldBeRequiredToFailBy = answer
      expect(gesture.shouldRecognizeSimultaneouslyWith).toBeDefined()
      expect(gesture.shouldRequireFailureOf).toBeDefined()
      expect(gesture.shouldBeRequiredToFailBy).toBeDefined()
      gesture.shouldRecognizeSimultaneouslyWith = undefined
      expect(gesture.shouldRecognizeSimultaneouslyWith).toBeUndefined()
      gesture.dispose()
    }
  })
})
