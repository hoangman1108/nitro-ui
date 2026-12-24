import { computeRolloutBucket, verifyCatalogSignature } from './catalogCrypto'
import { z } from 'zod'
import { OTANative } from './specs/OTANative.nitro'
import type {
  OTAAssetPlan,
  OTACheckContext,
  OTALaunchAssetPlan,
  OTANativeBridge,
  OTAPatchCandidate,
  UpdateDriver,
  UpdatePlan,
} from './types'

export interface CallstackOTADriverConfig {
  /** The project the app belongs to on the update server. */
  projectId: string
  /** Base URL hosting `/{projectId}/{platform}/{channel}/{fingerprint}/catalog.json`. */
  catalogBaseUrl: string
  /** Map of `keyId -> base64(32-byte Ed25519 public key)` for signature verification and key rotation. */
  publicKeys: Record<string, string>
  /** Allows `http://` URLs for local development and tests. Defaults to false (HTTPS required). */
  allowInsecureHttp?: boolean
  /** Optional clock override for deterministic expiry tests. */
  now?: () => number
  /** Optional fetch implementation override. */
  fetchImpl?: typeof fetch
  /** Optional native bridge override for tests. */
  nativeBridge?: OTANativeBridge
}

const signedCatalogEnvelopeSchema = z.object({
  schemaVersion: z.literal(1),
  keyId: z.string().min(1),
  signature: z.string().min(1),
  payload: z.string().min(1),
})

const patchCandidateSchema = z.object({
  algorithm: z.literal('bsdiff-zlib'),
  fromSha256: z.string().min(1),
  toSha256: z.string().min(1),
  url: z.string().min(1),
  size: z.number().int().nonnegative(),
})

const launchAssetSchema = z.object({
  sha256: z.string().min(1),
  rawSize: z.number().int().nonnegative(),
  compressedSize: z.number().int().nonnegative(),
  encoding: z.enum(['gzip', 'raw']),
  url: z.string().min(1),
  patches: z.array(patchCandidateSchema).default([]),
})

const assetPlanSchema = z.object({
  name: z.string().min(1),
  kind: z.enum(['bitmap', 'font']),
  scale: z.number().int().min(0).max(3).default(0),
  sha256: z.string().min(1),
  size: z.number().int().nonnegative(),
  url: z.string().min(1),
})

const catalogReleaseSchema = z.object({
  releaseId: z.string().min(1),
  createdAt: z.string().min(1),
  rolloutPercent: z.number().finite().min(0).max(100),
  forceUpdate: z.boolean().default(false),
  launchAsset: launchAssetSchema,
  assets: z.array(assetPlanSchema).default([]),
  metadata: z.record(z.string(), z.unknown()).default({}),
})

const catalogPayloadSchema = z.object({
  projectId: z.string().min(1),
  platform: z.enum(['ios', 'android']),
  channel: z.string().min(1),
  fingerprint: z.string().min(1),
  frameworkId: z.string().min(1),
  hbcVersion: z.number().int().positive(),
  catalogVersion: z.number().int().nonnegative(),
  expiresAt: z.string().min(1),
  revokedReleaseIds: z.array(z.string().min(1)).default([]),
  releases: z.array(catalogReleaseSchema),
})

type CatalogRelease = z.infer<typeof catalogReleaseSchema>

function assertAllowedUrl(url: string, allowInsecureHttp: boolean): void {
  if (url.startsWith('https://')) return
  if (allowInsecureHttp && url.startsWith('http://')) return
  throw new Error(`Rejected non-HTTPS OTA URL: ${url}`)
}

function validateReleaseUrls(release: CatalogRelease, allowInsecureHttp: boolean): void {
  assertAllowedUrl(release.launchAsset.url, allowInsecureHttp)
  for (const patch of release.launchAsset.patches) {
    assertAllowedUrl(patch.url, allowInsecureHttp)
  }
  for (const asset of release.assets) {
    assertAllowedUrl(asset.url, allowInsecureHttp)
  }
}

function toLaunchAssetPlan(raw: CatalogRelease['launchAsset']): OTALaunchAssetPlan {
  const patches: OTAPatchCandidate[] = raw.patches.map((patch) => ({
    algorithm: patch.algorithm,
    fromSha256: patch.fromSha256,
    toSha256: patch.toSha256,
    url: patch.url,
    size: patch.size,
  }))
  return {
    sha256: raw.sha256,
    rawSize: raw.rawSize,
    compressedSize: raw.compressedSize,
    encoding: raw.encoding,
    url: raw.url,
    patches: patches,
  }
}

function toAssetPlans(raw: CatalogRelease['assets']): OTAAssetPlan[] {
  return raw.map((asset) => ({
    name: asset.name,
    kind: asset.kind,
    scale: asset.scale,
    sha256: asset.sha256,
    size: asset.size,
    url: asset.url,
  }))
}

function parseTimestampMs(iso: string): number | undefined {
  if (iso.length === 0) return undefined
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return undefined
  return ms
}

function extractOrigin(url: string): string | undefined {
  try {
    return new URL(url).origin
  } catch {
    return undefined
  }
}

/**
 * CDN-first Callstack OTA protocol driver:
 * - Fetches a signed edge-cacheable `catalog.json` keyed by `(projectId, platform, channel, fingerprint)`
 * - Supports conditional requests (`If-None-Match` / `304 Not Modified`)
 * - Verifies mandatory Ed25519 signature, multi-key rotation, per-scope monotonic `catalogVersion`, and `expiresAt`
 * - Prevents downgrading newer embedded builds or devices already on a paused/reduced rollout
 * - Evaluates `revokedReleaseIds`, failed release blocklist, and per-release rollout percentage locally
 */
export class CallstackOTADriver implements UpdateDriver {
  readonly name = 'callstack-ota'
  private readonly config: CallstackOTADriverConfig
  private readonly catalogs = new Map<string, { etag: string; envelope: z.infer<typeof signedCatalogEnvelopeSchema> }>()

  constructor(config: CallstackOTADriverConfig) {
    this.config = config
  }

  async checkForUpdate(context: OTACheckContext): Promise<UpdatePlan> {
    const allowInsecureHttp = this.config.allowInsecureHttp === true
    const native = this.config.nativeBridge ?? OTANative
    const fetchFn = this.config.fetchImpl ?? fetch
    const now = this.config.now ?? (() => Date.now())

    const { state, platform, channel } = context
    if (state.fingerprint.length === 0) {
      throw new Error('Native binary fingerprint is empty. Ensure fingerprint.json is embedded in the build.')
    }
    if (state.frameworkId.length === 0) {
      throw new Error('Native binary frameworkId is empty. Ensure fingerprint.json is embedded in the build.')
    }
    if (state.hbcVersion <= 0) {
      throw new Error('Native binary hbcVersion is missing or invalid.')
    }

    const base = this.config.catalogBaseUrl.replace(/\/+$/, '')
    const project = encodeURIComponent(this.config.projectId)
    const channelName = encodeURIComponent(channel)
    const fingerprint = encodeURIComponent(state.fingerprint)
    const scopeKey = `${project}/${platform}/${channelName}/${fingerprint}`
    const url = `${base}/${scopeKey}/catalog.json`
    assertAllowedUrl(url, allowInsecureHttp)
    const catalogOrigin = extractOrigin(url)

    const requestHeaders: Record<string, string> = {
      Accept: 'application/json',
      ...(context.headers ?? {}),
    }
    const cached = this.catalogs.get(url)
    if (cached !== undefined) {
      requestHeaders['If-None-Match'] = cached.etag
    }

    const response = await fetchFn(url, {
      method: 'GET',
      headers: requestHeaders,
    })
    if (response.status === 404 || response.status === 204) {
      this.catalogs.delete(url)
      return { kind: 'noop' }
    }
    if (response.url.length > 0) {
      assertAllowedUrl(response.url, allowInsecureHttp)
    }

    // A 304 validates the catalog bytes. Expiry, eligibility and device state can still change.
    let envelope: z.infer<typeof signedCatalogEnvelopeSchema>
    if (response.status === 304) {
      if (cached === undefined) throw new Error('Received HTTP 304 without a cached OTA catalog.')
      envelope = cached.envelope
    } else {
      if (!response.ok) throw new Error(`OTA catalog request failed with HTTP ${response.status}.`)
      const body = await response.json()
      envelope = signedCatalogEnvelopeSchema.parse(body)
    }
    if (!Object.hasOwn(this.config.publicKeys, envelope.keyId)) {
      throw new Error(`Unknown OTA signing keyId ${JSON.stringify(envelope.keyId)}.`)
    }
    const publicKey = this.config.publicKeys[envelope.keyId]
    if (publicKey === undefined) {
      throw new Error(`Unknown OTA signing keyId ${JSON.stringify(envelope.keyId)}.`)
    }
    const signatureValid = verifyCatalogSignature(publicKey, envelope.payload, envelope.signature)
    if (!signatureValid) {
      throw new Error('OTA catalog Ed25519 signature verification failed.')
    }

    const signedPayload = JSON.parse(envelope.payload)
    const payload = catalogPayloadSchema.parse(signedPayload)
    for (const release of payload.releases) {
      validateReleaseUrls(release, allowInsecureHttp)
    }
    if (
      payload.projectId !== this.config.projectId ||
      payload.platform !== platform ||
      payload.channel !== channel ||
      payload.fingerprint !== state.fingerprint
    ) {
      throw new Error('Signed OTA catalog scope does not match this project, platform, channel, or fingerprint.')
    }
    if (payload.frameworkId !== state.frameworkId) {
      throw new Error('Signed OTA catalog frameworkId does not match the running native binary.')
    }
    if (payload.hbcVersion !== state.hbcVersion) {
      throw new Error(`Signed OTA catalog HBC version (${payload.hbcVersion}) does not match runtime (${state.hbcVersion}).`)
    }

    const lastSeenForScope = native.getLastSeenCatalogVersion(scopeKey)
    if (payload.catalogVersion < lastSeenForScope) {
      throw new Error(
        `Rejected stale OTA catalog version ${payload.catalogVersion} (last seen ${lastSeenForScope} for ${scopeKey}).`,
      )
    }
    const expiresAtMs = Date.parse(payload.expiresAt)
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= now()) {
      throw new Error(`Rejected expired OTA catalog (expiresAt=${payload.expiresAt}).`)
    }

    const responseEtag = response.headers.get('etag')
    if (response.status !== 304) {
      if (responseEtag !== null && responseEtag.length > 0) {
        this.catalogs.set(url, { etag: responseEtag, envelope: envelope })
      } else {
        this.catalogs.delete(url)
      }
    }

    const verificationMeta = {
      catalogVersion: payload.catalogVersion,
      catalogScopeKey: scopeKey,
      catalogOrigin: catalogOrigin,
      revokedReleaseIds: payload.revokedReleaseIds,
    }

    const revoked = new Set(payload.revokedReleaseIds)
    const failed = new Set(state.failedReleaseIds)
    const currentRunning = state.runningReleaseId
    const isCurrentRevoked = currentRunning.length > 0 && revoked.has(currentRunning)
    const embeddedBuiltAtMs = parseTimestampMs(state.embeddedBuiltAt)

    // Determine timestamp of the currently running release (when healthy & non-revoked)
    // so pausing or reducing a rollout never downgrades devices already on that release.
    let minAllowedCreatedAtMs = embeddedBuiltAtMs
    if (currentRunning.length > 0 && !isCurrentRevoked && !failed.has(currentRunning)) {
      const runningEntry = payload.releases.find((item) => item.releaseId === currentRunning)
      if (runningEntry !== undefined) {
        const runningMs = parseTimestampMs(runningEntry.createdAt)
        if (runningMs !== undefined) {
          if (minAllowedCreatedAtMs === undefined || runningMs > minAllowedCreatedAtMs) {
            minAllowedCreatedAtMs = runningMs
          }
        }
      }
    }

    // Releases are ordered newest-first in the catalog; pick the first eligible one.
    let selected: CatalogRelease | undefined
    for (const release of payload.releases) {
      if (revoked.has(release.releaseId) || failed.has(release.releaseId)) continue
      const releaseCreatedMs = parseTimestampMs(release.createdAt)
      if (embeddedBuiltAtMs !== undefined && releaseCreatedMs !== undefined && releaseCreatedMs <= embeddedBuiltAtMs) {
        // Never replace a newer embedded binary with an older OTA release that shares the same fingerprint.
        continue
      }
      if (minAllowedCreatedAtMs !== undefined && releaseCreatedMs !== undefined && releaseCreatedMs < minAllowedCreatedAtMs) {
        // Never downgrade a device already running a newer healthy release when its rollout is paused/reduced.
        continue
      }
      if (release.rolloutPercent <= 0) continue
      const threshold = Math.min(10000, Math.round(release.rolloutPercent * 100))
      if (threshold < 10000) {
        const bucket = computeRolloutBucket(release.releaseId, state.installId)
        if (bucket >= threshold) continue
      }
      selected = release
      break
    }

    if (selected === undefined) {
      if (isCurrentRevoked) {
        return {
          kind: 'rollback',
          target: 'embedded',
          reason: `Active release ${currentRunning} was revoked.`,
          ...verificationMeta,
        }
      }
      return { kind: 'noop', ...verificationMeta }
    }

    if (selected.releaseId === currentRunning) {
      return { kind: 'noop', ...verificationMeta }
    }
    if (selected.releaseId === state.stagedReleaseId && !isCurrentRevoked) {
      return { kind: 'noop', ...verificationMeta }
    }

    return {
      kind: 'update',
      releaseId: selected.releaseId,
      fingerprint: payload.fingerprint,
      frameworkId: payload.frameworkId,
      forceUpdate: selected.forceUpdate || isCurrentRevoked,
      launchAsset: toLaunchAssetPlan(selected.launchAsset),
      assets: toAssetPlans(selected.assets),
      metadata: selected.metadata,
      ...verificationMeta,
    }
  }
}
