/** A row in a {@linkcode ListDataSource}, discriminated by its renderer type. */
export type ListItem<
  Types,
  Key extends keyof Types & string = keyof Types & string,
> = {
  [Type in Key]: {
    /** Stable identity within this item type. */
    readonly key: string
    /** Selects the row renderer and native recycling pool. */
    readonly type: Type
    /** Immutable payload passed to the row renderer. */
    readonly data: Types[Type]
    /** Fixed width in points. Defaults to the viewport width in a vertical list and content width in a horizontal list. */
    readonly width?: number
    /** Fixed height in points. Defaults to the content height in a vertical list and viewport height in a horizontal list. */
    readonly height?: number
  }
}[Key]

export function listItemId(type: string, key: string): string {
  const identity = [type, key]
  return JSON.stringify(identity)
}

function isValidDimension(dimension: number | undefined): boolean {
  return dimension === undefined || (Number.isFinite(dimension) && dimension >= 0)
}

/** Content comparisons used by a {@linkcode ListDataSource}. */
export interface ListDataSourceConfig<Types> {
  /**
   * Return true to skip updating a retained row's content. Without a comparison,
   * replacing an item updates it. Changed dimensions always update the row.
   */
  isContentEqualByType?: {
    [Type in keyof Types & string]?: (
      oldItem: ListItem<Types, Type>,
      newItem: ListItem<Types, Type>,
    ) => boolean
  }
}

/** @internal An immutable row binding in a {@linkcode ListDataSourceSnapshot}. */
export interface ListDataSourceEntry<Types> {
  readonly id: string
  readonly item: ListItem<Types>
  readonly version: number
}

/** @internal A committed revision read by a List's native snapshot controller. */
export interface ListDataSourceSnapshot<Types> {
  readonly entries: readonly ListDataSourceEntry<Types>[]
  readonly animated: boolean
}

/**
 * Owns rows independently of React renders. A row's identity is its type and key;
 * changing either replaces the row. Treat item objects and their data as immutable.
 *
 * A source may feed multiple lists. Unmounting removes only that list's subscription.
 * Call {@linkcode release} to explicitly empty and invalidate a source that is still
 * referenced. Component-owned sources can otherwise be garbage collected.
 * @example
 * const source = new ListDataSource<{ message: { text: string } }>()
 * source.replaceData([{ key: 'first', type: 'message', data: { text: 'Hello' } }])
 * source.insertItem(1, { key: 'second', type: 'message', data: { text: 'World' } })
 */
export class ListDataSource<Types> {
  private snapshot: ListDataSourceSnapshot<Types> = {
    entries: [],
    animated: false,
  }
  private readonly listeners = new Set<(snapshot: ListDataSourceSnapshot<Types>) => void>()
  private config: ListDataSourceConfig<Types>
  private nextVersion = 1
  private released = false

  public constructor(config: ListDataSourceConfig<Types> = {}) {
    this.config = config
  }

  /** Number of rows currently owned by this source. */
  public get itemCount(): number {
    return this.snapshot.entries.length
  }

  /** Returns the row at an integer index; throws when the index is out of bounds. */
  public getItem(index: number): ListItem<Types> {
    this.ensureActive()
    this.validateIndex(index, false)
    const entry = this.snapshot.entries[index]
    if (entry === undefined) {
      throw new Error('ListDataSource item is missing at a valid index.')
    }
    return entry.item
  }

  /**
   * Replaces all rows, matching retained rows by type and key.
   * @param animated Whether to animate the native changes. Defaults to false.
   */
  public replaceData(items: readonly ListItem<Types>[], animated = false): void {
    this.ensureActive()
    // Without comparators no row can keep its version, so skip the lookup of previous rows.
    let previous: Map<string, ListDataSourceEntry<Types>> | undefined
    if (this.config.isContentEqualByType !== undefined && this.snapshot.entries.length > 0) {
      previous = new Map()
      for (const entry of this.snapshot.entries) {
        previous.set(entry.id, entry)
      }
    }
    const identities = new Set<string>()
    const entries: ListDataSourceEntry<Types>[] = []
    let nextVersion = this.nextVersion
    for (const item of items) {
      const id = this.validateItem(item)
      if (identities.has(id)) {
        throw new Error(`ListDataSource contains a duplicate type and key: ${id}.`)
      }
      identities.add(id)
      const existing = previous?.get(id)
      let version: number
      if (existing !== undefined && this.isContentEqual(existing.item, item)) {
        version = existing.version
      } else {
        version = nextVersion
        nextVersion += 1
      }
      entries.push({ id: id, item: item, version: version })
    }
    this.nextVersion = nextVersion
    this.publish(entries, animated)
  }

  /** Inserts a row before index, or appends at {@linkcode itemCount}. Animates the change. */
  public insertItem(index: number, item: ListItem<Types>): void {
    this.ensureActive()
    this.validateIndex(index, true)
    const id = this.validateItem(item)
    this.validateUniqueIdentity(id)
    const entries = [...this.snapshot.entries]
    const entry: ListDataSourceEntry<Types> = {
      id: id,
      item: item,
      version: this.nextVersion,
    }
    entries.splice(index, 0, entry)
    this.nextVersion += 1
    this.publish(entries, true)
  }

  /** Updates a row, or replaces it if its type or key changes. Animates the change. */
  public updateItem(index: number, item: ListItem<Types>): void {
    this.ensureActive()
    this.validateIndex(index, false)
    const id = this.validateItem(item)
    this.validateUniqueIdentity(id, index)
    const existing = this.snapshot.entries[index]
    if (existing === undefined) {
      throw new Error('ListDataSource item is missing at a valid index.')
    }
    let version: number
    if (existing.id === id && this.isContentEqual(existing.item, item)) {
      version = existing.version
    } else {
      version = this.nextVersion
      this.nextVersion += 1
    }
    const entries = [...this.snapshot.entries]
    entries[index] = { id: id, item: item, version: version }
    this.publish(entries, true)
  }

  /** Removes the row at index. Animates the change. */
  public removeItem(index: number): void {
    this.ensureActive()
    this.validateIndex(index, false)
    const entries = [...this.snapshot.entries]
    entries.splice(index, 1)
    this.publish(entries, true)
  }

  /** Moves a row to its final index without changing its identity. Animates the change. */
  public moveItem(fromIndex: number, toIndex: number): void {
    this.ensureActive()
    this.validateIndex(fromIndex, false)
    this.validateIndex(toIndex, false)
    if (fromIndex === toIndex) {
      return
    }
    const entry = this.snapshot.entries[fromIndex]
    if (entry === undefined) {
      throw new Error('ListDataSource item is missing at a valid index.')
    }
    const entries = [...this.snapshot.entries]
    entries.splice(fromIndex, 1)
    entries.splice(toIndex, 0, entry)
    this.publish(entries, true)
  }

  /** @internal Returns the current snapshot without allocating a copy. */
  public getSnapshot(): ListDataSourceSnapshot<Types> {
    return this.snapshot
  }

  /** @internal Observes future commits; the returned function removes the subscription. */
  public subscribe(listener: (snapshot: ListDataSourceSnapshot<Types>) => void): () => void {
    this.ensureActive()
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /**
   * Empties attached lists and releases rows and listeners. Safe to call repeatedly.
   * Further mutations and new subscriptions throw.
   */
  public release(): void {
    if (this.released) {
      return
    }
    this.released = true
    this.config = {}
    const listeners = [...this.listeners]
    this.listeners.clear()
    this.snapshot = { entries: [], animated: false }
    for (const listener of listeners) {
      listener(this.snapshot)
    }
  }

  private ensureActive(): void {
    if (this.released) {
      throw new Error('ListDataSource has been released.')
    }
  }

  private validateIndex(index: number, insertion: boolean): void {
    const maximum = insertion ? this.itemCount : this.itemCount - 1
    if (Number.isInteger(index) === false || index < 0 || index > maximum) {
      throw new RangeError(`ListDataSource index ${index} is outside 0...${maximum}.`)
    }
  }

  private validateItem(item: ListItem<Types>): string {
    if (isValidDimension(item.width) === false || isValidDimension(item.height) === false) {
      throw new RangeError('ListDataSource item dimensions must be finite, non-negative points.')
    }
    return listItemId(item.type, item.key)
  }

  private validateUniqueIdentity(id: string, replacedIndex?: number): void {
    for (const [index, entry] of this.snapshot.entries.entries()) {
      if (entry.id === id && index !== replacedIndex) {
        throw new Error(`ListDataSource contains a duplicate type and key: ${id}.`)
      }
    }
  }

  private isContentEqual<Key extends keyof Types & string>(
    oldItem: ListItem<Types, Key>,
    newItem: ListItem<Types, Key>,
  ): boolean {
    if (oldItem.type !== newItem.type || oldItem.width !== newItem.width || oldItem.height !== newItem.height) {
      return false
    }
    const compare = this.config.isContentEqualByType?.[newItem.type]
    if (compare === undefined) {
      return false
    }
    return compare(oldItem, newItem)
  }

  private publish(entries: readonly ListDataSourceEntry<Types>[], animated: boolean): void {
    const snapshot: ListDataSourceSnapshot<Types> = { entries: entries, animated: animated }
    this.snapshot = snapshot
    const listeners = [...this.listeners]
    for (const listener of listeners) {
      // A listener can synchronously publish a newer snapshot to all subscribers.
      if (this.snapshot !== snapshot) {
        break
      }
      listener(snapshot)
    }
  }
}
