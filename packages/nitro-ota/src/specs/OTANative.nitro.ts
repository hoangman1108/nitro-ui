import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/OTANative'

/** Snapshot of the native OTA store and active binary metadata. */
export interface NativeOTAState {
  embeddedBuildId: string
  embeddedBaseSha256: string
  embeddedBuiltAt: string
  embeddedChannel: string
  /** Content-derived image and font names packaged in the installed binary. */
  embeddedAssetNames: string[]
  fingerprint: string
  frameworkId: string
  hbcVersion: number
  installId: string
  lastSeenCatalogVersion: number
  runningReleaseId: string
  activeReleaseId: string
  stagedReleaseId: string
  previousHealthyReleaseId: string
  launchState: string
  launchAttempts: number
  failedReleaseIds: string[]
}

/** One content-addressed asset belonging to an OTA release. */
export interface NativeOTAReleaseAssetInput {
  name: string
  kind: string
  scale: number
  sha256: string
}

/** Release record committed atomically into the native OTA store. */
export interface NativeOTAReleaseInput {
  releaseId: string
  fingerprint: string
  frameworkId: string
  launchAssetSha256: string
  assets: NativeOTAReleaseAssetInput[]
}

/** Low-level native OTA engine shared across iOS and Android in C++. */
@Android({
  language: 'c++',
  implementation: {
    className: 'HybridOTA',
    include: '<NitroOTA/HybridOTA.hpp>',
  },
})
@iOS({
  language: 'c++',
  implementation: {
    className: 'HybridOTA',
    include: '<NitroOTA/HybridOTA.hpp>',
  },
})
export declare class OTANative extends HybridObject {
  /** Returns undefined when the build has no OTA identity. */
  static getState(): NativeOTAState | undefined

  /** Returns whether a content-addressed object exists in local CAS storage. */
  static hasObject(sha256: string): boolean

  /** Verifies SHA-256 and stores raw asset bytes write-once in CAS on a background thread. */
  static stageRawBytes(data: ArrayBuffer, expectedSha256: string): Promise<void>

  /** Decompresses a gzip launch asset, validates HBC magic/version + SHA-256, and stores write-once in CAS. */
  static stageCompressedLaunchAsset(gzipData: ArrayBuffer, expectedSha256: string): Promise<void>

  /**
   * Applies a `NOTAPAT1` (`bsdiff-zlib`) patch against either a CAS object or the embedded binary's
   * bytecode, validates HBC magic/version + SHA-256, and stores write-once in CAS.
   */
  static applyPatchAndStageLaunchAsset(
    baseSha256: string,
    patchData: ArrayBuffer,
    expectedTargetSha256: string,
  ): Promise<void>

  /** Persists a release manifest and stages it for the next boot or reload. */
  static commitStagedRelease(release: NativeOTAReleaseInput): void

  /** Marks the currently running OTA release healthy so it will not roll back on the next boot. */
  static confirmLaunchReady(): boolean

  /** Reports an uncaught error during launch so unconfirmed OTA releases can roll back. */
  static reportLaunchError(source: string, message: string): void

  /** Reverts active, staged, and previous-healthy pointers to the embedded binary. */
  static rollbackToEmbedded(): void

  /** Stages a specific previously-cached healthy release for rollback, returning false if unavailable. */
  static rollbackToRelease(releaseId: string): boolean

  /**
   * Clears staged, active, and previous-healthy pointers matching any revoked release ID and marks
   * them failed. Returns true when the currently running release was revoked so the caller can reload.
   */
  static applyRevocations(revokedReleaseIds: string[]): boolean

  /** Returns the highest verified catalog version for the given scope (e.g. `projectId/platform/channel/fingerprint`). */
  static getLastSeenCatalogVersion(scopeKey: string): number

  /** Persists the highest verified catalog version for the given scope to prevent replay attacks. */
  static updateLastSeenCatalogVersion(scopeKey: string, version: number): void

  /** Sweeps unreferenced CAS objects and manifests, returning the number of deleted files. */
  static collectGarbage(): number
}
