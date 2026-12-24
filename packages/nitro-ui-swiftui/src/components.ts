import type {
  SwiftUIAlignment,
  SwiftUIDateStyle,
  SwiftUIFont,
  SwiftUIFrame,
  SwiftUIImageScale,
  SwiftUIModifiers,
  SwiftUINode,
  SwiftUIStackNode,
} from './specs/SwiftUITree.nitro'

/** A hex color (`#RRGGBB` or `#RRGGBBAA`) or a SwiftUI semantic color. */
export type SwiftUIColor =
  | `#${string}`
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'accent'
  | 'background'
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'mint'
  | 'teal'
  | 'blue'
  | 'indigo'
  | 'purple'
  | 'pink'
  | 'gray'
  | 'white'
  | 'black'
  | 'clear'

/** A described view. Stacks keep their children here until the tree is flattened for native code. */
export interface SwiftUIElement {
  node: SwiftUINode
  children: ReadonlyArray<SwiftUIElement>
}

/** `null`, `undefined` and booleans render nothing, so `cond && <Text />` works. */
export type SwiftUIChild = SwiftUIElement | ReadonlyArray<SwiftUIChild> | null | undefined | boolean
export type TextChild = string | number | ReadonlyArray<TextChild> | null | undefined | boolean

/** SwiftUI view modifiers, named as in SwiftUI. */
export interface ModifierProps {
  padding?: number
  frame?: SwiftUIFrame
  foregroundStyle?: SwiftUIColor
  background?: SwiftUIColor
  cornerRadius?: number
  opacity?: number
}

export interface VStackProps extends ModifierProps {
  alignment?: 'leading' | 'center' | 'trailing'
  spacing?: number
  children?: SwiftUIChild
}

export interface HStackProps extends ModifierProps {
  alignment?: 'top' | 'center' | 'bottom'
  spacing?: number
  children?: SwiftUIChild
}

export interface ZStackProps extends ModifierProps {
  alignment?: SwiftUIAlignment
  children?: SwiftUIChild
}

interface TextStyleProps extends ModifierProps {
  font?: SwiftUIFont
}

/** `Text("…")`, or `Text(date, style:)`, which keeps counting on screen for `relative` and `timer`. */
export type TextProps = TextStyleProps & (
  | { children?: TextChild; lineLimit?: number; strikethrough?: boolean; date?: undefined }
  | { date: Date; dateStyle: SwiftUIDateStyle; children?: undefined }
)

export interface ImageProps extends ModifierProps {
  /** An SF Symbol name. */
  systemName: string
  font?: SwiftUIFont
  imageScale?: SwiftUIImageScale
}

export interface LinkProps extends ModifierProps {
  /** An absolute URL, such as `myapp://events/42`. */
  destination: string
  children?: SwiftUIChild
}

export interface SpacerProps {
  minLength?: number
}

function modifiers(props: ModifierProps): SwiftUIModifiers {
  return {
    padding: props.padding,
    frame: props.frame,
    foregroundStyle: props.foregroundStyle,
    background: props.background,
    cornerRadius: props.cornerRadius,
    opacity: props.opacity,
  }
}

function isChildArray(child: SwiftUIElement | ReadonlyArray<SwiftUIChild>): child is ReadonlyArray<SwiftUIChild> {
  return Array.isArray(child)
}

export function flattenChildren(child: SwiftUIChild, into: SwiftUIElement[] = []): SwiftUIElement[] {
  if (child === null || child === undefined || typeof child === 'boolean') return into
  if (isChildArray(child)) {
    for (const nested of child) flattenChildren(nested, into)
    return into
  }
  into.push(child)
  return into
}

function text(child: TextChild): string {
  if (child === null || child === undefined || typeof child === 'boolean') return ''
  if (typeof child === 'string') return child
  if (typeof child === 'number') return String(child)
  return child.map(text).join('')
}

function stack(axis: SwiftUIStackNode['axis'], alignment: SwiftUIAlignment, spacing: number | undefined, props: ModifierProps & { children?: SwiftUIChild }): SwiftUIElement {
  const node: SwiftUIStackNode = { axis: axis, alignment: alignment, spacing: spacing, children: [], modifiers: modifiers(props) }
  return { node: node, children: flattenChildren(props.children) }
}

function leaf(node: SwiftUINode): SwiftUIElement {
  return { node: node, children: [] }
}

export function VStack(props: VStackProps): SwiftUIElement {
  return stack('vertical', props.alignment ?? 'center', props.spacing, props)
}

export function HStack(props: HStackProps): SwiftUIElement {
  return stack('horizontal', props.alignment ?? 'center', props.spacing, props)
}

export function ZStack(props: ZStackProps): SwiftUIElement {
  return stack('layered', props.alignment ?? 'center', undefined, props)
}

export function Text(props: TextProps): SwiftUIElement {
  const font = props.font ?? {}
  if (props.date !== undefined) {
    return leaf({ date: props.date.getTime(), dateStyle: props.dateStyle, font: font, modifiers: modifiers(props) })
  }
  return leaf({ text: text(props.children), font: font, lineLimit: props.lineLimit, strikethrough: props.strikethrough ?? false, modifiers: modifiers(props) })
}

export function Image(props: ImageProps): SwiftUIElement {
  return leaf({ systemName: props.systemName, font: props.font ?? {}, imageScale: props.imageScale, modifiers: modifiers(props) })
}

/** `Link(destination:)`: opens the URL when its children are tapped. */
export function Link(props: LinkProps): SwiftUIElement {
  return { node: { control: 'link', url: props.destination, children: [], modifiers: modifiers(props) }, children: flattenChildren(props.children) }
}

export function Spacer(props: SpacerProps): SwiftUIElement {
  return leaf({ minLength: props.minLength ?? 0 })
}

/** Groups children without adding a view. */
export function Fragment(props: { children?: SwiftUIChild }): ReadonlyArray<SwiftUIElement> {
  return flattenChildren(props.children)
}
