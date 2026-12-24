import type { NativeOTAReleaseInput, NativeOTAState } from './specs/OTANative.nitro'

export type OTAPlatform = 'ios' | 'android'

export type OTAPatchAlgorithm = 'bsdiff-zlib'

export interface OTAPatchCandidate {
  algorithm: OTAPatchAlgorithm
  fromSha256: string
  toSha256: string
  url: string
  size: number
}

export interface OTALaunchAssetPlan {
  sha256: string
  rawSize: number
  compressedSize: number
  encoding: 'gzip' | 'raw'
  url: string
  patches: OTAPatchCandidate[]
}

export interface OTAAssetPlan {
  name: string
  kind: 'bitmap' | 'font'
  scale: number
  sha256: string
  size: number
  url: string
}

export interface UpdatePlanVerificationMeta {
  catalogVersion?: number
  catalogScopeKey?: string
  catalogOrigin?: string
  revokedReleaseIds?: string[]
}

export type UpdatePlan =
  | ({ kind: 'noop' } & UpdatePlanVerificationMeta)
  | ({
      kind: 'rollback'
      target: 'embedded' | string
      reason?: string
    } & UpdatePlanVerificationMeta)
  | ({
      kind: 'update'
      releaseId: string
      fingerprint: string
      frameworkId: string
      forceUpdate: boolean
      launchAsset: OTALaunchAssetPlan
      assets: OTAAssetPlan[]
      metadata: Record<string, unknown>
    } & UpdatePlanVerificationMeta)

export interface OTACheckContext {
  state: NativeOTAState
  platform: OTAPlatform
  channel: string
  headers?: Record<string, string>
}

/**
 * Pluggable transport/protocol adapter seam. Callstack OTA implements this today;
 * Expo Updates v1 and Hot Updater can be added later as additional drivers.
 */
export interface UpdateDriver {
  readonly name: string
  checkForUpdate(context: OTACheckContext): Promise<UpdatePlan>
}

export interface OTAInstallResult {
  applied: boolean
  kind: UpdatePlan['kind']
  releaseId?: string
  usedPatch: boolean
  downloadedBytes: number
  reusedAssets: number
}

export type OTATelemetryEvent =
  | { type: 'check_start'; driver: string; channel: string }
  | { type: 'check_result'; kind: UpdatePlan['kind']; releaseId?: string }
  | { type: 'download_start'; releaseId: string; mode: 'patch' | 'full'; bytes: number }
  | { type: 'patch_applied'; releaseId: string; fromSha256: string; patchBytes: number }
  | { type: 'patch_fallback'; releaseId: string; reason: string }
  | { type: 'asset_reused'; name: string; sha256: string }
  | { type: 'staged'; releaseId: string; usedPatch: boolean; downloadedBytes: number; reusedAssets: number }
  | { type: 'confirmed'; releaseId: string }
  | { type: 'rollback'; target: string; reason?: string }
  | { type: 'error'; phase: 'check' | 'download' | 'stage'; message: string }

/** Minimal bridge interface matching `OTANative` static methods (injectable for tests). */
export interface OTANativeBridge {
  getState(): NativeOTAState | undefined
  hasObject(sha256: string): boolean
  stageRawBytes(data: ArrayBuffer, expectedSha256: string): Promise<void>
  stageCompressedLaunchAsset(gzipData: ArrayBuffer, expectedSha256: string): Promise<void>
  applyPatchAndStageLaunchAsset(
    baseSha256: string,
    patchData: ArrayBuffer,
    expectedTargetSha256: string,
  ): Promise<void>
  commitStagedRelease(release: NativeOTAReleaseInput): void
  confirmLaunchReady(): boolean
  reportLaunchError(source: string, message: string): void
  rollbackToEmbedded(): void
  rollbackToRelease(releaseId: string): boolean
  applyRevocations(revokedReleaseIds: string[]): boolean
  getLastSeenCatalogVersion(scopeKey: string): number
  updateLastSeenCatalogVersion(scopeKey: string, version: number): void
  collectGarbage(): number
}
