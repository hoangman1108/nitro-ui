import './hostCrypto'
import { expect, mock, test } from 'bun:test'
import { generateKeyPairSync, sign } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'
import { applyBsdiffPatch, createBsdiffPatch, sha256Hex } from 'nitro-ui-bundler/release'
import type { NativeOTAReleaseInput, NativeOTAState } from '../src/specs/OTANative.nitro'
import type { OTANativeBridge, OTATelemetryEvent } from '../src/types'

// Running in host Bun without native NitroModulesProxy installed; tests inject a fake nativeBridge.
mock.module('../src/specs/OTANative.nitro', () => ({ OTANative: {} }))

const { computeRolloutBucket } = await import('../src/catalogCrypto')
const { CallstackOTADriver } = await import('../src/callstackDriver')
const { OTAClient } = await import('../src/otaClient')

function createKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const spki = Buffer.from(publicKey.export({ format: 'der', type: 'spki' }))
  const rawPubBase64 = spki.subarray(spki.length - 32).toString('base64')
  return { rawPubBase64: rawPubBase64, privateKey: privateKey }
}

function makeFakeNativeBridge(embeddedBytes: Uint8Array, initialState: Partial<NativeOTAState> = {}) {
  const objects = new Map<string, Uint8Array>()
  const releases = new Map<string, NativeOTAReleaseInput>()
  const catalogVersions = new Map<string, number>()
  const embeddedSha = sha256Hex(embeddedBytes)
  const state: NativeOTAState = {
    embeddedBuildId: 'build-1',
    embeddedAssetNames: ['nitro_image_embedded'],
    embeddedChannel: '',
    embeddedBaseSha256: embeddedSha,
    embeddedBuiltAt: '2026-01-01T00:00:00.000Z',
    fingerprint: 'fp-ios-001',
    frameworkId: 'fw-001',
    hbcVersion: 100,
    installId: 'install-abc-123',
    lastSeenCatalogVersion: 0,
    runningReleaseId: '',
    activeReleaseId: '',
    stagedReleaseId: '',
    previousHealthyReleaseId: '',
    launchState: 'embedded',
    launchAttempts: 0,
    failedReleaseIds: [],
    ...initialState,
  }
  if (state.lastSeenCatalogVersion > 0) {
    catalogVersions.set(`com.example.app/ios/production/${state.fingerprint}`, state.lastSeenCatalogVersion)
  }

  const bridge = {
    getState: () => ({ ...state, failedReleaseIds: [...state.failedReleaseIds] }),
    hasObject: (sha256) => objects.has(sha256),
    stageRawBytes: async (data, expectedSha256) => {
      const bytes = new Uint8Array(data)
      if (sha256Hex(bytes) !== expectedSha256) throw new Error('Raw SHA-256 mismatch')
      objects.set(expectedSha256, bytes)
    },
    stageCompressedLaunchAsset: async (gzipData, expectedSha256) => {
      const raw = new Uint8Array(gunzipSync(Buffer.from(gzipData)))
      if (sha256Hex(raw) !== expectedSha256) throw new Error('Gzip SHA-256 mismatch')
      objects.set(expectedSha256, raw)
    },
    applyPatchAndStageLaunchAsset: async (baseSha256, patchData, expectedTargetSha256) => {
      const base = objects.get(baseSha256) ?? (baseSha256 === embeddedSha ? embeddedBytes : undefined)
      if (base === undefined) throw new Error('Base missing')
      const out = applyBsdiffPatch(base, new Uint8Array(patchData))
      if (sha256Hex(out) !== expectedTargetSha256) throw new Error('Patched SHA-256 mismatch')
      objects.set(expectedTargetSha256, out)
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
      state.launchState = 'embedded'
    },
    rollbackToRelease: (releaseId) => {
      if (!releases.has(releaseId) || state.failedReleaseIds.includes(releaseId)) return false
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
    updateLastSeenCatalogVersion: (scopeKey, version) => {
      const current = catalogVersions.get(scopeKey) ?? 0
      if (version > current) catalogVersions.set(scopeKey, version)
      if (version > state.lastSeenCatalogVersion) state.lastSeenCatalogVersion = version
    },
    collectGarbage: () => 0,
  } satisfies OTANativeBridge

  return { bridge: bridge, objects: objects, releases: releases, state: state, catalogVersions: catalogVersions }
}

test('CallstackOTADriver + OTAClient stages patch, reuses embedded assets, handles security/downgrade/revocation edge cases', async () => {
  const key1 = createKeyPair()
  const key2 = createKeyPair()

  const embeddedHbc = Buffer.from('HBC_BASE_DATA_'.repeat(300))
  const targetHbc = Buffer.from('HBC_BASE_DATA_'.repeat(150) + 'UPDATED_V1_' + 'HBC_BASE_DATA_'.repeat(150))
  const embeddedSha = sha256Hex(embeddedHbc)
  const targetSha = sha256Hex(targetHbc)
  const validPatch = createBsdiffPatch(embeddedHbc, targetHbc)
  const fullGzip = gzipSync(targetHbc, { level: 9 })
  const newAssetBytes = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8])
  const newAssetSha = sha256Hex(newAssetBytes)
  const embeddedAssetSha = sha256Hex('embedded-png')
  const unavailableBaseSha = sha256Hex('unavailable-sibling-base')

  let failDownload = false
  let conditionalHits = 0
  let clock = Date.now()
  let serveCorruptPatch = false
  let catalogVersion = 1
  let expiresAt = new Date(Date.now() + 3600_000).toISOString()
  let activeKeyId = 'k1'
  let activePrivateKey = key1.privateKey
  let revokedReleaseIds: string[] = []
  let rolloutPercent = 100
  let releaseCreatedAt = '2026-06-01T00:00:00.000Z'
  let tamperSignature = false
  let unavailablePatchHits = 0
  let lastCatalogAuthHeader: string | null = null
  let lastAssetAuthHeader: string | null = null
  let extraReleases: Array<{ releaseId: string; createdAt: string; rolloutPercent: number }> = []

  const assetServer = Bun.serve({
    port: 0,
    fetch(request): Response {
      const url = new URL(request.url)
      lastAssetAuthHeader = request.headers.get('authorization')
      if (url.pathname === `/objects/${newAssetSha}`) {
        if (failDownload) return new Response(null, { status: 503 })
        return new Response(newAssetBytes)
      }
      return new Response('Not found', { status: 404 })
    },
  })

  const server: ReturnType<typeof Bun.serve> = Bun.serve({
    port: 0,
    fetch(request): Response {
      const url = new URL(request.url)
      if (url.pathname === '/com.example.app/ios/production/fp-ios-001/catalog.json') {
        lastCatalogAuthHeader = request.headers.get('authorization')
        const base = `http://127.0.0.1:${server.port}`
        const assetBase = `http://127.0.0.1:${assetServer.port}`
        const primaryRelease = {
          releaseId: 'rel_001',
          createdAt: releaseCreatedAt,
          rolloutPercent: rolloutPercent,
          forceUpdate: false,
          launchAsset: {
            sha256: targetSha,
            rawSize: targetHbc.byteLength,
            compressedSize: fullGzip.byteLength,
            encoding: 'gzip',
            url: `${base}/objects/${targetSha}.gz`,
            patches: [
              {
                // Smaller patch whose base is NOT present on a fresh device; must be skipped without downloading.
                algorithm: 'bsdiff-zlib',
                fromSha256: unavailableBaseSha,
                toSha256: targetSha,
                url: `${base}/patches/${unavailableBaseSha}_${targetSha}.notapat1`,
                size: 16,
              },
              {
                algorithm: 'bsdiff-zlib',
                fromSha256: embeddedSha,
                toSha256: targetSha,
                url: `${base}/patches/${embeddedSha}_${targetSha}.notapat1`,
                size: validPatch.byteLength,
              },
            ],
          },
          assets: [
            {
              name: 'nitro_image_embedded',
              kind: 'bitmap',
              scale: 2,
              sha256: embeddedAssetSha,
              size: 12,
              url: `${base}/objects/${embeddedAssetSha}`,
              embedded: true,
            },
            {
              name: 'nitro_image_new',
              kind: 'bitmap',
              scale: 2,
              sha256: newAssetSha,
              size: newAssetBytes.byteLength,
              // Hosted on a separate origin to verify catalog auth headers are NOT leaked to asset CDNs.
              url: `${assetBase}/objects/${newAssetSha}`,
              embedded: false,
            },
          ],
          metadata: { notes: 'first OTA' },
        }
        const releases = [
          ...extraReleases.map((extra) => ({
            ...primaryRelease,
            releaseId: extra.releaseId,
            createdAt: extra.createdAt,
            rolloutPercent: extra.rolloutPercent,
          })),
          primaryRelease,
        ]
        const payloadObj = {
          projectId: 'com.example.app',
          platform: 'ios',
          channel: 'production',
          fingerprint: 'fp-ios-001',
          frameworkId: 'fw-001',
          hbcVersion: 100,
          catalogVersion: catalogVersion,
          expiresAt: expiresAt,
          revokedReleaseIds: revokedReleaseIds,
          releases: releases,
        }
        const payload = JSON.stringify(payloadObj)
        let signature = sign(null, Buffer.from(payload, 'utf8'), activePrivateKey).toString('base64')
        if (tamperSignature) signature = Buffer.alloc(64, 1).toString('base64')
        const etag = `"v${catalogVersion}-${revokedReleaseIds.join(',')}-${rolloutPercent}-${releaseCreatedAt}-${extraReleases.length}"`
        if (request.headers.get('if-none-match') === etag && !tamperSignature) {
          conditionalHits += 1
          return new Response(null, { status: 304, headers: { etag: etag } })
        }
        return Response.json(
          {
            schemaVersion: 1,
            keyId: activeKeyId,
            signature: signature,
            payload: payload,
          },
          { headers: { etag: etag } },
        )
      }
      if (url.pathname === `/patches/${unavailableBaseSha}_${targetSha}.notapat1`) {
        unavailablePatchHits += 1
        return new Response(Buffer.alloc(16, 0))
      }
      if (url.pathname.startsWith('/patches/')) {
        if (serveCorruptPatch) {
          return new Response(Buffer.alloc(validPatch.byteLength, 0xff))
        }
        return new Response(validPatch)
      }
      if (url.pathname === `/objects/${targetSha}.gz`) {
        return new Response(fullGzip)
      }
      return new Response('Not found', { status: 404 })
    },
  })

  try {
    const baseUrl = `http://127.0.0.1:${server.port}`
    const publicKeys = { k1: key1.rawPubBase64, k2: key2.rawPubBase64 }

    // 1. Happy path: skips unavailable sibling patch, applies embedded patch, keeps catalog auth header off third-party asset host.
    const env1 = makeFakeNativeBridge(embeddedHbc)
    env1.catalogVersions.set('com.previous.app/ios/production/fp-ios-001', 99)
    const events1: OTATelemetryEvent[] = []
    const client1 = new OTAClient()
    client1.configure({
      driver: new CallstackOTADriver({
        projectId: 'com.example.app',
        catalogBaseUrl: baseUrl,
        publicKeys: publicKeys,
        allowInsecureHttp: true,
        nativeBridge: env1.bridge,
        now: () => clock,
      }),
      platform: 'ios',
      channel: 'production',
      headers: { Authorization: 'Bearer secret-catalog-token' },
      allowInsecureHttp: true,
      nativeBridge: env1.bridge,
      onEvent: (event) => events1.push(event),
    })

    const plan1 = await client1.checkForUpdate()
    expect(plan1.kind).toBe('update')
    expect(plan1.catalogScopeKey).toBe('com.example.app/ios/production/fp-ios-001')
    const previousVersion = env1.catalogVersions.get('com.previous.app/ios/production/fp-ios-001')
    expect(previousVersion).toBe(99)
    const repeated = await client1.checkForUpdate()
    expect(repeated.kind).toBe('update')
    expect(conditionalHits).toBe(1)
    failDownload = true
    await expect(client1.downloadAndStage(repeated)).rejects.toThrow('HTTP 503')
    failDownload = false
    const retry = await client1.checkForUpdate()
    expect(conditionalHits).toBe(2)
    expect(retry.kind).toBe('update')
    const install1 = await client1.downloadAndStage(retry)
    expect(install1.applied).toBe(true)
    // The failed install already staged the patched launch object.
    expect(install1.reusedAssets).toBe(2)
    expect(unavailablePatchHits).toBe(0)
    expect(String(lastCatalogAuthHeader)).toBe('Bearer secret-catalog-token')
    expect(lastAssetAuthHeader).toBeNull()
    expect(env1.state.stagedReleaseId).toBe('rel_001')
    expect(env1.state.lastSeenCatalogVersion).toBe(1)
    expect(Buffer.from(env1.objects.get(targetSha) ?? []).equals(targetHbc)).toBe(true)
    expect(events1.some((e) => e.type === 'patch_applied')).toBe(true)

    // 1b. Conditional 304 Not Modified returns noop cleanly.
    const cachedPlan = await client1.checkForUpdate()
    expect(cachedPlan.kind).toBe('noop')
    clock = Date.parse(expiresAt)
    await expect(client1.checkForUpdate()).rejects.toThrow('expired')
    clock = Date.now()

    // 2. Corrupt patch triggers transparent fallback to full gzip download + key rotation.
    serveCorruptPatch = true
    activeKeyId = 'k2'
    activePrivateKey = key2.privateKey
    catalogVersion = 2
    const env2 = makeFakeNativeBridge(embeddedHbc)
    const events2: OTATelemetryEvent[] = []
    const client2 = new OTAClient()
    client2.configure({
      driver: new CallstackOTADriver({
        projectId: 'com.example.app',
        catalogBaseUrl: baseUrl,
        publicKeys: publicKeys,
        allowInsecureHttp: true,
        nativeBridge: env2.bridge,
      }),
      platform: 'ios',
      channel: 'production',
      allowInsecureHttp: true,
      nativeBridge: env2.bridge,
      onEvent: (event) => events2.push(event),
    })
    const plan2 = await client2.checkForUpdate()
    const install2 = await client2.downloadAndStage(plan2)
    expect(install2.applied).toBe(true)
    expect(install2.usedPatch).toBe(false)
    expect(events2.some((e) => e.type === 'patch_fallback')).toBe(true)
    expect(Buffer.from(env2.objects.get(targetSha) ?? []).equals(targetHbc)).toBe(true)

    // 3. Revoking a staged release clears stagedReleaseId during checkForUpdate (even on noop) and persists catalogVersion.
    revokedReleaseIds = ['rel_001']
    catalogVersion = 3
    const envStagedRevoked = makeFakeNativeBridge(embeddedHbc, { stagedReleaseId: 'rel_001' })
    const clientStagedRevoked = new OTAClient()
    clientStagedRevoked.configure({
      driver: new CallstackOTADriver({
        projectId: 'com.example.app',
        catalogBaseUrl: baseUrl,
        publicKeys: publicKeys,
        allowInsecureHttp: true,
        nativeBridge: envStagedRevoked.bridge,
      }),
      platform: 'ios',
      channel: 'production',
      allowInsecureHttp: true,
      nativeBridge: envStagedRevoked.bridge,
    })
    const noopRevokePlan = await clientStagedRevoked.checkForUpdate()
    expect(noopRevokePlan.kind).toBe('noop')
    expect(envStagedRevoked.state.stagedReleaseId).toBe('')
    expect(envStagedRevoked.bridge.getLastSeenCatalogVersion('com.example.app/ios/production/fp-ios-001')).toBe(3)

    // 3b. Revoking the currently running release produces a rollback plan.
    const env3 = makeFakeNativeBridge(embeddedHbc, { runningReleaseId: 'rel_001', activeReleaseId: 'rel_001' })
    const driver3 = new CallstackOTADriver({
      projectId: 'com.example.app',
      catalogBaseUrl: baseUrl,
      publicKeys: publicKeys,
      allowInsecureHttp: true,
      nativeBridge: env3.bridge,
    })
    const rollbackPlan = await driver3.checkForUpdate({ state: env3.bridge.getState(), platform: 'ios', channel: 'production' })
    expect(rollbackPlan.kind).toBe('rollback')
    const again = await driver3.checkForUpdate({ state: env3.bridge.getState(), platform: 'ios', channel: 'production' })
    expect(again.kind).toBe('rollback')

    const concurrent = new OTAClient()
    concurrent.configure({ driver: driver3, nativeBridge: env3.bridge, platform: 'ios', allowInsecureHttp: true })
    const update = concurrent.downloadAndStage(plan1)
    expect(concurrent.downloadAndStage(plan1)).toBe(update)
    const rollback = concurrent.downloadAndStage(rollbackPlan)
    const installed = await update
    expect(installed.kind).toBe('update')
    const rolledBack = await rollback
    expect(rolledBack.kind).toBe('rollback')
    expect(env3.state.stagedReleaseId).toBe('')
    expect(env3.state.launchState).toBe('embedded')
    revokedReleaseIds = []

    // 4. Older OTA release does NOT downgrade a newer embedded binary with the same fingerprint.
    catalogVersion = 4
    releaseCreatedAt = '2026-01-01T00:00:00.000Z'
    const newerEmbeddedEnv = makeFakeNativeBridge(embeddedHbc, { embeddedBuiltAt: '2026-06-15T00:00:00.000Z' })
    const newerDriver = new CallstackOTADriver({
      projectId: 'com.example.app',
      catalogBaseUrl: baseUrl,
      publicKeys: publicKeys,
      allowInsecureHttp: true,
      nativeBridge: newerEmbeddedEnv.bridge,
    })
    const noDowngradeEmbedded = await newerDriver.checkForUpdate({
      state: newerEmbeddedEnv.bridge.getState(),
      platform: 'ios',
      channel: 'production',
    })
    expect(noDowngradeEmbedded.kind).toBe('noop')
    releaseCreatedAt = '2026-06-01T00:00:00.000Z'

    // 5. Pausing a rollout (0%) does NOT downgrade devices already running that newer release.
    catalogVersion = 5
    extraReleases = [{ releaseId: 'rel_002', createdAt: '2026-07-01T00:00:00.000Z', rolloutPercent: 0 }]
    const runningR2Env = makeFakeNativeBridge(embeddedHbc, { runningReleaseId: 'rel_002', activeReleaseId: 'rel_002' })
    const r2Driver = new CallstackOTADriver({
      projectId: 'com.example.app',
      catalogBaseUrl: baseUrl,
      publicKeys: publicKeys,
      allowInsecureHttp: true,
      nativeBridge: runningR2Env.bridge,
    })
    const pausedPlan = await r2Driver.checkForUpdate({
      state: runningR2Env.bridge.getState(),
      platform: 'ios',
      channel: 'production',
    })
    expect(pausedPlan.kind).toBe('noop')
    extraReleases = []

    // 6. Stale catalogVersion replay is rejected per scope.
    const staleEnv = makeFakeNativeBridge(embeddedHbc, { lastSeenCatalogVersion: 99 })
    const staleDriver = new CallstackOTADriver({
      projectId: 'com.example.app',
      catalogBaseUrl: baseUrl,
      publicKeys: publicKeys,
      allowInsecureHttp: true,
      nativeBridge: staleEnv.bridge,
    })
    await expect(
      staleDriver.checkForUpdate({ state: staleEnv.bridge.getState(), platform: 'ios', channel: 'production' }),
    ).rejects.toThrow('Rejected stale OTA catalog version')

    // 7. Expired catalog is rejected.
    catalogVersion = 6
    expiresAt = new Date(Date.now() - 10_000).toISOString()
    await expect(
      driver3.checkForUpdate({ state: makeFakeNativeBridge(embeddedHbc).bridge.getState(), platform: 'ios', channel: 'production' }),
    ).rejects.toThrow('Rejected expired OTA catalog')
    expiresAt = new Date(Date.now() + 3600_000).toISOString()

    // 8. Tampered Ed25519 signature is rejected.
    catalogVersion = 7
    tamperSignature = true
    await expect(
      driver3.checkForUpdate({ state: makeFakeNativeBridge(embeddedHbc).bridge.getState(), platform: 'ios', channel: 'production' }),
    ).rejects.toThrow('Ed25519 signature verification failed')
    tamperSignature = false

    // 9. Non-HTTPS URL rejected when allowInsecureHttp is false.
    const httpsOnlyDriver = new CallstackOTADriver({
      projectId: 'com.example.app',
      catalogBaseUrl: baseUrl,
      publicKeys: publicKeys,
      nativeBridge: env3.bridge,
    })
    await expect(
      httpsOnlyDriver.checkForUpdate({ state: makeFakeNativeBridge(embeddedHbc).bridge.getState(), platform: 'ios', channel: 'production' }),
    ).rejects.toThrow('Rejected non-HTTPS OTA URL')

    // 10. Rollout bucketing is deterministic and varies across releases.
    const b1 = computeRolloutBucket('rel_001', 'device-1')
    const b1Again = computeRolloutBucket('rel_001', 'device-1')
    const b2 = computeRolloutBucket('rel_002', 'device-1')
    expect(b1).toBe(b1Again)
    expect(b1).not.toBe(b2)
  } finally {
    await server.stop(true)
    await assetServer.stop(true)
  }
})
