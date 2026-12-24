import { iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/SwiftUITree'

export type SwiftUIStackAxis = 'vertical' | 'horizontal' | 'layered'
export type SwiftUIAlignment = 'topLeading' | 'top' | 'topTrailing' | 'leading' | 'center' | 'trailing' | 'bottomLeading' | 'bottom' | 'bottomTrailing'
export type SwiftUITextStyle = 'largeTitle' | 'title' | 'title2' | 'title3' | 'headline' | 'subheadline' | 'body' | 'callout' | 'footnote' | 'caption' | 'caption2'
export type SwiftUIFontWeight = 'ultraLight' | 'thin' | 'light' | 'regular' | 'medium' | 'semibold' | 'bold' | 'heavy' | 'black'
export type SwiftUIImageScale = 'small' | 'medium' | 'large'
export type SwiftUIFontDesign = 'default' | 'rounded' | 'monospaced' | 'serif'
export type SwiftUIDateStyle = 'relative' | 'timer' | 'time' | 'date' | 'offset'

/** `.font(...)`: a Dynamic Type style, or a fixed size that no longer scales. */
export interface SwiftUIFont {
  style?: SwiftUITextStyle
  size?: number
  weight?: SwiftUIFontWeight
  design?: SwiftUIFontDesign
}

/** `.frame(...)`. A maximum of `Infinity` fills the available space. */
export interface SwiftUIFrame {
  width?: number
  height?: number
  maxWidth?: number
  maxHeight?: number
  alignment?: SwiftUIAlignment
}

/** Modifiers in the order native code applies them. Colors are `#RRGGBB`, `#RRGGBBAA` or a semantic name. */
export interface SwiftUIModifiers {
  padding?: number
  frame?: SwiftUIFrame
  foregroundStyle?: string
  background?: string
  cornerRadius?: number
  opacity?: number
}

// Nitro can't express recursive types, so a tree is a flat node table and stacks
// refer to their children by index. Each node has a required field the others lack,
// which tells the variant cases apart.

export interface SwiftUIStackNode {
  axis: SwiftUIStackAxis
  alignment: SwiftUIAlignment
  spacing?: number
  /** Indices into the tree's nodes. */
  children: number[]
  modifiers: SwiftUIModifiers
}

export interface SwiftUITextNode {
  text: string
  font: SwiftUIFont
  lineLimit?: number
  strikethrough: boolean
  modifiers: SwiftUIModifiers
}

export interface SwiftUIDateNode {
  /** Milliseconds since the Unix epoch. */
  date: number
  dateStyle: SwiftUIDateStyle
  font: SwiftUIFont
  modifiers: SwiftUIModifiers
}

export interface SwiftUIImageNode {
  /** An SF Symbol name. */
  systemName: string
  font: SwiftUIFont
  /** `.imageScale(...)`: the symbol's size relative to the font. */
  imageScale?: SwiftUIImageScale
  modifiers: SwiftUIModifiers
}

export interface SwiftUISpacerNode {
  minLength: number
}

/** `button` and `toggle` run App Intents, which a later change adds. Until then they draw only their label. */
export type SwiftUIControlKind = 'link' | 'button' | 'toggle'

/** A view that wraps its children and reacts to taps, such as `Link`. */
export interface SwiftUIControlNode {
  control: SwiftUIControlKind
  /** The absolute URL a `link` opens. */
  url?: string
  /** Indices into the tree's nodes, drawn as the control's label. */
  children: number[]
  modifiers: SwiftUIModifiers
}

export type SwiftUINode = SwiftUIStackNode | SwiftUITextNode | SwiftUIDateNode | SwiftUIImageNode | SwiftUISpacerNode | SwiftUIControlNode

/**
 * An immutable SwiftUI view tree that native code can draw, for example in a widget.
 * Other Nitro modules pass it across their own boundaries: Nitro shares HybridObjects
 * between modules, but would generate a second, incompatible copy of the node structs.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridSwiftUITree' } })
export declare class SwiftUITree extends HybridObject {
  /** @param root The index of the root node in `nodes`. */
  public constructor(nodes: SwiftUINode[], root: number)

  readonly nodes: SwiftUINode[]
  readonly root: number
}
