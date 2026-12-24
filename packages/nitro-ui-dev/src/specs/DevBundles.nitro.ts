import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/DevBundles'

/** Controls the native Debug launcher and reports the bundle it opened. */
@Android({ language: 'kotlin', implementation: { className: 'HybridDevBundles' } })
@iOS({
  language: 'swift',
  implementation: {
    className: 'HybridDevBundles',
  },
})
export declare class DevBundles extends HybridObject {
  /** Returns the server selected by the native launcher. */
  static getServerURL(): string
  /** The ID of the app bundle native startup loaded, or `undefined` when the server sent none. */
  static getBundleID(): string | undefined
  /** Whether native startup opened this server's stored bundle because the server didn't answer. */
  static isOfflineBundle(): boolean
  /** Whether native startup has run the app bundle. */
  static hasAppBundle(): boolean
  /**
   * Lists available servers and saved bundles, then calls {@linkcode onOpen} with the chosen server's URL.
   * Shows a close button when {@linkcode onClose} is set.
   */
  static showLauncher(onOpen: (serverURL: string) => void, onClose?: () => void): void
  /** Makes the next {@linkcode showLauncher} call select this server, even in a new runtime. */
  static openAfterRestart(serverURL: string): void
  /** Closes the saved bundle list. */
  static hideLauncher(): void
}
