import type { GestureRecognizer, ViewSpec } from 'nitro-ui-renderer'

export function isTouchInside(recognizer: GestureRecognizer, view: ViewSpec): boolean {
  const { x, y } = recognizer.location(view)
  const { width, height } = view.getFrame()
  return x >= 0 && x < width && y >= 0 && y < height
}
