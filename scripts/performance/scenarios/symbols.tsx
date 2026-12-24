import { createRef, type RefObject } from 'react'
import { expect, render } from 'nitro-ui-harness'
import { Image, View, type SFSymbolSource } from 'nitro-ui-renderer'
import type { ImageView } from 'nitro-ui-renderer/hybrids'

type SymbolRow = {
  key: number
  view: RefObject<ImageView | null>
}

const REVISIONS = 31
const names = ['star.fill', 'heart.fill', 'bell', 'bookmark', 'tray', 'folder', 'paperplane', 'trash'] as const
const variants = names.flatMap((name) => [
  { sfSymbol: name, weight: 'regular' },
  { sfSymbol: name, weight: 'bold' },
] as const satisfies readonly SFSymbolSource[])

function variant(row: number, revision: number): SFSymbolSource {
  const found = variants[(row + revision) % variants.length]
  if (found === undefined) throw new Error(`Missing symbol variant for row ${row}`)
  return found
}

function SymbolRows({ rows, revision }: { rows: SymbolRow[]; revision: number }) {
  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {rows.map((row) => {
        const { sfSymbol, weight } = variant(row.key, revision)
        // A new object each render, as an inline literal would be.
        return <Image key={row.key} ref={row.view} image={{ sfSymbol: sfSymbol, weight: weight }} resizeMode="contain" layout={{ width: 16, height: 16 }} />
      })}
    </View>
  )
}

/** Changes the SF Symbol of 128 mounted image views 31 times. iOS only: Android has no SF Symbols. */
export async function prepareSymbolUpdate() {
  const rows = Array.from({ length: 128 }, (_, index) => ({
    key: index,
    view: createRef<ImageView>(),
  }))
  // The initial mount shows every variant, so the measured updates find each symbol already loaded.
  const tree = await render(<SymbolRows rows={rows} revision={0} />)
  const mounted = rows.map((row) => {
    const view = row.view.current
    if (view === null) throw new Error(`Missing initial image view for row ${row.key}`)
    return { key: row.key, ref: row.view, original: view }
  })

  return {
    async run() {
      for (let revision = 1; revision <= REVISIONS; revision++) {
        await tree.rerender(<SymbolRows rows={rows} revision={revision} />)
      }
    },
    verify() {
      const shown = new Map<string, NonNullable<ImageView['image']>>()
      for (const { key, ref, original } of mounted) {
        expect(ref.current).toBe(original)
        const image = original.image
        if (image === undefined || !('width' in image)) throw new Error(`Row ${key} shows no symbol image`)
        expect(image.width).toBeGreaterThan(0)
        const { sfSymbol, weight } = variant(key, REVISIONS)
        const id = `${sfSymbol}:${weight ?? ''}`
        const first = shown.get(id)
        // Rows showing the same symbol share one native image.
        if (first === undefined) shown.set(id, image)
        else expect(image.equals(first)).toBe(true)
      }
      expect(shown.size).toBe(variants.length)
    },
  }
}
