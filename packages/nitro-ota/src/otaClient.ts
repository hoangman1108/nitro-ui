import { OTANative, type NativeOTAReleaseAssetInput, type NativeOTAState } from './specs/OTANative.nitro'
import type {
  OTAInstallResult,
  OTANativeBridge,
  OTAPatchCandidate,
  OTAPlatform,
  OTATelemetryEvent,
  UpdateDriver,
  UpdatePlan,
} from './types'

export interface OTAClientConfig {
  driver: UpdateDriver
  platform: OTAPlatform
  /**
   * The channel to read updates from. Defaults to the one the build embedded (`ota.channels` in
   * app.json, or `NITRO_OTA_CHANNEL`), then `production`. Set it only to switch channels at runtime.
   */
  channel?: string
  headers?: Record<string, string>
  allowInsecureHttp?: boolean
  onEvent?: (event: OTATelemetryEvent) => void
  fetchImpl?: typeof fetch
  reloadRuntime?: () => void
  nativeBridge?: OTANativeBridge
}

/** The configured channel, else the one the build embedded, else `production`. */
function resolveChannel(cfg: OTAClientConfig, state: NativeOTAState): string {
  if (cfg.channel !== undefined) return cfg.channel
  const embedded = state.embeddedChannel
  return embedded === '' ? 'production' : embedded
}

function assertUrlAllowed(url: string, allowInsecureHttp: boolean): void {
  if (url.startsWith('https://')) return
  if (allowInsecureHttp && url.startsWith('http://')) return
  throw new Error(`Rejected non-HTTPS OTA asset URL: ${url}`)
}

function headersForAssetUrl(
  url: string,
  catalogOrigin: string | undefined,
  headers: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (headers === undefined || catalogOrigin === undefined) return undefined
  try {
    if (new URL(url).origin === catalogOrigin) {
      return headers
    }
  } catch {
    return undefined
  }
  return undefined
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

async function fetchArrayBuffer(
  fetchFn: typeof fetch,
  url: string,
  allowInsecureHttp: boolean,
  expectedSize: number | undefined,
  headers?: Record<string, string>,
): Promise<ArrayBuffer> {
  assertUrlAllowed(url, allowInsecureHttp)
  const response = await fetchFn(url, { method: 'GET', headers: headers })
  if (!response.ok) {
    throw new Error(`Failed downloading ${url} (HTTP ${response.status}).`)
  }
  if (response.url.length > 0) {
    assertUrlAllowed(response.url, allowInsecureHttp)
  }
  const buffer = await response.arrayBuffer()
  if (expectedSize !== undefined && expectedSize > 0 && buffer.byteLength !== expectedSize) {
    throw new Error(`Downloaded ${url} size mismatch: expected ${expectedSize} bytes, got ${buffer.byteLength}.`)
  }
  return buffer
}

export class OTAClient {
  private config: OTAClientConfig | undefined
  private pending: { plan: UpdatePlan; result: Promise<OTAInstallResult> } | undefined

  configure(config: OTAClientConfig): void {
    this.config = config
  }

  getState(): NativeOTAState | undefined {
    const native = this.native()
    return native.getState()
  }

  confirmReady(): boolean {
    const native = this.native()
    const state = native.getState()
    if (state === undefined) return false
    const confirmed = native.confirmLaunchReady()
    if (confirmed && state.runningReleaseId.length > 0) {
      this.emit({ type: 'confirmed', releaseId: state.runningReleaseId })
    }
    return confirmed
  }

  reportError(source: string, message: string): void {
    this.native().reportLaunchError(source, message)
  }

  reload(): void {
    const customReload = this.config?.reloadRuntime
    if (customReload !== undefined) {
      customReload()
      return
    }
    // Lazy import keeps pure unit tests independent of native renderer hybrids.
    void import('nitro-ui-renderer')
      .then(({ Application }) => {
        Application.reloadRuntime()
      })
      .catch(() => {
        // Ignore when renderer native hybrids are unavailable outside a device host.
      })
  }

  async checkForUpdate(): Promise<UpdatePlan> {
    const cfg = this.requireConfig()
    const native = this.native()
    try {
      const state = native.getState()
      if (state === undefined) return { kind: 'noop' }
      const channel = resolveChannel(cfg, state)
      this.emit({ type: 'check_start', driver: cfg.driver.name, channel: channel })
      const plan = await cfg.driver.checkForUpdate({
        state: state,
        platform: cfg.platform,
        channel: channel,
        headers: cfg.headers,
      })

      // Persist replay-protection catalog version on EVERY verified catalog (including noop).
      if (plan.catalogVersion !== undefined) {
        const scopeKey = plan.catalogScopeKey ?? `${channel}:${state.fingerprint}`
        native.updateLastSeenCatalogVersion(scopeKey, plan.catalogVersion)
      }

      // Immediately clear any revoked staged or previous-healthy releases even if the plan is noop.
      if (plan.revokedReleaseIds !== undefined && plan.revokedReleaseIds.length > 0) {
        native.applyRevocations(plan.revokedReleaseIds)
      }

      let checkReleaseId: string | undefined
      if (plan.kind === 'update') {
        checkReleaseId = plan.releaseId
      }
      this.emit({
        type: 'check_result',
        kind: plan.kind,
        releaseId: checkReleaseId,
      })
      return plan
    } catch (error) {
      this.emit({ type: 'error', phase: 'check', message: errorMessage(error) })
      throw error
    }
  }

  downloadAndStage(plan: UpdatePlan): Promise<OTAInstallResult> {
    const previous = this.pending
    if (previous?.plan === plan) return previous.result

    // Serialize writes to the native store. A rollback must run even if the previous download failed.
    const stage = () => this.downloadAndStageExclusive(plan)
    const result = previous === undefined ? stage() : previous.result.then(stage, stage)
    this.pending = { plan: plan, result: result }
    const clear = () => {
      if (this.pending?.result === result) this.pending = undefined
    }
    void result.then(clear, clear)
    return result
  }

  private async downloadAndStageExclusive(plan: UpdatePlan): Promise<OTAInstallResult> {
    const cfg = this.requireConfig()
    if (plan.kind === 'noop') {
      return { applied: false, kind: 'noop', usedPatch: false, downloadedBytes: 0, reusedAssets: 0 }
    }

    const native = this.native()
    const fetchFn = cfg.fetchImpl ?? fetch
    const allowInsecureHttp = cfg.allowInsecureHttp === true
    const state = native.getState()
    if (state === undefined) throw new Error('Cannot stage an update without an OTA binary identity.')
    const channel = resolveChannel(cfg, state)

    if (plan.kind === 'rollback') {
      if (plan.target === 'embedded') {
        native.rollbackToEmbedded()
      } else {
        const rolledBack = native.rollbackToRelease(plan.target)
        if (!rolledBack) {
          native.rollbackToEmbedded()
        }
      }
      if (plan.catalogVersion !== undefined) {
        const scopeKey = plan.catalogScopeKey ?? `${channel}:${state.fingerprint}`
        native.updateLastSeenCatalogVersion(scopeKey, plan.catalogVersion)
      }
      this.emit({ type: 'rollback', target: plan.target, reason: plan.reason })
      return { applied: true, kind: 'rollback', usedPatch: false, downloadedBytes: 0, reusedAssets: 0 }
    }

    let downloadedBytes = 0
    let usedPatch = false
    let reusedAssets = 0

    try {
      // 1. Stage the launch asset: reuse CAS if present, else try smallest eligible bsdiff-zlib patch, else full gzip.
      const { launchAsset } = plan
      if (native.hasObject(launchAsset.sha256)) {
        this.emit({ type: 'asset_reused', name: 'main.hbc', sha256: launchAsset.sha256 })
        reusedAssets += 1
      } else {
        const patchCandidates = this.selectEligiblePatches(launchAsset.patches, native, state.embeddedBaseSha256)
        let stagedLaunch = false
        for (const candidate of patchCandidates) {
          try {
            this.emit({
              type: 'download_start',
              releaseId: plan.releaseId,
              mode: 'patch',
              bytes: candidate.size,
            })
            const patchHeaders = headersForAssetUrl(candidate.url, plan.catalogOrigin, cfg.headers)
            const patchBuffer = await fetchArrayBuffer(fetchFn, candidate.url, allowInsecureHttp, candidate.size, patchHeaders)
            downloadedBytes += patchBuffer.byteLength
            await native.applyPatchAndStageLaunchAsset(candidate.fromSha256, patchBuffer, launchAsset.sha256)
            usedPatch = true
            stagedLaunch = true
            this.emit({
              type: 'patch_applied',
              releaseId: plan.releaseId,
              fromSha256: candidate.fromSha256,
              patchBytes: patchBuffer.byteLength,
            })
            break
          } catch (patchError) {
            this.emit({ type: 'patch_fallback', releaseId: plan.releaseId, reason: errorMessage(patchError) })
          }
        }

        if (!stagedLaunch) {
          this.emit({
            type: 'download_start',
            releaseId: plan.releaseId,
            mode: 'full',
            bytes: launchAsset.compressedSize,
          })
          const launchHeaders = headersForAssetUrl(launchAsset.url, plan.catalogOrigin, cfg.headers)
          const fullBuffer = await fetchArrayBuffer(
            fetchFn,
            launchAsset.url,
            allowInsecureHttp,
            launchAsset.compressedSize,
            launchHeaders,
          )
          downloadedBytes += fullBuffer.byteLength
          if (launchAsset.encoding === 'gzip') {
            await native.stageCompressedLaunchAsset(fullBuffer, launchAsset.sha256)
          } else {
            await native.stageRawBytes(fullBuffer, launchAsset.sha256)
          }
        }
      }

      // Builds with the same fingerprint can ship different images and fonts.
      const embeddedNames = new Set(state.embeddedAssetNames)
      const nativeAssets: NativeOTAReleaseAssetInput[] = []
      for (const asset of plan.assets) {
        if (embeddedNames.has(asset.name)) {
          this.emit({ type: 'asset_reused', name: asset.name, sha256: asset.sha256 })
          reusedAssets += 1
          continue
        }
        if (native.hasObject(asset.sha256)) {
          this.emit({ type: 'asset_reused', name: asset.name, sha256: asset.sha256 })
          reusedAssets += 1
        } else {
          const assetHeaders = headersForAssetUrl(asset.url, plan.catalogOrigin, cfg.headers)
          const assetBuffer = await fetchArrayBuffer(fetchFn, asset.url, allowInsecureHttp, asset.size, assetHeaders)
          downloadedBytes += assetBuffer.byteLength
          await native.stageRawBytes(assetBuffer, asset.sha256)
        }
        nativeAssets.push({
          name: asset.name,
          kind: asset.kind,
          scale: asset.scale,
          sha256: asset.sha256,
        })
      }

      // 3. Commit release atomically, persist catalog version, and sweep unpinned CAS objects.
      native.commitStagedRelease({
        releaseId: plan.releaseId,
        fingerprint: plan.fingerprint,
        frameworkId: plan.frameworkId,
        launchAssetSha256: launchAsset.sha256,
        assets: nativeAssets,
      })
      if (plan.catalogVersion !== undefined) {
        const scopeKey = plan.catalogScopeKey ?? `${channel}:${state.fingerprint}`
        native.updateLastSeenCatalogVersion(scopeKey, plan.catalogVersion)
      }
      native.collectGarbage()

      this.emit({
        type: 'staged',
        releaseId: plan.releaseId,
        usedPatch: usedPatch,
        downloadedBytes: downloadedBytes,
        reusedAssets: reusedAssets,
      })
      return {
        applied: true,
        kind: 'update',
        releaseId: plan.releaseId,
        usedPatch: usedPatch,
        downloadedBytes: downloadedBytes,
        reusedAssets: reusedAssets,
      }
    } catch (error) {
      this.emit({ type: 'error', phase: 'stage', message: errorMessage(error) })
      throw error
    }
  }

  private selectEligiblePatches(
    patches: ReadonlyArray<OTAPatchCandidate>,
    native: OTANativeBridge,
    embeddedBaseSha256: string,
  ): OTAPatchCandidate[] {
    // Only request patches whose base bundle is guaranteed available locally (in CAS or embedded binary).
    const eligible = patches.filter((patch) => {
      if (patch.algorithm !== 'bsdiff-zlib') return false
      if (native.hasObject(patch.fromSha256)) return true
      if (embeddedBaseSha256.length > 0 && patch.fromSha256 === embeddedBaseSha256) return true
      return false
    })
    return [...eligible].sort((left, right) => left.size - right.size)
  }

  private native(): OTANativeBridge {
    return this.config?.nativeBridge ?? OTANative
  }

  private requireConfig(): OTAClientConfig {
    if (this.config === undefined) {
      throw new Error('OTA.configure(...) must be called before checking for or downloading updates.')
    }
    return this.config
  }

  private emit(event: OTATelemetryEvent): void {
    this.config?.onEvent?.(event)
  }
}

export const OTA = new OTAClient()
