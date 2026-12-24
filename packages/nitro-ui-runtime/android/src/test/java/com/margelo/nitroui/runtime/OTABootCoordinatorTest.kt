package com.margelo.nitroui.runtime

import android.os.Looper
import com.margelo.nitro.core.ErrorSource
import com.margelo.nitro.core.UncaughtErrorReporter
import com.margelo.nitro.renderer.ShadowGlobalErrorHandler
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowGlobalErrorHandler::class])
@LooperMode(LooperMode.Mode.PAUSED)
class OTABootCoordinatorTest {
  @After
  fun clearProvider() {
    OTABootCoordinator.provider = null
    ShadowGlobalErrorHandler.errors.clear()
  }

  @Test
  fun embeddedDescriptorUsesCanonicalSourceURL() {
    val release = OTABootCoordinator.embeddedDescriptor("main.js", isDebug = false)
    assertNull(release.filePath)
    assertEquals("app:///main.hbc", release.sourceURL)
    assertFalse(release.isOTA)

    val debug = OTABootCoordinator.embeddedDescriptor("main.js", isDebug = true)
    assertNull(debug.filePath)
    assertEquals("app:///main.js", debug.sourceURL)
    assertFalse(debug.isOTA)
  }

  @Test
  fun bootWithFallbackUsesEmbeddedWhenNoProviderIsInstalled() {
    val attempted = mutableListOf<OTABundleDescriptor>()
    val (bundle, result) =
      OTABootCoordinator.bootWithFallback(
        embeddedAssetName = "main.js",
        isDebug = false,
        cleanupFailedAttempt = {},
      ) { descriptor ->
        attempted.add(descriptor)
        "ok"
      }

    assertEquals("ok", result)
    assertFalse(bundle.isOTA)
    assertEquals(1, attempted.size)
    assertEquals("app:///main.hbc", attempted[0].sourceURL)
  }

  @Test
  fun bootWithFallbackRecoversToSecondaryOTABundleBeforeEmbedded() {
    val primary = OTABundleDescriptor("/ota/r2.hbc", "app:///main.hbc", isOTA = true)
    val previousHealthy = OTABundleDescriptor("/ota/r1.hbc", "app:///main.hbc", isOTA = true)
    val failures = mutableListOf<OTABundleDescriptor>()
    var cleanups = 0

    OTABootCoordinator.provider =
      object : OTABundleProvider {
        override fun resolveBundle(embeddedAssetName: String) = primary

        override fun handleLaunchFailure(bundle: OTABundleDescriptor, error: Throwable): OTABundleDescriptor? {
          failures.add(bundle)
          return if (bundle == primary) previousHealthy else null
        }
      }

    val attempted = mutableListOf<OTABundleDescriptor>()
    val (bundle, result) =
      OTABootCoordinator.bootWithFallback(
        embeddedAssetName = "main.js",
        isDebug = false,
        cleanupFailedAttempt = { cleanups += 1 },
      ) { descriptor ->
        attempted.add(descriptor)
        if (descriptor == primary) throw IllegalStateException("corrupt r2")
        "booted:${descriptor.filePath}"
      }

    assertEquals(previousHealthy, bundle)
    assertEquals("booted:/ota/r1.hbc", result)
    assertEquals(listOf(primary, previousHealthy), attempted)
    assertEquals(listOf(primary), failures)
    assertEquals(1, cleanups)
  }

  @Test
  fun bootWithFallbackFallsBackToEmbeddedWhenBothOTABundlesFail() {
    val primary = OTABundleDescriptor("/ota/r2.hbc", "app:///main.hbc", isOTA = true)
    val secondary = OTABundleDescriptor("/ota/r1.hbc", "app:///main.hbc", isOTA = true)
    val failures = mutableListOf<OTABundleDescriptor>()
    var cleanups = 0
    var embeddedSelections = 0
    val reported = mutableListOf<String>()

    OTABootCoordinator.provider =
      object : OTABundleProvider {
        override fun resolveBundle(embeddedAssetName: String) = primary

        override fun handleLaunchFailure(bundle: OTABundleDescriptor, error: Throwable): OTABundleDescriptor? {
          failures.add(bundle)
          return if (bundle == primary) secondary else primary
        }

        override fun willBootEmbedded() {
          embeddedSelections++
        }

        override fun reportUncaughtError(source: String, message: String) {
          reported.add(message)
        }
      }

    val attempted = mutableListOf<OTABundleDescriptor>()
    val (bundle, result) =
      OTABootCoordinator.bootWithFallback(
        embeddedAssetName = "main.js",
        isDebug = false,
        cleanupFailedAttempt = { cleanups += 1 },
      ) { descriptor ->
        attempted.add(descriptor)
        if (descriptor.isOTA) {
          UncaughtErrorReporter.onNativeError("JSCallback", "failed OTA")
          throw RuntimeException("failed ${descriptor.filePath}")
        }
        assertEquals(1, embeddedSelections)
        UncaughtErrorReporter.onNativeError("JSCallback", "embedded")
        "embedded-ok"
      }

    val main = Looper.getMainLooper()
    shadowOf(main).idle()
    assertEquals(listOf("embedded"), reported)
    assertFalse(bundle.isOTA)
    assertEquals("embedded-ok", result)
    assertEquals(listOf(primary, secondary), failures)
    assertEquals(3, attempted.size)
    assertEquals(2, cleanups)
  }

  @Test
  fun discardingTheSameFailedDescriptorClearsTheReleaseBeforeEmbeddedBoot() {
    val primary = OTABundleDescriptor("/ota/r2.hbc", "app:///main.hbc", isOTA = true)
    var embeddedSelections = 0
    OTABootCoordinator.provider = object : OTABundleProvider {
      override fun resolveBundle(embeddedAssetName: String) = primary
      override fun handleLaunchFailure(bundle: OTABundleDescriptor, error: Throwable) = primary

      override fun willBootEmbedded() {
        embeddedSelections++
      }
    }

    val (bundle, _) = OTABootCoordinator.bootWithFallback("main.js", isDebug = false, cleanupFailedAttempt = {}) {
      if (it.isOTA) throw IllegalStateException("corrupt r2")
      assertEquals(1, embeddedSelections)
    }
    assertFalse(bundle.isOTA)
    assertEquals(1, embeddedSelections)
  }

  @Test
  fun bootWithFallbackRethrowsWhenEmbeddedBundleFails() {
    var failureCallbackCalled = false
    OTABootCoordinator.provider =
      object : OTABundleProvider {
        override fun resolveBundle(embeddedAssetName: String): OTABundleDescriptor? = null

        override fun handleLaunchFailure(bundle: OTABundleDescriptor, error: Throwable): OTABundleDescriptor? {
          failureCallbackCalled = true
          return null
        }
      }

    var caught: Throwable? = null
    try {
      OTABootCoordinator.bootWithFallback(
        embeddedAssetName = "main.js",
        isDebug = false,
        cleanupFailedAttempt = {},
      ) {
        throw IllegalStateException("embedded failed")
      }
    } catch (error: Throwable) {
      caught = error
    }

    assertTrue(caught is IllegalStateException)
    assertFalse(failureCallbackCalled)
  }

  @Test
  fun reloadWithTheSameProviderDropsErrorsFromThePreviousBootAndItsTeardown() {
    val reported = mutableListOf<String>()
    OTABootCoordinator.provider = object : OTABundleProvider {
      override fun resolveBundle(embeddedAssetName: String): OTABundleDescriptor? = null
      override fun reportUncaughtError(source: String, message: String) {
        reported.add(message)
      }
    }

    fun boot(message: String) {
      OTABootCoordinator.bootWithFallback("main.js", isDebug = false, cleanupFailedAttempt = {}) {
        UncaughtErrorReporter.onNativeError("JSCallback", message)
      }
    }

    boot("previous")
    UncaughtErrorReporter.onNativeError("UICallback", "teardown")
    boot("current")
    val main = Looper.getMainLooper()
    shadowOf(main).idle()
    assertEquals(listOf("current"), reported)
  }

  @Test
  fun onlyUncaughtErrorsReachTheProviderOnTheMainLooper() {
    val reported = mutableListOf<Pair<String, String>>()
    OTABootCoordinator.provider =
      object : OTABundleProvider {
        override fun resolveBundle(embeddedAssetName: String): OTABundleDescriptor? = null

        override fun reportUncaughtError(source: String, message: String) {
          reported.add(source to message)
        }
      }

    UncaughtErrorReporter.onNativeError("ReactRenderer", "boom")
    val callbackError = IllegalStateException("ui boom")
    UncaughtErrorReporter.report(ErrorSource.UI_CALLBACK, callbackError)
    val missingImage = IllegalStateException("image unavailable")
    UncaughtErrorReporter.reportAssetFailure(missingImage)

    assertTrue(reported.isEmpty())
    shadowOf(Looper.getMainLooper()).idle()

    assertEquals(listOf("ReactRenderer" to "boom", "UICallback" to "ui boom"), reported)
  }
}
