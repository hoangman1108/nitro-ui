package com.margelo.nitroui.runtime

import android.os.Handler
import android.os.Looper
import com.margelo.nitro.core.UncaughtErrorReporter
import java.util.concurrent.atomic.AtomicLong

/** Describes a local JavaScript or Hermes bytecode bundle selected for startup. */
data class OTABundleDescriptor(
  /** Filesystem path of an OTA bundle on disk, or `null` to evaluate the embedded APK asset. */
  val filePath: String?,
  /** Stable URL reported in stack traces and source maps (for example, `app:///main.hbc`). */
  val sourceURL: String,
  /** Whether this descriptor points to a downloaded OTA release rather than the embedded bundle. */
  val isOTA: Boolean,
)

/** Resolves the startup bundle and observes foreground launch health for OTA updates. */
interface OTABundleProvider {
  /** Selects the bundle to run for the current launch, or returns `null` to run the embedded bundle. */
  fun resolveBundle(embeddedAssetName: String): OTABundleDescriptor?

  /**
   * Called when evaluating or mounting an OTA bundle fails. Return a fallback descriptor, or `null`
   * to fall back to the embedded bundle in the same launch.
   */
  fun handleLaunchFailure(bundle: OTABundleDescriptor, error: Throwable): OTABundleDescriptor? = null

  /** Clear any pending release and its assets before the host recovers to the embedded bundle. */
  fun willBootEmbedded() {}

  /** Called once per runtime boot when the host Activity is in the foreground. */
  fun notifyForegroundLaunch(bundle: OTABundleDescriptor) {}

  /** Called when an uncaught JS, microtask, dispatcher, or UI callback error occurs. */
  fun reportUncaughtError(source: String, message: String) {}
}

/** Coordinates bundle selection, bounded same-launch fallback, and error forwarding on Android. */
internal object OTABootCoordinator {
  private val mainHandler = Handler(Looper.getMainLooper())
  private val bootGeneration = AtomicLong()

  @Volatile
  var provider: OTABundleProvider? = null
    set(value) {
      bootGeneration.incrementAndGet()
      field = value
      UncaughtErrorReporter.observer = if (value != null) ::reportUncaughtError else null
    }

  fun embeddedDescriptor(assetName: String, isDebug: Boolean): OTABundleDescriptor {
    val canonicalName = if (isDebug) assetName else "main.hbc"
    return OTABundleDescriptor(
      filePath = null,
      sourceURL = "app:///$canonicalName",
      isOTA = false,
    )
  }

  /**
   * Attempts to boot the provider's selected bundle, falling back at most once to a provider-chosen
   * OTA bundle and then to the embedded bundle if evaluation or window creation throws.
   */
  fun <T> bootWithFallback(
    embeddedAssetName: String,
    isDebug: Boolean,
    cleanupFailedAttempt: () -> Unit,
    attemptBoot: (OTABundleDescriptor) -> T,
  ): Pair<OTABundleDescriptor, T> {
    fun boot(bundle: OTABundleDescriptor): Pair<OTABundleDescriptor, T> {
      // The provider can be the same singleton across reloads and failed boots.
      bootGeneration.incrementAndGet()
      val result = attemptBoot(bundle)
      return bundle to result
    }

    val currentProvider = provider
    val embedded = embeddedDescriptor(embeddedAssetName, isDebug)
    val selected = currentProvider?.resolveBundle(embeddedAssetName) ?: embedded

    try {
      return boot(selected)
    } catch (error: Throwable) {
      if (!selected.isOTA) throw error
      cleanupFailedAttempt()
      val candidate = currentProvider?.handleLaunchFailure(selected, error)
      if (candidate != null && candidate.isOTA && candidate != selected) {
        try {
          return boot(candidate)
        } catch (fallbackError: Throwable) {
          cleanupFailedAttempt()
          currentProvider?.handleLaunchFailure(candidate, fallbackError)
        }
      }
      currentProvider?.willBootEmbedded()
      return boot(embedded)
    }
  }

  private fun reportUncaughtError(source: String, message: String) {
    val generation = bootGeneration.get()
    val current = provider ?: return
    mainHandler.post {
      if (generation != bootGeneration.get() || provider !== current) return@post
      current.reportUncaughtError(source, message)
    }
  }
}
