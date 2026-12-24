import type { SFSymbol } from 'sf-symbols-typescript'
import type { Image } from '../../specs/Image/Image.nitro'
import { ImageFactory, type SymbolScale, type SymbolWeight } from '../../specs/Image/ImageFactory.nitro'

export type { SymbolScale, SymbolWeight }

/** An SF Symbol drawn by the system. iOS only. */
export interface SFSymbolSource {
  /** The SF Symbol's name, for example `'star.fill'`. */
  sfSymbol: SFSymbol
  /**
   * The stroke weight. Match it to the weight of the text beside the symbol.
   * @default 'regular'
   */
  weight?: SymbolWeight
  /**
   * The size relative to the text the symbol is set beside. Visible with `resizeMode="center"`,
   * which draws the symbol at its natural size.
   * @default 'medium'
   */
  scale?: SymbolScale
}

/**
 * Material Symbol names, filled in by `nitro-ui-material-symbols` so names are type-checked.
 * Without it, any string is accepted.
 */
export interface MaterialSymbolNames {}

/** A Material Symbol's name, for example `'star'`. */
export type MaterialSymbolName = [keyof MaterialSymbolNames] extends [never] ? string : keyof MaterialSymbolNames

/** The stroke weight of a Material Symbol. */
export type MaterialSymbolWeight = 100 | 200 | 300 | 400 | 500 | 600 | 700

/** The Material Symbols family to draw from. */
export type MaterialSymbolStyle = 'outlined' | 'rounded' | 'sharp'

/**
 * A Material Symbol. Requires the `nitro-ui-material-symbols` bundler plugin, which
 * replaces each source with the icon's vector image when the app is built. Write the
 * name and options as literals so the build can find them.
 */
export interface MaterialSymbolSource {
  /** The Material Symbol's name, for example `'star'`. */
  materialSymbol: MaterialSymbolName
  /**
   * Draw the filled variant.
   * @default false
   */
  fill?: boolean
  /**
   * The stroke weight. Weights other than 400 need the matching `@material-symbols/svg-<weight>` package.
   * @default 400
   */
  weight?: MaterialSymbolWeight
  /** @default 'outlined' */
  style?: MaterialSymbolStyle
}

/**
 * A symbol shown as an image. Use `Platform.select` from `nitro-ui-core`
 * to pass an SF Symbol on iOS and a Material Symbol on Android.
 */
export type SymbolSource = SFSymbolSource | MaterialSymbolSource

// Symbols are small and an app uses a bounded set, so every one stays loaded for the app's lifetime.
const sfSymbolImages = new Map<string, Image>()

function sfSymbolKey(source: SFSymbolSource): string {
  return `${source.sfSymbol}:${source.weight ?? ''}:${source.scale ?? ''}`
}

/** Whether two sources draw the same symbol, so the view can keep its image. */
export function isSameSymbol(source: SymbolSource, other: SymbolSource): boolean {
  if ('sfSymbol' in source) {
    return 'sfSymbol' in other && sfSymbolKey(source) === sfSymbolKey(other)
  }
  // The build replaces every Material Symbol it can find, so one that reaches the view always fails to load.
  return false
}

/** Throws a clear error when a Material Symbol source reaches runtime without bundler replacement. */
export function throwUnbundledMaterialSymbol(source: MaterialSymbolSource): never {
  throw new Error(`The build didn't include the Material Symbol "${source.materialSymbol}". Add "nitro-ui-material-symbols/bundler" to bundler.plugins in app.json, write the source as a literal such as { materialSymbol: 'star' }, and rebuild the app.`)
}

/**
 * Returns the native image for an SF Symbol. Equal sources share one image, so
 * re-rendering with a new object for the same symbol keeps the view's image.
 * @throws On Android, or if the source is not an SF Symbol.
 */
export function loadSymbolImage(source: SFSymbolSource): Image {
  if (typeof source !== 'object' || source === null || !('sfSymbol' in source)) {
    throw new Error('loadSymbolImage only accepts an SF Symbol source such as { sfSymbol: \'star.fill\' }.')
  }
  const key = sfSymbolKey(source)
  const cached = sfSymbolImages.get(key)
  if (cached !== undefined) return cached
  const options = { weight: source.weight, scale: source.scale }
  const image = ImageFactory.loadFromSymbol(source.sfSymbol, options)
  sfSymbolImages.set(key, image)
  return image
}
