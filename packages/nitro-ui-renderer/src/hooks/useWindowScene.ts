import { createContext, useContext } from 'react'
import type { WindowScene } from '../specs/WindowScene.nitro'

export const WindowSceneContext = createContext<WindowScene | undefined>(undefined)

/** Returns the scene passed to this root by registerApp or renderRoot. */
export function useWindowScene(): WindowScene {
  const scene = useContext(WindowSceneContext)
  if (scene === undefined) {
    throw new Error('useWindowScene requires registerApp or a scene passed to renderRoot.')
  }
  return scene
}
