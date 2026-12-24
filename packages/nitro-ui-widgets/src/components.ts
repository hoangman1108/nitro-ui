// The widget vocabulary: a small set of views that every widget platform can draw.
// On iOS each maps to nitro-ui-swiftui. Android will map the same views to Glance.
import { Platform } from 'nitro-ui-core'
import type { SymbolSource } from 'nitro-ui-renderer/symbols'
import {
  HStack,
  Image,
  Link as SwiftUILink,
  Spacer as SwiftUISpacer,
  Text as SwiftUIText,
  VStack,
  ZStack,
  type SwiftUIAlignment,
  type SwiftUIChild,
  type SwiftUIColor,
  type SwiftUIDateStyle,
  type SwiftUIElement,
  type SwiftUIFont,
  type SwiftUIFontWeight,
  type SwiftUIFrame,
  type SwiftUITextStyle,
  type TextChild,
} from 'nitro-ui-swiftui'
import { absoluteURL } from './urls'

/** A view described for the current platform's widget system. */
export type WidgetElement = SwiftUIElement
/** `null`, `undefined` and booleans render nothing, so `cond && <Text />` works. */
export type WidgetChild = SwiftUIChild
export type { TextChild }
/** A hex color (`#RRGGBB` or `#RRGGBBAA`) or a semantic color such as `primary`, `secondary` or `accent`. */
export type WidgetColor = SwiftUIColor
export type TextVariant = 'largeTitle' | 'title' | 'headline' | 'subheadline' | 'body' | 'callout' | 'footnote' | 'caption'
export type FontWeight = SwiftUIFontWeight
export type HorizontalPosition = 'start' | 'center' | 'end'
export type VerticalPosition = 'top' | 'center' | 'bottom'
export type BoxAlignment = 'topStart' | 'top' | 'topEnd' | 'start' | 'center' | 'end' | 'bottomStart' | 'bottom' | 'bottomEnd'
export type DateFormat = SwiftUIDateStyle

export interface LayoutProps {
  padding?: number
  width?: number
  height?: number
  /** Takes the available width: `maxWidth: .infinity` in SwiftUI, `fillMaxWidth()` in Glance. */
  fillWidth?: boolean
  fillHeight?: boolean
  background?: WidgetColor
  cornerRadius?: number
  opacity?: number
}

export interface TextStyleProps extends LayoutProps {
  /** A size that scales with the system text size. */
  variant?: TextVariant
  /** A fixed size in points. Overrides `variant`, so the text no longer scales. */
  size?: number
  weight?: FontWeight
  monospaced?: boolean
  color?: WidgetColor
}

export interface ColumnProps extends LayoutProps {
  /** Where children sit across the column. */
  alignment?: HorizontalPosition
  /** Where the content sits along the column when it fills more height than it needs. */
  justify?: VerticalPosition
  spacing?: number
  children?: WidgetChild
}

export interface RowProps extends LayoutProps {
  /** Where children sit across the row. */
  alignment?: VerticalPosition
  /** Where the content sits along the row when it fills more width than it needs. */
  justify?: HorizontalPosition
  spacing?: number
  children?: WidgetChild
}

export interface BoxProps extends LayoutProps {
  alignment?: BoxAlignment
  children?: WidgetChild
}

export interface TextProps extends TextStyleProps {
  maxLines?: number
  strikethrough?: boolean
  children?: TextChild
}

export interface DateTextProps extends TextStyleProps {
  date: Date
  /** `relative` and `timer` keep counting on screen without a new timeline entry. */
  format: DateFormat
}

export interface IconProps extends LayoutProps {
  /**
   * The symbol to draw, the same source `Image` from nitro-ui-renderer takes. Widgets draw SF Symbols
   * on iOS: `Platform.select({ ios: { sfSymbol: 'star.fill' }, android: { materialSymbol: 'star' } })`.
   */
  image: SymbolSource
  /** The point size. */
  size?: number
  color?: WidgetColor
}

export interface LinkProps extends LayoutProps {
  /**
   * The URL to open when the children are tapped: absolute, such as `myapp://events/42`, or a path
   * such as `/events/42` when app.json sets `scheme`. Small widgets ignore links: give the timeline
   * entry a `url` instead.
   */
  url: string
  children?: WidgetChild
}

export interface SpacerProps {
  /** The smallest space it leaves. */
  size?: number
}

function onIOS<T>(make: () => T): T {
  // The bundler replaces Platform.OS, so other platforms' bundles keep only this error.
  if (Platform.OS !== 'ios') throw new Error('nitro-ui-widgets renders only on iOS so far. Android widgets will use Glance.')
  return make()
}

const textStyles: Record<TextVariant, SwiftUITextStyle> = {
  largeTitle: 'largeTitle',
  title: 'title',
  headline: 'headline',
  subheadline: 'subheadline',
  body: 'body',
  callout: 'callout',
  footnote: 'footnote',
  caption: 'caption',
}

const horizontal: Record<HorizontalPosition, 'leading' | 'center' | 'trailing'> = { start: 'leading', center: 'center', end: 'trailing' }

const alignments: Record<BoxAlignment, SwiftUIAlignment> = {
  topStart: 'topLeading',
  top: 'top',
  topEnd: 'topTrailing',
  start: 'leading',
  center: 'center',
  end: 'trailing',
  bottomStart: 'bottomLeading',
  bottom: 'bottom',
  bottomEnd: 'bottomTrailing',
}

const positions: Record<VerticalPosition, Record<HorizontalPosition, SwiftUIAlignment>> = {
  top: { start: 'topLeading', center: 'top', end: 'topTrailing' },
  center: { start: 'leading', center: 'center', end: 'trailing' },
  bottom: { start: 'bottomLeading', center: 'bottom', end: 'bottomTrailing' },
}

function alignment(vertical: VerticalPosition, across: HorizontalPosition): SwiftUIAlignment {
  return positions[vertical][across]
}

function frame(props: LayoutProps, contentAlignment: SwiftUIAlignment): SwiftUIFrame | undefined {
  if (props.width === undefined && props.height === undefined && props.fillWidth !== true && props.fillHeight !== true) return undefined
  return {
    width: props.width,
    height: props.height,
    maxWidth: props.fillWidth === true ? Infinity : undefined,
    maxHeight: props.fillHeight === true ? Infinity : undefined,
    alignment: contentAlignment,
  }
}

function layout(props: LayoutProps, contentAlignment: SwiftUIAlignment = 'center') {
  return {
    padding: props.padding,
    frame: frame(props, contentAlignment),
    background: props.background,
    cornerRadius: props.cornerRadius,
    opacity: props.opacity,
  }
}

function font(props: TextStyleProps): SwiftUIFont {
  let style: SwiftUIFont['style']
  if (props.variant !== undefined) {
    style = textStyles[props.variant]
  }
  return {
    style: style,
    size: props.size,
    weight: props.weight,
    design: props.monospaced === true ? 'monospaced' : undefined,
  }
}

export function Column(props: ColumnProps): WidgetElement {
  return onIOS(() => VStack({
    ...layout(props, alignment(props.justify ?? 'center', props.alignment ?? 'center')),
    alignment: horizontal[props.alignment ?? 'center'],
    spacing: props.spacing,
    children: props.children,
  }))
}

export function Row(props: RowProps): WidgetElement {
  return onIOS(() => HStack({
    ...layout(props, alignment(props.alignment ?? 'center', props.justify ?? 'center')),
    alignment: props.alignment ?? 'center',
    spacing: props.spacing,
    children: props.children,
  }))
}

export function Box(props: BoxProps): WidgetElement {
  const position = alignments[props.alignment ?? 'center']
  return onIOS(() => ZStack({ ...layout(props, position), alignment: position, children: props.children }))
}

export function Text(props: TextProps): WidgetElement {
  return onIOS(() => SwiftUIText({
    ...layout(props),
    font: font(props),
    foregroundStyle: props.color,
    lineLimit: props.maxLines,
    strikethrough: props.strikethrough,
    children: props.children,
  }))
}

export function DateText(props: DateTextProps): WidgetElement {
  return onIOS(() => SwiftUIText({ ...layout(props), font: font(props), foregroundStyle: props.color, date: props.date, dateStyle: props.format }))
}

export function Icon(props: IconProps): WidgetElement {
  return onIOS(() => {
    const source = props.image
    if (!('sfSymbol' in source)) {
      throw new Error(`Widgets draw SF Symbols on iOS, but this Icon has the Material Symbol "${source.materialSymbol}". Pass { sfSymbol } on iOS, for example with Platform.select.`)
    }
    return Image({
      ...layout(props),
      systemName: source.sfSymbol,
      font: { size: props.size, weight: source.weight },
      imageScale: source.scale,
      foregroundStyle: props.color,
    })
  })
}

export function Link(props: LinkProps): WidgetElement {
  return onIOS(() => SwiftUILink({ ...layout(props), destination: absoluteURL(props.url, 'A Link'), children: props.children }))
}

export function Spacer(props: SpacerProps): WidgetElement {
  return onIOS(() => SwiftUISpacer({ minLength: props.size }))
}
