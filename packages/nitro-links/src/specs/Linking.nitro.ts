import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/Linking'

/** Opens URLs in other apps, such as the browser. */
@Android({
  language: 'kotlin',
  implementation: { className: 'HybridLinking' },
})
@iOS({
  language: 'swift',
  implementation: {
    className: 'HybridLinking',
  },
})
export declare class Linking extends HybridObject {
  /** Checks whether an installed app can handle a URL, subject to platform query restrictions. */
  static canOpenURL(url: string): Promise<boolean>

  /** Opens this app's page in the system settings. */
  static openSettings(): Promise<void>

  /**
   * Opens a URL in the app that handles it, such as the browser for `https` URLs.
   * Rejects when no app can open the URL.
   */
  static openURL(url: string): Promise<void>
}
