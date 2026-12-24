import { createContext, createRef, useContext, useEffect, type RefObject } from 'react'
import { expect, render } from 'nitro-ui-harness'
import { Text, View, type ViewRef } from 'nitro-ui-renderer'

type Message = {
  id: number
  sender: string
  preview: string
  unread: number
}

type Row = {
  message: Message
  // Kept out of `message`: the React Compiler skips a component that passes a property of one of its props as `ref`.
  view: RefObject<ViewRef | null>
}

const CELLS = 256
const REVISIONS = 64
const freshOpacity = 1
const staleOpacity = 0.5
const palette = { read: 0x104060ff, unread: 0x306080ff, badge: 0x808080ff, urgentBadge: 0xc03030ff }
const Palette = createContext(palette)

// Counted in an effect, so the count is the number of times a `MessageBody` rendered and committed.
const bodyCommits = { count: 0 }

function useMessageColors(unread: number) {
  const colors = useContext(Palette)
  return { background: unread > 0 ? colors.unread : colors.read, badge: unread > 9 ? colors.urgentBadge : colors.badge }
}

function MessageBody({ sender, preview, badge, badgeColor }: { sender: string; preview: string; badge: string; badgeColor: number }) {
  useEffect(() => {
    bodyCommits.count++
  })
  return (
    <>
      <View layout={{ width: 8, height: 8 }} style={{ background: badgeColor }} />
      <Text fontSize={10} numberOfLines={1}>{sender}</Text>
      <Text fontSize={10} numberOfLines={1}>{`${badge} ${preview}`}</Text>
    </>
  )
}

/**
 * A cell as an app writes it. The React Compiler memoizes its style, its strings and its elements, so a render with a
 * new `revision` finds all of them in the component's memo cache and returns the elements of the render before.
 */
function MessageCell({ message, view, revision }: { message: Message; view: RefObject<ViewRef | null>; revision: number }) {
  const colors = useMessageColors(message.unread)
  // No revision of the measured updates is stale. `verify` renders one that is.
  const stale = revision < 0
  const style = { opacity: stale ? staleOpacity : freshOpacity, background: colors.background }
  const badge = message.unread > 9 ? '9+' : String(message.unread)
  return (
    <View ref={view} layout={{ width: 96, height: 12, flexDirection: 'row' }} style={style}>
      <MessageBody sender={message.sender} preview={message.preview} badge={badge} badgeColor={colors.badge} />
    </View>
  )
}

function Inbox({ rows, revision }: { rows: Row[]; revision: number }) {
  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {rows.map((row) => (
        <MessageCell key={row.message.id} message={row.message} view={row.view} revision={revision} />
      ))}
    </View>
  )
}

/**
 * Renders 256 mounted cells 64 times with a prop that changes nothing they show. Every cell function runs again, and
 * no native view receives a property. The measured work is React's render of components the React Compiler memoized.
 */
export async function prepareMemoizedRerender() {
  const rows = Array.from({ length: CELLS }, (_, index) => ({
    message: { id: index, sender: `Sender ${index}`, preview: `Message ${index}`, unread: index % 12 },
    view: createRef<ViewRef>(),
  }))
  bodyCommits.count = 0
  const tree = await render(<Inbox rows={rows} revision={0} />)
  const mounted = rows.map((row) => {
    const view = row.view.current
    if (view === null) throw new Error(`Missing initial view for message ${row.message.id}`)
    expect(view.opacity).toBe(freshOpacity)
    return { row: row, original: view }
  })

  return {
    async run() {
      for (let revision = 1; revision <= REVISIONS; revision++) {
        await tree.rerender(<Inbox rows={rows} revision={revision} />)
      }
    },
    async verify() {
      for (const { row, original } of mounted) {
        expect(row.view.current).toBe(original)
        expect(original.opacity).toBe(freshOpacity)
        expect(original.backgroundColor).toBe(row.message.unread > 0 ? palette.unread : palette.read)
      }
      // The cells rendered with every revision: one that changes what they show reaches each native view.
      await tree.rerender(<Inbox rows={rows} revision={-1} />)
      for (const { row, original } of mounted) {
        expect(row.view.current).toBe(original)
        expect(original.opacity).toBe(staleOpacity)
      }
      // Without the React Compiler each cell would create a new body element in every render, and the bodies would
      // render and run their effect again. Then this scenario would no longer measure memoized components.
      if (bodyCommits.count !== CELLS) {
        throw new Error(`Expected the React Compiler to memoize ${CELLS} message bodies, but they committed ${bodyCommits.count} times`)
      }
    },
  }
}
