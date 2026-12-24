import { expect, test } from 'bun:test'
import type { ListDataSourceConfig, ListItem } from '../src/components/List/ListDataSource'
import { FakeView, List, ListDataSource, Text, listView, mount } from './listHarness'

// Exact counts of the JavaScript work a List does per operation. A higher count
// is a performance regression even when the rendered content stays correct.

type Types = { row: { title: string } }
const ROW_COUNT = 100
const BOUND_COUNT = 4

function row(index: number, title = `Row ${index}`): ListItem<Types> {
  return { key: `row-${index}`, type: 'row', data: { title: title }, height: 60 }
}
function rows(): ListItem<Types>[] {
  return Array.from({ length: ROW_COUNT }, (_, index) => row(index))
}

/** Mounts a list of 100 rows with cells bound to the first four. */
function setup(config: ListDataSourceConfig<Types> = {}) {
  const app = mount()
  const source = new ListDataSource<Types>(config)
  const initial = rows()
  source.replaceData(initial)
  const rendered: string[] = []
  // Not memoized, so a new element from a row renderer always shows up as a render.
  function Row({ item }: { item: ListItem<Types> }) {
    rendered.push(item.key)
    return <Text>{item.data.title}</Text>
  }
  const renderers = { row: ({ item }: { item: ListItem<Types> }) => <Row item={item} /> }
  function render() {
    app.render(<List dataSource={source} renderers={renderers} />)
  }
  render()
  const list = listView()
  const cells = Array.from({ length: BOUND_COUNT }, () => new FakeView('cell'))
  for (const [index, cell] of cells.entries()) {
    list.requestCell(index, index, cell)
  }
  return {
    source: source,
    list: list,
    cells: cells,
    render: render,
    unmount: app.unmount,
    /** Runs an operation and returns the work it caused. */
    measure(operation: () => void) {
      list.applySnapshotCalls = 0
      list.renderCalls = 0
      app.counts.portals = 0
      rendered.length = 0
      // Also runs the updates that the List schedules outside a native callback.
      app.renderer.flushSync(operation)
      return {
        applySnapshotCalls: list.applySnapshotCalls,
        renderCalls: list.renderCalls,
        // One per bound cell for each render of the List itself.
        portals: app.counts.portals,
        rowRenders: [...rendered],
      }
    },
  }
}

test('an equivalent replacement with a comparator does no native or React work', () => {
  let comparisons = 0
  const { source, measure, unmount } = setup({
    isContentEqualByType: {
      row: (previous, next) => {
        comparisons += 1
        return previous.data.title === next.data.title
      },
    },
  })
  const work = measure(() => {
    const equivalent = rows()
    source.replaceData(equivalent)
  })
  expect(work).toEqual({ applySnapshotCalls: 0, renderCalls: 0, portals: 0, rowRenders: [] })
  expect(comparisons).toBe(ROW_COUNT)
  unmount()
})

test('an equal update with a comparator does no native or React work', () => {
  const { source, measure, unmount } = setup({
    isContentEqualByType: { row: (previous, next) => previous.data.title === next.data.title },
  })
  const work = measure(() => {
    const equal = row(1)
    source.updateItem(1, equal)
  })
  expect(work).toEqual({ applySnapshotCalls: 0, renderCalls: 0, portals: 0, rowRenders: [] })
  unmount()
})

test('a replacement without a comparator rebinds only the bound rows', () => {
  const { source, measure, unmount } = setup()
  const work = measure(() => {
    const replacement = rows()
    source.replaceData(replacement)
  })
  expect(work).toEqual({
    applySnapshotCalls: 1,
    renderCalls: BOUND_COUNT,
    // The List renders once per rebind.
    portals: BOUND_COUNT * BOUND_COUNT,
    rowRenders: ['row-0', 'row-1', 'row-2', 'row-3'],
  })
  unmount()
})

test('updating a bound row rebinds and renders only that row', () => {
  const { source, measure, unmount } = setup()
  const work = measure(() => {
    const updated = row(1, 'Updated')
    source.updateItem(1, updated)
  })
  expect(work).toEqual({ applySnapshotCalls: 1, renderCalls: 1, portals: BOUND_COUNT, rowRenders: ['row-1'] })
  unmount()
})

test('updating a row without a cell renders nothing', () => {
  const { source, measure, unmount } = setup()
  const work = measure(() => {
    const updated = row(50, 'Updated')
    source.updateItem(50, updated)
  })
  expect(work).toEqual({ applySnapshotCalls: 1, renderCalls: 0, portals: 0, rowRenders: [] })
  unmount()
})

test('appending and inserting rows does not render the List or its bound rows', () => {
  const { source, measure, unmount } = setup()
  const appended = measure(() => {
    const item = row(ROW_COUNT)
    source.insertItem(ROW_COUNT, item)
  })
  expect(appended).toEqual({ applySnapshotCalls: 1, renderCalls: 0, portals: 0, rowRenders: [] })
  const inserted = measure(() => {
    const item = row(ROW_COUNT + 1)
    source.insertItem(0, item)
  })
  expect(inserted).toEqual({ applySnapshotCalls: 1, renderCalls: 0, portals: 0, rowRenders: [] })
  unmount()
})

test('removing a bound row drops its cell without rendering the other rows', () => {
  const { source, measure, unmount } = setup()
  const work = measure(() => source.removeItem(1))
  // One List render for the three cells that remain.
  expect(work).toEqual({ applySnapshotCalls: 1, renderCalls: 0, portals: BOUND_COUNT - 1, rowRenders: [] })
  unmount()
})

test('removing a row without a cell does not render the List', () => {
  const { source, measure, unmount } = setup()
  const work = measure(() => source.removeItem(50))
  expect(work).toEqual({ applySnapshotCalls: 1, renderCalls: 0, portals: 0, rowRenders: [] })
  unmount()
})

test('binding a cell on scroll renders one row', () => {
  const { list, cells, measure, unmount } = setup()
  const added = measure(() => {
    const cell = new FakeView('cell')
    list.requestCell(BOUND_COUNT, BOUND_COUNT, cell)
  })
  expect(added).toEqual({ applySnapshotCalls: 0, renderCalls: 1, portals: BOUND_COUNT + 1, rowRenders: ['row-4'] })
  const recycled = measure(() => {
    const [first] = cells
    if (first === undefined) throw new Error('Expected a bound cell')
    list.requestCell(0, 50, first)
  })
  expect(recycled).toEqual({ applySnapshotCalls: 0, renderCalls: 1, portals: BOUND_COUNT + 1, rowRenders: ['row-50'] })
  unmount()
})

test('a parent render with unchanged props renders no rows and keeps the native snapshot', () => {
  const { render, measure, unmount } = setup()
  const work = measure(render)
  expect(work).toEqual({ applySnapshotCalls: 0, renderCalls: 0, portals: BOUND_COUNT, rowRenders: [] })
  unmount()
})
