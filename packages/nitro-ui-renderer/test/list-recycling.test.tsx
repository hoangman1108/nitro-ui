import { expect, test } from 'bun:test'
import { createContext, memo, useContext, useState } from 'react'
import type { ListItem } from '../src/components/List/ListDataSource'
import { FakeView, List, ListDataSource, Text, created, fakeView, listView, mount, texts } from './listHarness'

test('requested cells render synchronously in the app context', () => {
  const app = mount()
  const Context = createContext('missing')
  type Types = { row: { id: string } }
  const source = new ListDataSource<Types>()
  const data: ListItem<Types>[] = Array.from({ length: 500 }, (_, index) => ({ key: `item-${index}`, type: 'row', data: { id: `item-${index}` }, height: 60 }))
  source.replaceData(data)
  const rendered: string[] = []
  const Row = memo(function Row({ item }: { item: ListItem<Types> }) {
    rendered.push(item.key)
    const theme = useContext(Context)
    const [initialID] = useState(item.key)
    return <Text>{`${theme}:${item.key}:${initialID}`}</Text>
  })
  const renderers = { row: ({ item }: { item: ListItem<Types> }) => <Row key={item.key} item={item} /> }
  function content(theme: string) { return <Context value={theme}><List dataSource={source} renderers={renderers} /></Context> }
  const initial = content('dark')
  app.render(initial)
  const list = listView()
  const initialLabels = created.filter(view => view.kind === 'text')
  expect(initialLabels).toHaveLength(0)
  const cells = Array.from({ length: 8 }, () => new FakeView('cell'))
  for (const [index, cell] of cells.entries()) {
    rendered.length = 0
    list.requestCell(index, index, cell)
    expect(rendered).toEqual([`item-${index}`])
    const output = texts(cell)
    expect(output).toEqual([`dark:item-${index}:item-${index}`])
  }
  for (const [index, cell] of cells.entries()) {
    rendered.length = 0
    list.requestCell(index, index + 400, cell)
    expect(rendered).toEqual([`item-${index + 400}`])
    const output = texts(cell)
    expect(output).toEqual([`dark:item-${index + 400}:item-${index + 400}`])
  }
  expect(list.cells.size).toBe(8)
  const first = fakeView(cells[0])
  rendered.length = 0
  const previousCreated = created.length
  list.requestCell(0, 400, first)
  expect(rendered).toEqual([])
  expect(created.length).toBe(previousCreated)
  const updated = content('light')
  app.render(updated)
  expect(rendered).toHaveLength(8)
  const updatedText = texts(first)
  expect(updatedText).toEqual(['light:item-400:item-400'])
  app.unmount()
  expect(list.renderCell).toBeUndefined()
  expect(list.cells.size).toBe(0)
  const snapshotBeforeUpdate = list.descriptors
  source.replaceData([])
  expect(list.descriptors).toBe(snapshotBeforeUpdate)
})

test('same-key updates retain row state and keyed reuse resets it', () => {
  const app = mount()
  type Types = { row: { title: string } }
  const source = new ListDataSource<Types>()
  source.replaceData([
    { key: 'a', type: 'row', data: { title: 'A' }, height: 60 },
    { key: 'b', type: 'row', data: { title: 'B' }, height: 60 },
    { key: 'c', type: 'row', data: { title: 'C' }, height: 60 },
  ])
  const updates = new Map<string, (value: number) => void>()
  const rendered: string[] = []
  const Row = memo(function Row({ item }: { item: ListItem<Types> }) {
    const [count, setCount] = useState(0)
    updates.set(item.key, setCount)
    rendered.push(item.key)
    return <Text>{`${item.data.title}:${count}`}</Text>
  })
  const renderers = { row: ({ item }: { item: ListItem<Types> }) => <Row key={item.key} item={item} /> }
  app.render(<List dataSource={source} renderers={renderers} />)
  const list = listView()
  const first = new FakeView('cell')
  const second = new FakeView('cell')
  list.requestCell(0, 0, first)
  list.requestCell(1, 1, second)
  rendered.length = 0
  const updateFirst = updates.get('a')
  if (updateFirst === undefined) throw new Error('Row was not mounted')
  app.renderer.flushSync(() => updateFirst(7))
  expect(rendered).toEqual(['a'])
  const statefulText = texts(first)
  expect(statefulText).toEqual(['A:7'])
  rendered.length = 0
  source.updateItem(0, { key: 'a', type: 'row', data: { title: 'Updated A' }, height: 60 })
  expect(rendered).toEqual(['a'])
  const updatedText = texts(first)
  expect(updatedText).toEqual(['Updated A:7'])
  rendered.length = 0
  list.requestCell(0, 2, first)
  expect(rendered).toEqual(['c'])
  const reusedText = texts(first)
  expect(reusedText).toEqual(['C:0'])
  app.renderer.flushSync(() => source.replaceData([]))
  const emptyFirst = texts(first)
  const emptySecond = texts(second)
  expect(emptyFirst).toEqual([])
  expect(emptySecond).toEqual([])
  app.unmount()
})

test('equivalent replacements skip native and later binds read the new payloads', () => {
  const app = mount()
  type Types = { row: { title: string; revision: number } }
  const source = new ListDataSource<Types>({
    isContentEqualByType: { row: (previous, next) => previous.data.title === next.data.title },
  })
  function rows(revision: number): ListItem<Types>[] {
    return ['A', 'B', 'C'].map(title => ({ key: title, type: 'row', data: { title: title, revision: revision }, height: 60 }))
  }
  const initial = rows(0)
  source.replaceData(initial)
  const renderers = { row: ({ item }: { item: ListItem<Types> }) => <Text>{`${item.data.title}:${item.data.revision}`}</Text> }
  app.render(<List dataSource={source} renderers={renderers} />)
  const list = listView()
  const first = new FakeView('cell')
  list.requestCell(0, 0, first)
  const applied = list.descriptors

  // Only the payload revision changes, so the rows keep their versions.
  const equivalent = rows(1)
  source.replaceData(equivalent)
  expect(list.descriptors).toBe(applied)
  const boundText = texts(first)
  expect(boundText).toEqual(['A:0'])
  const second = new FakeView('cell')
  list.requestCell(1, 1, second)
  const lateText = texts(second)
  expect(lateText).toEqual(['B:1'])

  const changed = rows(2)
  changed[0] = { key: 'A', type: 'row', data: { title: 'Changed', revision: 2 }, height: 60 }
  source.replaceData(changed)
  expect(list.descriptors).not.toBe(applied)
  const changedText = texts(first)
  expect(changedText).toEqual(['Changed:2'])
  const third = new FakeView('cell')
  list.requestCell(2, 2, third)
  const lastText = texts(third)
  expect(lastText).toEqual(['C:2'])
  app.unmount()
})
