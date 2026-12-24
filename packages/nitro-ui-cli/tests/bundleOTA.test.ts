import { expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runBundleOTACommand } from '../src/bundleOTA'

const artifacts = ['fingerprint.json', 'embedded-manifest.json', 'embedded.hbc']
for (const missing of artifacts) {
  test(`bundle-ota rejects an archive missing ${missing} before compiling the app`, async () => {
    const directory = tmpdir()
    const prefix = join(directory, 'nitro-ota-archive-')
    const root = await mkdtemp(prefix)
    try {
      for (const artifact of artifacts) {
        if (artifact === missing) continue
        const path = join(root, artifact)
        await writeFile(path, '')
      }
      const output = join(root, 'out')
      const command = runBundleOTACommand({
        root: root,
        platform: 'android',
        entry: undefined,
        baseDirectory: root,
        outputDirectory: output,
        releaseId: undefined,
        previousBundles: [],
        noSourceMap: true,
        json: true,
      })
      await expect(command).rejects.toThrow(`Incomplete OTA archive: missing ${missing}`)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
}
