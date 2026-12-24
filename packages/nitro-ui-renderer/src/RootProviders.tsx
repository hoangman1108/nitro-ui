import type { ReactNode } from 'react'
import { RendererContext, type RendererContextValue } from './contexts/RendererContext'
import { RootContext } from './contexts/RootContext'
import { WindowSceneContext } from './hooks/useWindowScene'
import type { WindowScene } from './specs/WindowScene.nitro'
import type { ViewController } from './specs/ViewController.nitro'

export interface RootProvidersProps {
  /** The renderer that owns this React root and its portals. */
  renderer: RendererContextValue
  /**
   * The view controller hosting this React root. Test renderers may omit it when nothing
   * reads it. Components that do then fail with the "must be used inside a NitroUI root" error.
   */
  viewController?: ViewController
  scene?: WindowScene
  children: ReactNode
}

/**
 * Provides the contexts NitroUI components need from the root they render in.
 * `renderRoot` wraps every root in it. Test renderers render their tree in it too.
 */
export function RootProviders(props: RootProvidersProps): ReactNode {
  return (
    <RendererContext value={props.renderer}>
      <RootContext value={props.viewController}>
        <WindowSceneContext value={props.scene}>{props.children}</WindowSceneContext>
      </RootContext>
    </RendererContext>
  )
}
