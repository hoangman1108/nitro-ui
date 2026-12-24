import { createRef } from 'react'
import { expect, render, waitFor } from 'nitro-ui-harness'
import { List, ListDataSource, Text, type ListItem, type ListRenderers, type ViewDefinitionMap } from 'nitro-ui-renderer'

type Rows = { row: { title: string; revision: number } }

function makeRows(revision: number): ListItem<Rows>[] {
  return Array.from({ length: 1024 }, (_, index) => ({
    type: 'row',
    key: String(index),
    height: 48,
    data: { title: `Snapshot row ${index}`, revision: revision },
  }))
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => { resolve() })
  })
}

export async function prepareListEquivalentUpdate() {
  const rows = makeRows(0)
  const replacements = [makeRows(1), makeRows(2)]
  const label = createRef<ViewDefinitionMap['Text']['view']>()
  const renderers: ListRenderers<Rows> = {
    row: ({ item, index }) => (
      <Text ref={index === 0 ? label : undefined}>{item.data.title}</Text>
    ),
  }
  const source = new ListDataSource<Rows>({
    isContentEqualByType: {
      row: (previous, next) => previous.data.title === next.data.title,
    },
  })
  source.replaceData(rows)
  await render(<List dataSource={source} renderers={renderers} />)
  const original = await waitFor(() => {
    const view = label.current
    if (view === null || view.parent === undefined) throw new Error('Did not mount the first list row')
    expect(view.text).toBe('Snapshot row 0')
    return view
  })
  await nextFrame()

  return {
    async run() {
      for (let pass = 0; pass < 12; pass++) {
        for (const replacement of replacements) {
          source.replaceData(replacement)
          // Give each posted native snapshot its own frame before sending the next one.
          await nextFrame()
        }
      }
    },
    async verify() {
      expect(label.current).toBe(original)
      expect(original.text).toBe('Snapshot row 0')
      const current = source.getItem(0)
      expect(current.data.revision).toBe(2)

      const title = 'Updated snapshot row 0'
      source.updateItem(0, { ...current, height: 64, data: { title: title, revision: 3 } })
      await waitFor(() => {
        const view = label.current
        if (view === null || view.parent === undefined) throw new Error('Did not mount the updated list row')
        expect(view.text).toBe(title)
        const frame = view.parent.getFrame()
        expect(frame.height).toBe(64)
      })
    },
  }
}
