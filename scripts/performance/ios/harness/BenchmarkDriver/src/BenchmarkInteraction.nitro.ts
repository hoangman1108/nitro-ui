import { iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/BenchmarkInteraction'

/** The main thread's `ThreadBenchmark` window around one interaction. */
export interface InteractionWindow {
  name: string
  threadId: number
  elapsedMs: number
  threadCpuMs: number
  countersAvailable: boolean
  counterErrno: number
}

export interface InteractionReading {
  window: InteractionWindow
  /** Frames that drew text the frame before did not show. */
  editFrames: number
  /** Those of them that drew the text while the input still had the size of its previous text. */
  lateFrames: number
}

/** Drives a mounted native view from the iOS main thread, like `BenchmarkInteraction.kt` does on Android. */
@iOS({ language: 'swift', implementation: { className: 'HybridBenchmarkInteraction' } })
export declare class BenchmarkInteraction extends HybridObject {
  /** Runs the named interaction and resolves with its measurements once the native result is verified. */
  static drive(action: string): Promise<InteractionReading>
}
