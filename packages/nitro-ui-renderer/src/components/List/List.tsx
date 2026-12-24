import { useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { useOnScroll } from '../../hooks/useOnScroll'
import type { ScrollEvent } from '../../specs/ScrollEvent'
import { RendererContext } from '../../contexts/RendererContext'
import type { RefreshControl } from '../RefreshControl'
import type { EdgeInsets } from '../../specs/EdgeInsets'
import type { ListItemDescriptor, ListView } from '../../specs/ListView.nitro'
import type { ReactRoot } from '../../types/ReactRoot'
import type { SharedViewProps } from '../View'
import type { ListDataSource, ListDataSourceEntry, ListDataSourceSnapshot, ListItem } from './ListDataSource'
import { ListHost } from './ListHost'

type CellSlot<Types> = {
  id: number
  entry: ListDataSourceEntry<Types>
  index: number
  container: ReactRoot
}

/** Renderers for {@linkcode List}. Component state belongs to the recycled cell. */
export type ListRenderers<Types> = {
  [Type in keyof Types & string]: (info: { item: ListItem<Types, Type>; index: number }) => ReactNode
}

/** Props for a self-sizing native {@linkcode List}. */
export interface ListProps<Types> extends Omit<SharedViewProps, 'children'> {
  /**
   * Borrowed by the list. Unmounting unsubscribes without releasing the source.
   * Changing its identity resets the scroll position and cell state.
   */
  dataSource: ListDataSource<Types>
  /**
   * Keeps this row aligned in the padded viewport until the user drags.
   * Alignment runs from 0 (leading edge, the default) to 1 (trailing edge).
   * 0.5 centers the row. The list clamps the result to its scrollable range.
   * The row may arrive in a later snapshot. Changing the key, type or alignment
   * requests a new anchor. Removing the prop cancels it.
   */
  anchorItem?: Pick<ListItem<Types>, 'type' | 'key'> & { alignment?: number }
  /** Renders each item type using its corresponding payload type. */
  renderers: ListRenderers<Types>
  /**
   * Scrolls horizontally when true and vertically by default. Cells fill the
   * available space on the cross axis and size to their content on the scroll axis.
   * Set an item's width or height to override that dimension. Changing the axis
   * resets the scroll position and cell state.
   */
  horizontal?: boolean
  /**
   * Initial size of an unmeasured item along the scroll axis, in points.
   * Supply a positive, finite number. iOS defaults to 44 points.
   * This hint is used by iOS Flow Layout.
   */
  estimatedItemSize?: number
  /**
   * Space inside the scrolling content, in points. Edges must be finite and non-negative.
   * Missing edges default to zero. Include safe-area insets here if the list extends into them.
   */
  contentPadding?: Partial<EdgeInsets>
  /** Called when the native content offset changes. */
  onScroll?: (event: ScrollEvent) => void
  /** Enables native pull-to-refresh on vertical lists. Removing it disables the gesture. */
  refreshControl?: RefreshControl
  /** Shows the vertical scroll indicator. Defaults to true; removing the prop restores it. */
  showsVerticalScrollIndicator?: boolean
  /** Shows the horizontal scroll indicator. Defaults to true; removing the prop restores it. */
  showsHorizontalScrollIndicator?: boolean
}

function renderItem<Types, Type extends keyof Types & string>(
  renderers: ListRenderers<Types>,
  item: ListItem<Types, Type>,
  index: number,
) {
  const render = renderers[item.type]
  return render({ item: item, index: index })
}

function ListCell<Types>({ entry, index, renderers }: {
  entry: ListDataSourceEntry<Types>
  index: number
  renderers: ListRenderers<Types>
}) {
  return useMemo(() => renderItem(renderers, entry.item, index), [entry, index, renderers])
}

/** A recycling native list driven by stable, typed data-source snapshots. */
export function List<Types>(props: ListProps<Types>) {
  const estimate = props.estimatedItemSize
  if (estimate !== undefined && (Number.isFinite(estimate) === false || estimate <= 0)) {
    throw new RangeError('List estimatedItemSize must be a positive, finite number.')
  }
  const [instance, setInstance] = useState(() => ({ dataSource: props.dataSource, key: 0 }))
  if (instance.dataSource !== props.dataSource) {
    setInstance({ dataSource: props.dataSource, key: instance.key + 1 })
  }
  const axis = props.horizontal === true ? 'horizontal' : 'vertical'
  return <ListInstance {...props} key={`${instance.key}-${axis}`} />
}

function ListInstance<Types>(props: ListProps<Types>) {
  // The React Compiler skips this component, because it changes the slots Map in place.
  'use no memo'
  const { dataSource, renderers, anchorItem, horizontal = false, onScroll, layout, ...viewProps } = props
  const listRef = useOnScroll<ListView>(onScroll)
  const contextRenderer = useContext(RendererContext)
  if (contextRenderer === undefined) {
    throw new Error('List must be used inside a NitroUI root.')
  }
  const renderer = contextRenderer
  const [slots] = useState(() => {
    return new Map<number, CellSlot<Types>>()
  })
  const [, setRevision] = useState(0)

  const attachList = useCallback((view: ListView | null) => {
    listRef.current = view
    if (view === null) {
      return
    }
    const list = view
    const warnedTypes = __DEV__ ? new Set<string>() : undefined
    let connected = true
    let applying = false
    let appliedEntries: readonly ListDataSourceEntry<Types>[] | undefined
    let pending: ListDataSourceSnapshot<Types> | undefined
    // Payloads from an equivalent replacement that native never received.
    let refreshedEntries: readonly ListDataSourceEntry<Types>[] | undefined

    function apply(snapshot: ListDataSourceSnapshot<Types>) {
      if (applying) {
        pending = snapshot
        return
      }
      const previous = appliedEntries
      const incoming = snapshot.entries
      if (previous !== undefined && previous.length === incoming.length) {
        // This runs for every replacement. An indexed loop avoids a callback per row.
        let equivalent = true
        for (let index = 0; index < incoming.length; index++) {
          const entry = incoming[index]
          const oldEntry = previous[index]
          if (entry === undefined || oldEntry === undefined || entry.id !== oldEntry.id || entry.version !== oldEntry.version) {
            equivalent = false
            break
          }
        }
        if (equivalent) {
          // Native already has these IDs, versions and order. The renderer it holds
          // reads the new payloads by index for cells that bind later.
          appliedEntries = snapshot.entries
          refreshedEntries = snapshot.entries
          return
        }
      }

      applying = true
      refreshedEntries = undefined
      const entries = new Map<string, ListDataSourceEntry<Types>>()
      // UIKit can ask for outgoing cells while an animated snapshot is applying.
      // Those are rare, so the lookup of previous rows is built only on the first miss.
      let outgoingEntries: readonly ListDataSourceEntry<Types>[] | undefined = appliedEntries
      let outgoing: Map<string, ListDataSourceEntry<Types>> | undefined
      function findEntry(itemId: string, index: number): ListDataSourceEntry<Types> | undefined {
        const refreshed = refreshedEntries?.[index]
        if (refreshed !== undefined && refreshed.id === itemId) {
          return refreshed
        }
        const entry = entries.get(itemId)
        if (entry !== undefined || outgoingEntries === undefined) {
          return entry
        }
        if (outgoing === undefined) {
          outgoing = new Map()
          for (const previous of outgoingEntries) {
            outgoing.set(previous.id, previous)
          }
        }
        return outgoing.get(itemId)
      }
      const descriptors: ListItemDescriptor[] = []
      for (const entry of snapshot.entries) {
        entries.set(entry.id, entry)
        descriptors.push({
          id: entry.id,
          type: entry.item.type,
          version: entry.version,
          width: entry.item.width,
          height: entry.item.height,
        })
      }
      list.applySnapshot(descriptors, snapshot.animated, (cellId, content, itemId, index) => {
        if (connected === false) {
          return
        }
        const entry = findEntry(itemId, index)
        if (entry === undefined) {
          throw new Error(`Native List requested an item outside its snapshot: ${itemId}`)
        }
        const start = __DEV__ ? performance.now() : 0
        renderer.flushSync(() => {
          const existing = slots.get(cellId)
          if (existing === undefined) {
            const container: ReactRoot = { rootView: content }
            const slot: CellSlot<Types> = {
              id: cellId,
              entry: entry,
              index: index,
              container: container,
            }
            slots.set(cellId, slot)
          } else {
            existing.entry = entry
            existing.index = index
          }
          setRevision((revision) => revision + 1)
        })
        if (__DEV__ && warnedTypes !== undefined) {
          const elapsed = performance.now() - start
          const type = entry.item.type
          if (elapsed > 1000 / 120 && !warnedTypes.has(type)) {
            warnedTypes.add(type)
            const duration = elapsed.toFixed(1)
            console.warn(
              `[List] Binding row type "${type}" at index ${index} took ${duration} ms on the UI thread. ` +
              'A frame at 120 Hz is 8.3 ms. Profile the row render and commit in a Release build, ' +
              'and move repeated work out of the row render.',
            )
          }
        }
      }, () => {
        if (connected === false) {
          return
        }
        appliedEntries = snapshot.entries
        outgoingEntries = undefined
        outgoing = undefined
        let removedSlot = false
        for (const [cellId, slot] of slots) {
          if (entries.has(slot.entry.id) === false) {
            slots.delete(cellId)
            removedSlot = true
          }
        }
        if (removedSlot) {
          setRevision((revision) => revision + 1)
        }
        applying = false
        const next = pending
        pending = undefined
        if (next !== undefined) {
          apply(next)
        }
      })
    }

    const unsubscribe = dataSource.subscribe(apply)
    const snapshot = dataSource.getSnapshot()
    apply(snapshot)
    return () => {
      listRef.current = null
      connected = false
      unsubscribe()
      pending = undefined
      list.clearRefreshControl()
      list.clearDataSource()
      slots.clear()
    }
  }, [dataSource, renderer, slots, listRef])

  const portals: ReactNode[] = []
  for (const slot of slots.values()) {
    const content = <ListCell entry={slot.entry} index={slot.index} renderers={renderers} />
    const key = slot.id.toString()
    const portal = renderer.createPortal(content, slot.container, key)
    portals.push(portal)
  }

  return (
    <>
      <ListHost
        {...viewProps}
        anchorItem={anchorItem}
        ref={attachList}
        horizontal={horizontal}
        layout={{ flex: 1, overflow: 'hidden', ...layout }}
      />
      {portals}
    </>
  )
}
