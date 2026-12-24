import { afterAll, beforeEach, mock } from 'bun:test'
import type { ReactNode } from 'react'
import type { RendererContextValue } from '../src/testing'
import type { HybridObject } from 'nitro-core'
import type { View as NativeView, CornerCurve } from '../src/specs/View.nitro'
import type { Corner } from '../src/specs/Corner'
import type { Frame } from '../src/specs/Frame'
import type { Size } from '../src/specs/Size'
import type { GestureRecognizer } from '../src/specs/Gestures/GestureRecognizer.nitro'
import type { ListItemDescriptor, ListView as NativeListView } from '../src/specs/ListView.nitro'

// Fake native views for List tests. Importing this module replaces the native
// hybrids, so import List and its data source from here.

interface LayoutNode {
  view: FakeView
  children: number[]
  owner?: number
}
let nextNode = 1
const nodes = new Map<number, LayoutNode>()
const created: FakeView[] = []

function nodeFor(pointer: number): LayoutNode {
  const node = nodes.get(pointer)
  if (node === undefined) throw new Error(`Unknown test layout node: ${pointer}`)
  return node
}

function fakeView(view: NativeView | undefined): FakeView {
  if (view instanceof FakeView) return view
  throw new Error('Expected a test native view')
}

class FakeView implements NativeView {
  clipsToBounds = false
  readonly layoutNodePtr = nextNode++
  frame: Frame = { x: 0, y: 0, width: 320, height: 60 }
  readonly sizeListeners = new Set<(size: Size) => void>()
  parent?: FakeView
  children: FakeView[] = []
  text?: string
  backgroundColor?: number
  borderWidth?: number
  borderColor?: number
  opacity = 1
  cornerRadius = 0
  cornerCurve: CornerCurve = 'circular'
  maskedCorners: Corner[] = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight']
  safeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 }
  translation = { x: 0, y: 0, z: 0 }
  scale = { x: 1, y: 1, z: 1 }
  rotation = 0
  isUserInteractionEnabled = true

  constructor(readonly kind: string) {
    nodes.set(this.layoutNodePtr, { view: this, children: [] })
    created.push(this)
  }
  appendChild(value: NativeView) {
    const child = fakeView(value)
    child.parent?.removeChild(child)
    child.parent = this
    this.children.push(child)
  }
  insertBefore(value: NativeView, beforeValue: NativeView) {
    const child = fakeView(value)
    const before = fakeView(beforeValue)
    child.parent?.removeChild(child)
    const index = this.children.indexOf(before)
    child.parent = this
    this.children.splice(index, 0, child)
  }
  removeChild(value: NativeView) {
    const child = fakeView(value)
    this.children = this.children.filter(candidate => candidate !== child)
    child.parent = undefined
  }
  getFrame() { return this.frame }
  getFrameInWindow() { return this.frame }
  setFrame(value: Frame) { this.frame = value }
  setHidden(_hidden: boolean) {}
  setBackgroundColor(value?: number) { this.backgroundColor = value }
  setBorderColor(value?: number) { this.borderColor = value }
  setTranslation(x: number, y: number, z: number) { this.translation = { x: x, y: y, z: z } }
  setScale(x: number, y: number, z: number) { this.scale = { x: x, y: y, z: z } }
  setRotation(degrees: number) { this.rotation = degrees }
  setGestureRecognizers(_recognizers?: GestureRecognizer[]) {}
  afterUpdate() {}
  animate(): never { throw new Error('Animations are outside this renderer test') }
  animateSpring(): never { throw new Error('Animations are outside this renderer test') }
  equals(other: HybridObject) { return other === this }
  dispose() {}
}

class FakeLabel extends FakeView {
  constructor() { super('text') }
}

class FakeListView extends FakeView implements Pick<NativeListView, 'applySnapshot' | 'clearDataSource' | 'clearRefreshControl' | 'setRefreshControl'> {
  showsVerticalScrollIndicator = true
  showsHorizontalScrollIndicator = true
  descriptors: ListItemDescriptor[] = []
  renderCell?: Parameters<NativeListView['applySnapshot']>[2]
  cells = new Map<number, { content: FakeView; itemId: string }>()
  /** Native `applySnapshot` calls made by the List. */
  applySnapshotCalls = 0
  /** Calls of the render callback, from rebinds and from requested cells. */
  renderCalls = 0

  constructor() { super('list') }
  setHorizontal(_horizontal: boolean) {}
  setEstimatedItemSize(_size?: number) {}
  applySnapshot(items: ListItemDescriptor[], _animated: boolean, render: Parameters<NativeListView['applySnapshot']>[2], onApplied: () => void) {
    this.applySnapshotCalls += 1
    const previous = new Map<string, number>()
    for (const item of this.descriptors) previous.set(item.id, item.version)
    this.descriptors = items
    const countedRender: Parameters<NativeListView['applySnapshot']>[2] = (cellId, content, itemId, index) => {
      this.renderCalls += 1
      render(cellId, content, itemId, index)
    }
    this.renderCell = countedRender
    // UIKit and RecyclerView rebind visible cells whose version changed.
    for (const [index, item] of items.entries()) {
      if (previous.get(item.id) === item.version) continue
      for (const [cellId, cell] of this.cells) {
        if (cell.itemId === item.id) countedRender(cellId, cell.content, item.id, index)
      }
    }
    onApplied()
  }
  requestCell(cellId: number, index: number, content: FakeView) {
    const item = this.descriptors[index]
    const render = this.renderCell
    if (item === undefined || render === undefined) throw new Error('Missing list snapshot')
    this.cells.set(cellId, { content: content, itemId: item.id })
    render(cellId, content, item.id, index)
  }
  refreshCallback: (() => void) | undefined
  setRefreshControl(onRefresh: () => void) { this.refreshCallback = onRefresh }
  clearRefreshControl() { this.refreshCallback = undefined }
  clearDataSource() {
    this.renderCell = undefined
    this.cells.clear()
  }
}

function detachNode(pointer: number) {
  const child = nodeFor(pointer)
  if (child.owner === undefined) return
  const parent = nodeFor(child.owner)
  parent.children = parent.children.filter(value => value !== pointer)
  child.owner = undefined
}
function applyTestFrames(pointer: number) {
  const node = nodeFor(pointer)
  node.view.setFrame({ x: 0, y: 0, width: 320, height: 60 })
  for (const child of node.children) applyTestFrames(child)
}

const layoutImpl = {
  NLNullNode() { return 0 },
  NLNodeFromHandle(pointer: number) { return pointer },
  NLChildCount(pointer: number) { return nodeFor(pointer).children.length },
  NLFirstChild(pointer: number) { return nodeFor(pointer).children[0] ?? 0 },
  NLAppendChild(parent: number, child: number) {
    detachNode(child)
    nodeFor(child).owner = parent
    nodeFor(parent).children.push(child)
  },
  NLInsertBefore(parent: number, child: number, before: number) {
    if (child === before) return
    detachNode(child)
    const children = nodeFor(parent).children
    const index = children.indexOf(before)
    if (index < 0) throw new Error('Missing reference child')
    nodeFor(child).owner = parent
    children.splice(index, 0, child)
  },
  NLRemoveChild(parent: number, child: number) {
    if (nodeFor(child).owner === parent) detachNode(child)
  },
  NLSolve() {},
  NLApplyLayout: applyTestFrames,
}
const layoutMock = new Proxy(layoutImpl, {
  get(target, property): unknown {
    if (property in target) { const value: unknown = Reflect.get(target, property); return value }
    if (typeof property === 'string' && property.startsWith('NLSet')) return () => {}
    return property
  },
})
const originalLayout = Object.getOwnPropertyDescriptor(globalThis, 'nitroLayout')
Object.defineProperty(globalThis, 'nitroLayout', { value: layoutMock, configurable: true })

afterAll(() => {
  if (originalLayout === undefined) {
    Reflect.deleteProperty(globalThis, 'nitroLayout')
  } else {
    Object.defineProperty(globalThis, 'nitroLayout', originalLayout)
  }
})
mock.module('../src/hybrids', () => ({
  Application: { createView: () => new FakeView('view') },
  Label: FakeLabel,
}))
mock.module('../src/specs/ListView.nitro', () => ({ ListView: FakeListView }))
mock.module('../src/specs/ViewSizeObserver.nitro', () => ({
  ViewSizeObserver: {
    subscribe(view: NativeView, listener: (size: Size) => void) {
      const { sizeListeners } = fakeView(view)
      sizeListeners.add(listener)
      return { remove: () => { sizeListeners.delete(listener) } }
    },
  },
}))
// The renderer reads Platform for the iOS-only Text renderer hint. Loading the real module needs native Nitro Modules.
mock.module('nitro-ui-core', () => ({ Platform: { OS: 'android' } }))
const { createNitroRenderer } = await import('../src/NitroRendererHostConfig')
const { RootProviders } = await import('../src/testing')
const { Text } = await import('../src/components/Text')
const { View } = await import('../src/components/View')
const { List } = await import('../src/components/List/List')
const { ListDataSource } = await import('../src/components/List/ListDataSource')

function mount() {
  const root = new FakeView('root')
  const nitroRenderer = createNitroRenderer(root)
  const counts = { portals: 0 }
  // List creates one portal per bound cell on each of its renders.
  const renderer: RendererContextValue = {
    flushSync: nitroRenderer.flushSync,
    createPortal: (children, container, key) => {
      counts.portals += 1
      return nitroRenderer.createPortal(children, container, key)
    },
  }
  const reconciler = nitroRenderer.reconciler
  const fail = (error: unknown) => { throw error }
  const fiber = reconciler.createContainer({ rootView: root }, 1, null, false, false, 'test', fail, fail, fail, () => {}, null)
  return {
    root: root,
    renderer: renderer,
    counts: counts,
    render(content: ReactNode) {
      const element = <RootProviders renderer={renderer}>{content}</RootProviders>
      reconciler.updateContainerSync(element, fiber, null, null)
      reconciler.flushSyncWork()
    },
    unmount() {
      reconciler.updateContainerSync(null, fiber, null, null)
      reconciler.flushSyncWork()
      reconciler.flushPassiveEffects()
    },
  }
}
function texts(view: FakeView): string[] {
  const result: string[] = []
  if (view.text != null) result.push(view.text)
  for (const child of view.children) {
    const childTexts = texts(child)
    result.push(...childTexts)
  }
  return result
}
function listView(): FakeListView {
  const view = created.find(view => view instanceof FakeListView)
  if (view instanceof FakeListView) return view
  throw new Error('Expected a native list')
}

beforeEach(() => { created.length = 0 })


export { FakeView, FakeListView, List, ListDataSource, Text, View, created, fakeView, listView, mount, texts }
