import { OTAClient, OTANative, type OTAPatchCandidate } from 'nitro-ota'
import { it } from 'nitro-ui-harness'

export const resultHost = 'http://127.0.0.1:9875'

export async function post(route: string, message: object) {
  const body = JSON.stringify(message)
  const response = await fetch(resultHost + route, { method: 'POST', body: body })
  const acknowledgement = await response.text()
  if (!response.ok) throw new Error(acknowledgement)
}

export function registerWorkloads(nonce: string) {
  it('downloads and stages the large OTA launch asset', async () => {
    const response = await fetch(resultHost + '/fixture')
    const text = await response.text()
    const [mode, base, target, raw, gzip, patch] = text.split(' ')
    if (base === undefined || target === undefined || raw === undefined || gzip === undefined || patch === undefined) {
      throw new Error('Missing OTA fixture metadata')
    }
    if (mode === 'seed') {
      // A separate process seeds both cases, so the baseline excludes its download allocations.
      const seed = await fetch(resultHost + '/base')
      const bytes = await seed.arrayBuffer()
      await OTANative.stageRawBytes(bytes, base)
      return
    }

    const client = new OTAClient()
    const patches: OTAPatchCandidate[] = []
    const usePatch = mode === 'patch'
    if (usePatch) {
      patches.push({
        algorithm: 'bsdiff-zlib', fromSha256: base, toSha256: target,
        url: resultHost + '/patch', size: Number(patch),
      })
    }
    client.configure({
      platform: 'android',
      allowInsecureHttp: true,
      driver: {
        name: 'memory',
        async checkForUpdate({ state }) {
          return {
            kind: 'update', releaseId: nonce, fingerprint: state.fingerprint, frameworkId: state.frameworkId,
            forceUpdate: false, assets: [], metadata: {},
            launchAsset: {
              sha256: target, rawSize: Number(raw), compressedSize: Number(gzip),
              url: resultHost + '/full', encoding: 'gzip', patches: patches,
            },
          }
        },
      },
    })
    const plan = await client.checkForUpdate()
    if (!OTANative.hasObject(base) || OTANative.hasObject(target)) throw new Error('Unexpected OTA cache state')
    await post('/before', { nonce: nonce })
    const result = await client.downloadAndStage(plan)
    await post('/after', { nonce: nonce })

    const state = client.getState()
    const expectedBytes = usePatch ? Number(patch) : Number(gzip)
    if (!result.applied || result.usedPatch !== usePatch || result.downloadedBytes !== expectedBytes) {
      throw new Error('The transfer did not use the requested OTA download path')
    }
    if (state?.stagedReleaseId !== nonce || !OTANative.hasObject(target)) throw new Error('Missing staged launch asset')
  })
}
