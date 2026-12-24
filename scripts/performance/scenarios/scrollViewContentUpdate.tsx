import { createRef } from 'react'
import { expect, render } from 'nitro-ui-harness'
import { ScrollView, ScrollViewContent, View, type ViewDefinitionMap, type ViewRef } from 'nitro-ui-renderer'

type ScrollViewRef = ViewDefinitionMap['ScrollView']['view']
type ContentRef = ViewDefinitionMap['ScrollViewContent']['view']

const rowHeight = 24
const initialRows = 8
const rowsPerUpdate = 2
const updates = 24
const viewportHeight = 160

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => { resolve() })
  })
}

/**
 * Adds rows to a scroll view 24 times. Every update also gives the view around the scroll view a new frame, while
 * the scroll view keeps its own. The scroll view then gets no frame of its own, so the layout of its new content
 * depends on the layout request it holds when its parent is laid out.
 */
export async function prepareScrollViewContentUpdate(verifyNative: (contentHeight: number) => Promise<void>) {
  const outer = createRef<ViewRef>()
  const scrollView = createRef<ScrollViewRef>()
  const content = createRef<ContentRef>()

  function screen(revision: number) {
    const rows = Array.from({ length: initialRows + revision * rowsPerUpdate }, (_, index) => (
      <View key={index} layout={{ height: rowHeight, flexShrink: 0 }} />
    ))
    const outerHeight = viewportHeight + 16 + (revision % 2) * 16
    return (
      <View ref={outer} layout={{ height: outerHeight }}>
        <ScrollView ref={scrollView} layout={{ flex: 0, height: viewportHeight }}>
          <ScrollViewContent ref={content}>{rows}</ScrollViewContent>
        </ScrollView>
      </View>
    )
  }

  const tree = await render(screen(0))
  await verifyNative(initialRows * rowHeight)
  const mountedOuter = outer.current
  const mountedScrollView = scrollView.current
  const mountedContent = content.current
  if (mountedOuter === null || mountedScrollView === null || mountedContent === null) {
    throw new Error('Did not mount the scroll view')
  }
  const outerFrame = mountedOuter.getFrame()
  const scrollViewFrame = mountedScrollView.getFrame()
  expect(scrollViewFrame.height).toBe(viewportHeight)
  const screens = Array.from({ length: updates }, (_, index) => screen(index + 1))

  return {
    async run() {
      for (const update of screens) {
        await tree.rerender(update)
        // Android measures the scroll view's new content in the frame after the update.
        await nextFrame()
      }
      await nextFrame()
    },
    async verify() {
      expect(outer.current).toBe(mountedOuter)
      expect(scrollView.current).toBe(mountedScrollView)
      expect(content.current).toBe(mountedContent)
      const contentHeight = (initialRows + updates * rowsPerUpdate) * rowHeight
      expect(mountedContent.getFrame().height).toBe(contentHeight)
      expect(mountedScrollView.getFrame()).toEqual(scrollViewFrame)
      expect(mountedOuter.getFrame()).toEqual(outerFrame)
      await verifyNative(contentHeight)
    },
  }
}
