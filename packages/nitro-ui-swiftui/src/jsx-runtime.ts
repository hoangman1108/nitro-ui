// A JSX runtime that builds SwiftUI view descriptions directly. There is no
// reconciler: a tree is described once and drawn by native code.
import { Fragment, type SwiftUIElement } from './components'

export type JSXElement = SwiftUIElement | ReadonlyArray<SwiftUIElement>

export function jsx<P>(type: (props: P) => JSXElement, props: P): JSXElement {
  return type(props)
}

export { Fragment, jsx as jsxDEV, jsx as jsxs }

export declare namespace JSX {
  type Element = JSXElement
  type ElementType = (props: never) => JSXElement
  interface ElementChildrenAttribute {
    children: {}
  }
  interface IntrinsicElements {}
  interface IntrinsicAttributes {
    key?: string | number
  }
}
