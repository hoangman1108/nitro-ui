import { useLayoutEffect } from 'react'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { Platform } from 'nitro-ui-core'
import { List, ListDataSource, View, type ListItem, type ListRenderers, type ScrollEvent } from 'nitro-ui-renderer'

// RecyclerView does not know how far its content has scrolled, so the Android list works the
// offset out from the rows it has laid out. A jump to rows that were not laid out, such as a
// far `anchorItem`, used to leave the reported offset where it was, and scrolling back from
// there could take it below zero. iOS reads the offset from its scroll view and has to report
// the same values.

// 64 points is a whole number of pixels at every common Android density, so every item is
// exactly this long and the expected offsets are exact.
const itemSize = 64
const viewportSize = 320
const itemCount = 1000
const endOffset = itemCount * itemSize - viewportSize
const farIndex = 500

type RowTypes = { row: { index: number } }
type Offset = ScrollEvent['contentOffset']
type Anchor = { type: 'row'; key: string; alignment: number }

const items: readonly ListItem<RowTypes>[] = Array.from({ length: itemCount }, (_, index) => ({
  key: `${index}`,
  type: 'row',
  data: { index: index },
}))
const renderers: ListRenderers<RowTypes> = {
  row: () => <View layout={{ width: itemSize, height: itemSize }} />,
}
const farAnchor: Anchor = { type: 'row', key: `${farIndex}`, alignment: 0 }
const endAnchor: Anchor = { type: 'row', key: `${itemCount - 1}`, alignment: 1 }
const startAnchor: Anchor = { type: 'row', key: '0', alignment: 0 }

function createScene(horizontal: boolean) {
  const dataSource = new ListDataSource<RowTypes>()
  dataSource.replaceData(items)
  const offsets: Offset[] = []
  const onScroll = (event: ScrollEvent) => {
    offsets.push(event.contentOffset)
  }
  // List fills its parent by default. A fixed viewport makes the end offset known.
  const layout = horizontal ? { flex: 0, width: viewportSize, height: itemSize } : { flex: 0, height: viewportSize }
  const element = (anchor: Anchor | undefined) => (
    <List
      dataSource={dataSource}
      renderers={renderers}
      horizontal={horizontal}
      anchorItem={anchor}
      estimatedItemSize={itemSize}
      onScroll={onScroll}
      layout={layout}
    />
  )
  return { offsets: offsets, element: element }
}

async function expectOffset(offsets: Offset[], expected: Offset) {
  const x = expect.closeTo(expected.x, 0)
  const y = expect.closeTo(expected.y, 0)
  await waitFor(() => expect(offsets.at(-1)).toEqual({ x: x, y: y }), { timeout: 3000 })
}

describe('List onScroll after a jump to an anchored row', () => {
  it('reports where a jump to a far row lands', async () => {
    const scene = createScene(false)
    const view = await render(scene.element(undefined))
    await view.rerender(scene.element(farAnchor))
    await expectOffset(scene.offsets, { x: 0, y: farIndex * itemSize })
  })

  it('reports the offset of a list that opens anchored at its end', async () => {
    const scene = createScene(false)
    await render(scene.element(endAnchor))
    await expectOffset(scene.offsets, { x: 0, y: endOffset })
  })

  it('never goes below zero on the way back to the first row', async () => {
    const scene = createScene(false)
    const view = await render(scene.element(endAnchor))
    await expectOffset(scene.offsets, { x: 0, y: endOffset })
    await view.rerender(scene.element(farAnchor))
    await expectOffset(scene.offsets, { x: 0, y: farIndex * itemSize })
    await view.rerender(scene.element(startAnchor))
    await expectOffset(scene.offsets, { x: 0, y: 0 })
    for (const offset of scene.offsets) expect(offset.y).toBeGreaterThanOrEqual(0)
  })

  it('reports horizontal jumps on the x axis', async () => {
    const scene = createScene(true)
    const view = await render(scene.element(undefined))
    await view.rerender(scene.element(farAnchor))
    await expectOffset(scene.offsets, { x: farIndex * itemSize, y: 0 })
    await view.rerender(scene.element(endAnchor))
    await expectOffset(scene.offsets, { x: endOffset, y: 0 })
  })
})

// UIKit renders the rows it scrolls to during its own layout pass. A row renders through a
// synchronous JS call, and the runtime drains microtasks when that call returns, so a list
// update the row queued could run in the middle of that pass. When the update removed the
// row UIKit was placing, UIKit asked for an index path that no longer existed and the app
// crashed. Android applies list updates from a posted message, so it never had this bug.

const shrunkCount = 8
const shrunkItems = items.slice(0, shrunkCount)
const lastShrunkAnchor: Anchor = { type: 'row', key: `${shrunkCount - 1}`, alignment: 0 }

function createShrinkingScene() {
  const dataSource = new ListDataSource<RowTypes>()
  dataSource.replaceData(items)
  const offsets: Offset[] = []
  const scene = { offsets: offsets, shrunk: false }
  function Row({ index }: { index: number }) {
    useLayoutEffect(() => {
      if (index !== farIndex || scene.shrunk) return
      scene.shrunk = true
      dataSource.replaceData(shrunkItems)
    }, [index])
    return <View layout={{ height: itemSize }} />
  }
  const shrinkingRenderers: ListRenderers<RowTypes> = {
    row: ({ item }) => <Row index={item.data.index} />,
  }
  const onScroll = (event: ScrollEvent) => {
    offsets.push(event.contentOffset)
  }
  const element = (anchor: Anchor | undefined) => (
    <List
      dataSource={dataSource}
      renderers={shrinkingRenderers}
      anchorItem={anchor}
      estimatedItemSize={itemSize}
      onScroll={onScroll}
      layout={{ flex: 0, height: viewportSize }}
    />
  )
  return Object.assign(scene, { element: element })
}

const describeIOS = Platform.select({ ios: describe, android: describe.skip })

describeIOS('List data that shrinks while the list lays out its rows', () => {
  it('applies the smaller snapshot after the layout pass', async () => {
    const scene = createShrinkingScene()
    const view = await render(scene.element(undefined))
    // The jump makes UIKit render the far row in its own layout pass, after the React commit.
    await view.rerender(scene.element(farAnchor))
    await waitFor(() => expect(scene.shrunk).toBe(true), { timeout: 3000 })
    // Row 7 at the top of the viewport would sit at 448 in the full list. Only the smaller
    // snapshot ends early enough to clamp the offset to the end of its content.
    await view.rerender(scene.element(lastShrunkAnchor))
    await expectOffset(scene.offsets, { x: 0, y: shrunkCount * itemSize - viewportSize })
  })
})
