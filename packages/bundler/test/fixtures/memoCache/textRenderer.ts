import { createContext, type ReactNode } from 'react'
import createReconciler, { type HostConfig } from 'react-reconciler'
import { DefaultEventPriority } from 'react-reconciler/constants'

interface TextNode {
  text: string
}

interface Container {
  children: TextNode[]
}

type HostContext = Readonly<Record<string, never>>

// React's development build reports a missing host context.
const hostContext: HostContext = {}

type TextHostConfig = HostConfig<
  // Type, Props
  never, never,
  Container,
  // Instance
  never,
  TextNode,
  // ActivityInstance, SuspenseInstance, HydratableInstance, FormInstance
  never, never, never, never,
  // PublicInstance
  TextNode,
  HostContext,
  // ChildSet
  never,
  // TimeoutHandle, NoTimeout
  ReturnType<typeof setTimeout>, -1,
  // TransitionStatus
  null,
  // SuspendedState
  undefined,
  // RendererInspectionConfig
  null,
  // FormStateMarkerInstance, HoistableRoot, Resource
  never, never, never
>

function unsupported(): never {
  throw new Error('This renderer only shows text.')
}

/** A React renderer whose components return strings, for tests that only need React's render and commit phases. */
export function createTextRoot() {
  let updatePriority = DefaultEventPriority
  const hostConfig: TextHostConfig = {
    supportsMutation: true,
    supportsPersistence: false,
    supportsHydration: false,
    supportsMicrotasks: true,
    isPrimaryRenderer: true,
    rendererVersion: '0.0.0',
    rendererPackageName: 'text-renderer',
    extraDevToolsConfig: null,
    bindToConsole(methodName, args) {
      const method: unknown = Reflect.get(console, methodName)
      if (typeof method !== 'function') throw new Error(`console.${methodName} is not a function.`)
      return () => Reflect.apply(method, console, args)
    },
    createInstance: unsupported,
    appendInitialChild: unsupported,
    finalizeInitialChildren: unsupported,
    commitUpdate: unsupported,
    appendChild: unsupported,
    insertBefore: unsupported,
    removeChild: unsupported,
    hideInstance: unsupported,
    unhideInstance: unsupported,
    resetTextContent: unsupported,
    createTextInstance(text) {
      return { text: text }
    },
    commitTextUpdate(node, _previous, text) {
      node.text = text
    },
    appendChildToContainer(container, child) {
      container.children.push(child)
    },
    insertInContainerBefore(container, child, before) {
      container.children.splice(container.children.indexOf(before), 0, child)
    },
    removeChildFromContainer(container, child) {
      container.children.splice(container.children.indexOf(child), 1)
    },
    clearContainer(container) {
      container.children.length = 0
    },
    hideTextInstance: unsupported,
    unhideTextInstance: unsupported,
    shouldSetTextContent() {
      return false
    },
    getRootHostContext() {
      return hostContext
    },
    getChildHostContext(context) {
      return context
    },
    getPublicInstance(node) {
      return node
    },
    prepareForCommit() {
      return null
    },
    resetAfterCommit() {},
    preparePortalMount() {},
    detachDeletedInstance() {},
    scheduleTimeout(handler, delay) {
      return setTimeout(handler, delay ?? 0)
    },
    cancelTimeout(handle) {
      clearTimeout(handle)
    },
    noTimeout: -1,
    scheduleMicrotask(task) {
      queueMicrotask(task)
    },
    setCurrentUpdatePriority(priority) {
      updatePriority = priority
    },
    getCurrentUpdatePriority() {
      return updatePriority
    },
    resolveUpdatePriority() {
      return updatePriority
    },
    shouldAttemptEagerTransition() {
      return false
    },
    trackSchedulerEvent() {},
    resolveEventTimeStamp() {
      return performance.now()
    },
    resolveEventType() {
      return null
    },
    requestPostPaintCallback() {},
    maySuspendCommit() {
      return false
    },
    maySuspendCommitOnUpdate() {
      return false
    },
    maySuspendCommitInSyncRender() {
      return false
    },
    preloadInstance() {
      return false
    },
    startSuspendingCommit() {},
    suspendInstance() {},
    suspendOnActiveViewTransition() {},
    waitForCommitToBeReady() {
      return null
    },
    getSuspendedCommitReason() {
      return null
    },
    getInstanceFromNode: unsupported,
    beforeActiveInstanceBlur() {},
    afterActiveInstanceBlur() {},
    prepareScopeUpdate: unsupported,
    getInstanceFromScope: unsupported,
    resetFormInstance() {},
    NotPendingTransition: null,
    HostTransitionContext: createContext(null),
  }
  const reconciler = createReconciler(hostConfig)
  const container: Container = { children: [] }
  const errors: unknown[] = []
  function onError(error: unknown) {
    errors.push(error)
  }
  // A concurrent root, like the one nitro-ui-renderer creates.
  const root = reconciler.createContainer(container, 1, null, false, false, '', onError, onError, onError, () => {}, null)
  return {
    render(children: ReactNode) {
      reconciler.updateContainer(children, root)
    },
    text() {
      if (errors.length > 0) throw new Error(`React reported ${errors.length} errors.`, { cause: errors[0] })
      return container.children.map((child) => child.text).join('')
    },
  }
}

/** Lets React finish the work it scheduled, including work that a resolved promise starts. */
export async function settle() {
  for (let turn = 0; turn < 8; turn++) {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0)
    })
  }
}
