import { DevBundles } from 'nitro-ui-dev'
import { Fonts } from 'nitro-ui-renderer/hybrids'
import assetName from 'nitro:asset-name'

const load = async () => {
  const url = `${DevBundles.getServerURL()}/assets/${assetName}`
  const response = await fetch(url)
  if (response.ok === false) {
    const message = await response.text()
    throw new Error(`${url} returned HTTP ${response.status}: ${message}`)
  }
  return response.arrayBuffer()
}

// Names hash the font's contents, so a copy in the app build, or one an earlier reload registered, is never stale.
if (Fonts.hasFont(assetName) === false) {
  // Text shows the system font until the download finishes, instead of failing.
  Fonts.expectFont(assetName)
  load()
    .then(data => Fonts.registerFont(assetName, data))
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      // Text that uses the font reports why it never arrived.
      Fonts.rejectFont(assetName, `Font ${assetName} could not be loaded from the dev server: ${message}`)
    })
}

export default assetName
