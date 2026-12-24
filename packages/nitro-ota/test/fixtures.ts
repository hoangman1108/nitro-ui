import './hostCrypto'
import { generateKeyPairSync, sign } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { applyBsdiffPatch, sha256Hex, type OTAReleaseManifest } from 'nitro-ui-bundler/release'
import type { NativeOTAReleaseInput, NativeOTAState } from '../src/specs/OTANative.nitro'
import type { OTANativeBridge } from '../src/types'

export function makeSimulatedDevice(embeddedBytes: Uint8Array, fingerprint: string, frameworkId: string) {
  const objects = new Map<string, Uint8Array>()
  const releases = new Map<string, NativeOTAReleaseInput>()
  const catalogVersions = new Map<string, number>()
  const embeddedSha = sha256Hex(embeddedBytes)
  const state: NativeOTAState = {
    embeddedBuildId: 'build-1',
    embeddedBaseSha256: embeddedSha,
    embeddedBuiltAt: '2026-01-01T00:00:00.000Z',
    embeddedChannel: '',
    embeddedAssetNames: [],
    fingerprint: fingerprint,
    frameworkId: frameworkId,
    hbcVersion: 100,
    installId: 'device-e2e-001',
    lastSeenCatalogVersion: 0,
    runningReleaseId: '',
    activeReleaseId: '',
    stagedReleaseId: '',
    previousHealthyReleaseId: '',
    launchState: 'embedded',
    launchAttempts: 0,
    failedReleaseIds: [],
  }

  const bridge: OTANativeBridge = {
    getState: () => ({ ...state, failedReleaseIds: [...state.failedReleaseIds] }),
    hasObject: (sha) => objects.has(sha),
    stageRawBytes: async (data, expectedSha) => {
      const bytes = new Uint8Array(data)
      if (sha256Hex(bytes) !== expectedSha) throw new Error('Raw SHA-256 mismatch')
      objects.set(expectedSha, bytes)
    },
    stageCompressedLaunchAsset: async (gzipData, expectedSha) => {
      const compressed = Buffer.from(gzipData)
      const raw = gunzipSync(compressed)
      if (sha256Hex(raw) !== expectedSha) throw new Error('Gzip SHA-256 mismatch')
      objects.set(expectedSha, raw)
    },
    applyPatchAndStageLaunchAsset: async (baseSha, patchData, expectedTargetSha) => {
      const base = objects.get(baseSha) ?? (baseSha === embeddedSha ? embeddedBytes : undefined)
      if (base === undefined) throw new Error(`Base ${baseSha} unavailable`)
      const patch = new Uint8Array(patchData)
      const out = applyBsdiffPatch(base, patch)
      if (sha256Hex(out) !== expectedTargetSha) throw new Error('Patched SHA-256 mismatch')
      objects.set(expectedTargetSha, out)
    },
    commitStagedRelease: (release) => {
      releases.set(release.releaseId, release)
      state.stagedReleaseId = release.releaseId
      state.launchState = 'staged'
    },
    confirmLaunchReady: () => {
      if (state.runningReleaseId.length === 0) return false
      state.activeReleaseId = state.runningReleaseId
      state.launchState = 'healthy'
      return true
    },
    reportLaunchError: () => {},
    rollbackToEmbedded: () => {
      state.activeReleaseId = ''
      state.stagedReleaseId = ''
      state.previousHealthyReleaseId = ''
      state.runningReleaseId = ''
      state.launchState = 'embedded'
    },
    rollbackToRelease: (releaseId) => {
      if (!releases.has(releaseId)) return false
      state.stagedReleaseId = releaseId
      state.launchState = 'staged'
      return true
    },
    applyRevocations: (revokedIds) => {
      let runningRevoked = false
      for (const id of revokedIds) {
        if (!state.failedReleaseIds.includes(id)) state.failedReleaseIds.push(id)
        if (state.stagedReleaseId === id) state.stagedReleaseId = ''
        if (state.activeReleaseId === id) state.activeReleaseId = ''
        if (state.previousHealthyReleaseId === id) state.previousHealthyReleaseId = ''
        if (state.runningReleaseId === id) runningRevoked = true
      }
      return runningRevoked
    },
    getLastSeenCatalogVersion: (scopeKey) => catalogVersions.get(scopeKey) ?? 0,
    updateLastSeenCatalogVersion: (scopeKey, v) => {
      const current = catalogVersions.get(scopeKey) ?? 0
      if (v > current) catalogVersions.set(scopeKey, v)
      if (v > state.lastSeenCatalogVersion) state.lastSeenCatalogVersion = v
    },
    collectGarbage: () => 0,
  }

  function simulateRebootIntoStaged() {
    if (state.stagedReleaseId.length > 0) {
      state.runningReleaseId = state.stagedReleaseId
      state.stagedReleaseId = ''
      state.launchState = 'launching'
      bridge.confirmLaunchReady()
    }
  }

  return {
    bridge: bridge,
    objects: objects,
    state: state,
    simulateRebootIntoStaged: simulateRebootIntoStaged,
    releases: releases,
  }
}

/**
 * The CDN an OTA backend publishes to, in memory: each release's objects from
 * its bundle folder, and one signed catalog for the channel, the way the
 * Callstack platform writes them.
 */
export function createTestCDN(scope: { projectId: string; channel: string; fingerprint: string }) {
  const baseUrl = 'https://cdn.test'
  const files = new Map<string, Uint8Array>()
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const spki = publicKey.export({ format: 'der', type: 'spki' })
  const raw = spki.subarray(spki.length - 32)
  const publicKeys = { k1: raw.toString('base64') }
  const releases: unknown[] = []
  const revokedReleaseIds: string[] = []
  let manifest: OTAReleaseManifest | undefined
  let catalogVersion = 0
  const url = (objectPath: string) => `${baseUrl}/${objectPath}`

  async function upload(bundleDir: string, objectPath: string) {
    const path = join(bundleDir, objectPath)
    const bytes = await readFile(path)
    files.set(objectPath, bytes)
  }

  function signCatalog(channel = scope.channel) {
    if (manifest === undefined) return
    const catalogPath = `${scope.projectId}/${manifest.platform}/${channel}/${scope.fingerprint}/catalog.json`
    catalogVersion += 1
    const now = Date.now()
    const expiry = new Date(now + 7 * 24 * 3600_000)
    const payload = JSON.stringify({
      ...scope,
      channel: channel,
      platform: manifest.platform,
      frameworkId: manifest.frameworkId,
      hbcVersion: manifest.hbcVersion,
      catalogVersion: catalogVersion,
      expiresAt: expiry.toISOString(),
      revokedReleaseIds: revokedReleaseIds,
      releases: releases,
    })
    const bytes = Buffer.from(payload)
    const signature = sign(null, bytes, privateKey)
    const envelope = JSON.stringify({ schemaVersion: 1, keyId: 'k1', signature: signature.toString('base64'), payload: payload })
    const body = Buffer.from(envelope)
    files.set(catalogPath, body)
  }

  async function fetchFile(input: string | URL | Request) {
    const requested = input instanceof Request ? input.url : input.toString()
    const path = requested.slice(baseUrl.length + 1)
    const bytes = files.get(path)
    return bytes === undefined ? new Response(null, { status: 404 }) : new Response(bytes)
  }

  return {
    publicKeys: publicKeys,
    /** Uploads a bundle folder's objects and adds its release to the top of the catalog. */
    async publish(bundleDir: string, release: OTAReleaseManifest, createdAt: string) {
      manifest = release
      const { launchAsset } = release
      await upload(bundleDir, launchAsset.objectPath)
      for (const patch of launchAsset.patches) await upload(bundleDir, patch.objectPath)
      const assets = []
      for (const asset of release.assets) {
        const variants =
          asset.kind === 'font'
            ? [{ scale: 0, ...asset }]
            : (['1', '2', '3'] as const).flatMap((scale) =>
                asset.variants[scale] ? [{ scale: Number(scale), ...asset.variants[scale] }] : [],
              )
        for (const variant of variants) {
          if (!variant.embedded) await upload(bundleDir, variant.objectPath)
          assets.push({
            name: asset.name,
            kind: asset.kind,
            scale: variant.scale,
            sha256: variant.sha256,
            size: variant.size,
            url: url(variant.objectPath),
            embedded: variant.embedded,
          })
        }
      }
      releases.unshift({
        releaseId: release.releaseId,
        createdAt: createdAt,
        rolloutPercent: 100,
        forceUpdate: false,
        launchAsset: {
          sha256: launchAsset.sha256,
          rawSize: launchAsset.rawSize,
          compressedSize: launchAsset.compressedSize,
          encoding: launchAsset.encoding,
          url: url(launchAsset.objectPath),
          patches: launchAsset.patches.map((patch) => ({
            algorithm: patch.algorithm,
            fromSha256: patch.fromSha256,
            toSha256: patch.toSha256,
            url: url(patch.objectPath),
            size: patch.size,
          })),
        },
        assets: assets,
        metadata: {},
      })
      signCatalog()
    },
    /** Sign a second channel's catalog without rebuilding or uploading any objects. */
    promote(channel: string) {
      signCatalog(channel)
    },
    revoke(releaseId: string) {
      revokedReleaseIds.push(releaseId)
      signCatalog()
    },
    fetch: Object.assign(fetchFile, { preconnect: fetch.preconnect }),
    baseUrl: baseUrl,
  }
}
