import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/Fonts'

/** Adds fonts that are not packaged in the app, such as fonts sent by the dev server. */
@Android({ language: 'kotlin', implementation: { className: 'HybridFonts' } })
@iOS({
  language: 'swift',
  implementation: {
    className: 'HybridFonts',
  },
})
export declare class Fonts extends HybridObject {
  /** Returns whether `Text` can show the font {@linkcode name} now: the app packages it, or {@linkcode registerFont} added it. */
  static hasFont(name: string): boolean
  /**
   * Makes `Text` that uses the font {@linkcode name} show the system font until {@linkcode registerFont} adds it,
   * or until {@linkcode rejectFont} reports why it can't.
   */
  static expectFont(name: string): void
  /** Makes `Text` that waits for or later uses the font {@linkcode name} report {@linkcode reason} as an error. */
  static rejectFont(name: string, reason: string): void
  /**
   * Makes a TrueType or OpenType font available to `Text` as {@linkcode name}.
   * @throws If {@linkcode data} is not a valid font file.
   */
  static registerFont(name: string, data: ArrayBuffer): void
}
