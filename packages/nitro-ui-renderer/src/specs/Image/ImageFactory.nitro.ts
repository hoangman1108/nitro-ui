import { Android, iOS, type HybridObject } from 'nitro-core'
import type { Image, RawPixelData } from './Image.nitro'

export * from '#nitro/ImageFactory'

/**
 * Represents a Color in an {@linkcode Image}.
 * - {@linkcode r}: The Red channel, ranging from 0.0 to 1.0.
 * - {@linkcode g}: The Green channel, ranging from 0.0 to 1.0.
 * - {@linkcode b}: The Blue channel, ranging from 0.0 to 1.0.
 * - {@linkcode a}: The Alpha channel, ranging from 0.0 to 1.0.
 * If the {@linkcode Image} has no alpha channel, this value is ignored.
 */
export interface Color {
  r: number
  g: number
  b: number
  a?: number
}

/** The stroke weight of a symbol, matching the system font weights. */
export type SymbolWeight =
  | 'ultraLight'
  | 'thin'
  | 'light'
  | 'regular'
  | 'medium'
  | 'semibold'
  | 'bold'
  | 'heavy'
  | 'black'

/** The size of a symbol relative to the text it appears beside. */
export type SymbolScale = 'small' | 'medium' | 'large'

/** How to draw a symbol. Omitted fields use the system defaults. */
export interface SymbolOptions {
  weight?: SymbolWeight
  scale?: SymbolScale
}

@Android({ language: 'kotlin', implementation: { className: 'HybridImageFactory' } })
@iOS({
  language: 'swift',
  implementation: {
    className: 'HybridImageFactory'
  },
})
export declare class ImageFactory extends HybridObject {
  /**
   * Synchronously creates a new blank {@linkcode Image} of the given size.
   * @param width The width of the new Image
   * @param height The height of the new Image
   * @param enableAlpha Whether to add an alpha channel for transparency
   * @param fill If set, fill the whole image with the given color
   */
  static createBlankImage(
    width: number,
    height: number,
    enableAlpha: boolean,
    fill?: Color,
  ): Image
  /**
   * Asynchronously creates a new blank {@linkcode Image} of the given size.
   * @param width The width of the new Image
   * @param height The height of the new Image
   * @param enableAlpha Whether to add an alpha channel for transparency
   * @param fill If set, fill the whole image with the given color
   */
  static createBlankImageAsync(
    width: number,
    height: number,
    enableAlpha: boolean,
    fill?: Color,
  ): Promise<Image>

  /**
   * Synchronously loads an {@linkcode Image} from the given {@linkcode filePath}.
   * @param filePath The filesystem path of the {@linkcode Image}, including its file extension. This is not a URL, so don't pass a `file://` prefix.
   * @throws If the {@linkcode filePath} is invalid.
   * @throws If the data at the given {@linkcode filePath} cannot be parsed as an {@linkcode Image}.
   */
  static loadFromFile(filePath: string): Image
  /**
   * Asynchronously loads an {@linkcode Image} from the given {@linkcode filePath}.
   * @param filePath The filesystem path of the {@linkcode Image}, including its file extension. This is not a URL, so don't pass a `file://` prefix.
   * @throws If the {@linkcode filePath} is invalid.
   * @throws If the data at the given {@linkcode filePath} cannot be parsed as an {@linkcode Image}.
   */
  static loadFromFileAsync(filePath: string): Promise<Image>

  /**
   * Synchronously loads an {@linkcode Image} from the given resource-/system-name.
   * @param name The resource-/system-name of the image to load.
   * @throws If no {@linkcode Image} exists under the given {@linkcode name}.
   * @throws If the file under the given {@linkcode name} cannot be parsed as an {@linkcode Image}.
   */
  static loadFromResources(name: string): Image
  /**
   * Asynchronously loads an {@linkcode Image} from the given resource-/system-name.
   * @param name The resource-/system-name of the image to load.
   * @throws If no {@linkcode Image} exists under the given {@linkcode name}.
   * @throws If the file under the given {@linkcode name} cannot be parsed as an {@linkcode Image}.
   */
  static loadFromResourcesAsync(name: string): Promise<Image>
  /**
   * Returns whether an {@linkcode Image} exists under the given resource-/system-name.
   * @param name The resource-/system-name of the image to look up.
   */
  static hasResource(name: string): boolean

  /**
   * Synchronously loads an {@linkcode Image} from the given symbol name.
   * This is iOS only!
   * @param symbolName The symbol name of the image to load. On iOS, this is the SF Symbols Name.
   * @param options The weight and scale to draw the symbol with.
   * @throws If no {@linkcode Image} symbol exists under the given {@linkcode symbolName}.
   * @throws On Android, which has no SF Symbols.
   * @platform iOS 13
   */
  static loadFromSymbol(symbolName: string, options?: SymbolOptions): Image

  /**
   * Synchronously loads an {@linkcode Image} from the given {@linkcode RawPixelData}'s {@linkcode ArrayBuffer}.
   * @param data The {@linkcode RawPixelData} object carrying the **raw** RGB image data and describing its format.
   * @param allowGpu If `allowGpu` is set to `true` and the given {@linkcode data} is a GPU-buffer, the {@linkcode Image}
   * might be wrapping the given GPU-buffer without performing a copy. By default, `allowGpu` is `false`
   * @throws If the given {@linkcode RawPixelData} is not a valid RGB buffer representing an {@linkcode Image}.
   * @note The given pixel data has to have pre-multiplied alpha, and be some kind of RGB format with 3- or 4-bytes-per-pixel.
   */
  static loadFromRawPixelData(data: RawPixelData, allowGpu?: boolean): Image
  /**
   * Asynchronously loads an {@linkcode Image} from the given {@linkcode RawPixelData}'s {@linkcode ArrayBuffer}.
   * @param data The {@linkcode RawPixelData} object carrying the **raw** RGB image data and describing its format.
   * @param allowGpu If `allowGpu` is set to `true` and the given {@linkcode data} is a GPU-buffer, the {@linkcode Image}
   * might be wrapping the given GPU-buffer without performing a copy. By default, `allowGpu` is `false`
   * @throws If the given {@linkcode RawPixelData} is not a valid RGB buffer representing an {@linkcode Image}.
   * @note The given pixel data has to have pre-multiplied alpha, and be some kind of RGB format with 3- or 4-bytes-per-pixel.
   */
  static loadFromRawPixelDataAsync(
    data: RawPixelData,
    allowGpu?: boolean,
  ): Promise<Image>

  /**
   * Synchronously loads an {@linkcode Image} from encoded bytes in an {@linkcode ArrayBuffer}.
   * @param data The ArrayBuffer carrying the encoded Image data in any supported image format (JPG, PNG, ...)
   * @throws If the given data is not a valid representation of an {@linkcode Image}.
   */
  static loadFromEncodedImageData(data: ArrayBuffer): Image
  /**
   * Asynchronously loads an {@linkcode Image} from encoded bytes in an {@linkcode ArrayBuffer}.
   * @param data The ArrayBuffer carrying the encoded Image data in any supported image format (JPG, PNG, ...)
   * @throws If the given data is not a valid representation of an {@linkcode Image}.
   */
  static loadFromEncodedImageDataAsync(data: ArrayBuffer): Promise<Image>

}
