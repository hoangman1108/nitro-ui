package com.margelo.nitro.renderer

import android.util.DisplayMetrics
import java.io.File

/** Resolved bitmap file on disk from an active OTA release. */
data class OTABitmapAsset(
  val file: File,
  /** Logical scale factor of the selected variant (1 = mdpi, 2 = xhdpi, 3 = xxhdpi). */
  val scale: Int,
) {
  val densityDpi: Int
    get() =
      when (scale) {
        1 -> DisplayMetrics.DENSITY_MEDIUM
        2 -> DisplayMetrics.DENSITY_XHIGH
        3 -> DisplayMetrics.DENSITY_XXHIGH
        else -> DisplayMetrics.DENSITY_DEFAULT * scale.coerceAtLeast(1)
      }
}

/**
 * Resolves OTA-delivered images and fonts on disk when an asset is not embedded in the APK.
 * Implementations must be thread-safe because image decoding runs on background worker threads.
 */
interface OTAAssetProvider {
  /**
   * Returns the best matching bitmap file on disk for [name] and [displayScale] (1, 2, or 3),
   * or `null` if the active OTA release does not provide this asset.
   */
  fun resolveImage(name: String, displayScale: Int): OTABitmapAsset?

  /** Returns whether the active OTA release provides an image asset with [name]. */
  fun hasImage(name: String): Boolean = resolveImage(name, 1) != null

  /** Returns the local file of an OTA-delivered font asset, or `null` if absent. */
  fun resolveFont(name: String): File?
}

/** Process-wide registry for the active OTA asset provider. */
object OTAAssetRegistry {
  @Volatile var provider: OTAAssetProvider? = null

  fun clearCaches() {
    AssetFonts.clearCache()
  }
}
