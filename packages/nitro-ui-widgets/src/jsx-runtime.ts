// Widget files compile their JSX against this runtime. It builds view descriptions
// directly, with no reconciler: a widget renders once per timeline entry.
import { Fragment, jsx } from 'nitro-ui-swiftui/jsx-runtime'
import type { WidgetElement } from './components'

export type JSXElement = WidgetElement | ReadonlyArray<WidgetElement>

export { Fragment, jsx, jsx as jsxDEV, jsx as jsxs }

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
