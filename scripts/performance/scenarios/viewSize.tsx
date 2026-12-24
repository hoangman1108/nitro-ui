import { createRef, type RefObject } from 'react'
import { expect, render } from 'nitro-ui-harness'
import { View, useViewSize, type ViewRef } from 'nitro-ui-renderer'

function Bar({ bar }: { bar: RefObject<ViewRef | null> }) {
  const { ref, size } = useViewSize()
  return (
    <View ref={ref} layout={{ height: 8 }}>
      {size !== undefined && <View ref={bar} layout={{ width: size.width / 2, height: 8 }} />}
    </View>
  )
}

export async function prepareViewSize() {
  const bars = Array.from({ length: 64 }, () => createRef<ViewRef>())
  const rows = bars.map((bar, index) => <Bar key={index} bar={bar} />)
  const tree = await render(<View layout={{ width: 128 }}>{rows}</View>)
  const mounted = bars.map(bar => {
    const view = bar.current
    if (view === null) throw new Error('Missing initial bar')
    const frame = view.getFrame()
    expect(frame.width).toBe(64)
    return { bar: bar, view: view }
  })
  // Keep the child elements identical. Only a native size change should update each bar.
  const updates = Array.from({ length: 31 }, (_, index) => (
    <View layout={{ width: index % 2 === 0 ? 192 : 128 }}>{rows}</View>
  ))
  return {
    async run() {
      for (const update of updates) await tree.rerender(update)
    },
    verify() {
      for (const { bar, view } of mounted) {
        expect(bar.current).toBe(view)
        const frame = view.getFrame()
        expect(frame.width).toBe(96)
      }
    },
  }
}
