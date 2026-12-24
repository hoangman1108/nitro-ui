/// <reference path="./url.d.ts" />

import type { Performance } from 'nitro-ui-core'

declare global {
  /** Set by the bundler for development and release builds. */
  const __DEV__: boolean

  /** Reports an uncaught error to the native host. */
  function reportError(error: unknown): void

  /** Monotonic timing installed by `nitro-ui-runtime`. */
  var performance: Pick<Performance, 'now' | 'timeOrigin'>

  /** Schedules a callback after the given delay in milliseconds, or 0 when omitted. Returns a numeric timer ID. */
  var setTimeout: (callback: () => void, ms?: number) => number
  /** Cancels a timeout or interval by its numeric ID. `undefined` is ignored. */
  var clearTimeout: (timeoutId: number | undefined) => void
  /** Schedules a repeating callback with the given delay in milliseconds, or 0 when omitted. */
  var setInterval: (callback: () => void, ms?: number) => number
  /** Cancels an interval or timeout by its numeric ID. `undefined` is ignored. */
  var clearInterval: (intervalId: number | undefined) => void

  /** Writes formatted values to the native system log. */
  var console: {
    /** Writes an assertion error when the condition is falsy. */
    assert(condition?: unknown, ...data: unknown[]): void
    /** Writes an informational message. */
    log(...data: unknown[]): void
    /** Writes a debug message. */
    debug(...data: unknown[]): void
    /** Writes an informational message. */
    info(...data: unknown[]): void
    /** Writes a warning message. */
    warn(...data: unknown[]): void
    /** Writes an error message. */
    error(...data: unknown[]): void
  }

  /** Native UTF-8 and UTF-16 decoder provided by Hermes. Pass `{ stream: true }` while decoding chunks. */
  class TextDecoder {
    constructor(label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean })
    readonly encoding: 'utf-8' | 'utf-16le' | 'utf-16be'
    readonly fatal: boolean
    readonly ignoreBOM: boolean
    decode(input?: ArrayBuffer | ArrayBufferView, options?: { stream?: boolean }): string
  }

  /** Native UTF-8 encoder provided by Hermes. */
  class TextEncoder {
    readonly encoding: 'utf-8'
    encode(input?: string): Uint8Array<ArrayBuffer>
    encodeInto(source: string, destination: Uint8Array): { read: number; written: number }
  }

  /** Schedules a callback on the Hermes job queue. */
  var queueMicrotask: (callback: () => void) => void

  /**
   * `process.env` in app code. The bundler inlines `NODE_ENV` and the app's `NITRO_PUBLIC_*` values from its `.env`
   * files at build time, so only `process.env.KEY` reads work. The CLI generates `nitro-env.d.ts` in the app root, which
   * adds the keys the `.env` files define.
   */
  interface NitroProcessEnv {
    readonly NODE_ENV: 'development' | 'production'
    readonly [key: string]: string | undefined
  }

  /** Minimal process shim installed by `nitro-ui-runtime`. */
  var process: {
    env: NitroProcessEnv
  }

  /** Hermes job queue support used by {@link queueMicrotask}. */
  var HermesInternal: {
    /** Enqueues a callback on the Hermes job queue. */
    enqueueJob(callback: () => void): void
  }
}
