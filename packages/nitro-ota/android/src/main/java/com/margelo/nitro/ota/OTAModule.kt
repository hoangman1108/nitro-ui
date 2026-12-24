package com.margelo.nitro.ota

import android.content.Context
import android.content.res.AssetManager
import android.os.Handler
import android.os.Looper
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.renderer.HybridApplication
import com.margelo.nitro.renderer.OTAAssetProvider
import com.margelo.nitro.renderer.OTAAssetRegistry
import com.margelo.nitro.renderer.OTABitmapAsset
import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer
import com.margelo.nitroui.runtime.NitroRuntimeLibrary
import com.margelo.nitroui.runtime.OTABundleDescriptor
import com.margelo.nitroui.runtime.OTABundleProvider
import java.io.File
import org.json.JSONObject

/**
 * Automatically wires the C++ OTA core into NitroActivity and OTAAssetRegistry on Android.
 * Defers JNI initialization until `libNitroUIRuntime.so` is loaded so `activityInitializers`
 * running before `RuntimeLibrary.preload()` never trigger `UnsatisfiedLinkError`.
 */
@DoNotStrip
object OTAModule : NitroActivityInitializer, OTABundleProvider, OTAAssetProvider {
  private val mainHandler = Handler(Looper.getMainLooper())
  @Volatile private var appContext: Context? = null
  @Volatile private var embeddedAssetName: String = "main.js"
  @Volatile private var nativeInitialized = false
  @Volatile private var activeReleaseId: String? = null
  private var watchdogRunnable: Runnable? = null
  var watchdogTimeoutMs: Long = 12_000L

  override fun onCreate(activity: NitroActivity) {
    register(activity.applicationContext)
  }

  /**
   * Registers providers without invoking JNI yet (safe before `RuntimeLibrary.preload()`).
   * Fails closed when `fingerprint.json` is missing or lacks binary identity metadata.
   */
  @Synchronized
  fun register(context: Context, embeddedAssetName: String = "main.js") {
    val application = context.applicationContext
    appContext = application
    this.embeddedAssetName = embeddedAssetName
    val binary = readEmbeddedFingerprint(application.assets)
    if (binary == null) return
    NitroActivity.otaBundleProvider = this
    OTAAssetRegistry.provider = this
  }

  @Synchronized
  private fun ensureNativeInitialized(): Boolean {
    if (nativeInitialized) return true
    val context = appContext ?: return false
    val binary = readEmbeddedFingerprint(context.assets) ?: return false
    NitroRuntimeLibrary.ensureLoaded()
    val storageRoot = File(context.noBackupFilesDir, "NitroOTA").apply { mkdirs() }
    nativeInitialized = nativeInitialize(
      storageRoot = storageRoot.absolutePath,
      embeddedBuildId = binary.embeddedBuildId,
      embeddedBaseSha256 = binary.embeddedBaseSha256,
      embeddedBuiltAt = binary.embeddedBuiltAt,
      fingerprint = binary.fingerprint,
      frameworkId = binary.frameworkId,
      hbcVersion = binary.hbcVersion,
      channel = binary.channel,
      embeddedAssetNames = binary.embeddedAssetNames,
      assetManager = context.assets,
      embeddedAssetName = embeddedAssetName,
    )
    return nativeInitialized
  }

  override fun resolveBundle(embeddedAssetName: String): OTABundleDescriptor? {
    cancelWatchdog()
    this.embeddedAssetName = embeddedAssetName
    if (!ensureNativeInitialized()) {
      activeReleaseId = null
      return null
    }
    val result = nativeResolveBootRelease() ?: run {
      activeReleaseId = null
      return null
    }
    activeReleaseId = result[0]
    return OTABundleDescriptor(
      filePath = result[1],
      sourceURL = "app:///main.hbc",
      isOTA = true,
    )
  }

  override fun handleLaunchFailure(bundle: OTABundleDescriptor, error: Throwable): OTABundleDescriptor? {
    cancelWatchdog()
    if (!ensureNativeInitialized()) {
      activeReleaseId = null
      return null
    }
    val failedId = activeReleaseId ?: ""
    val fallback = nativeRecordLaunchFailure(failedId) ?: run {
      activeReleaseId = null
      return null
    }
    activeReleaseId = fallback[0]
    return OTABundleDescriptor(
      filePath = fallback[1],
      sourceURL = "app:///main.hbc",
      isOTA = true,
    )
  }

  override fun willBootEmbedded() {
    cancelWatchdog()
    activeReleaseId = null
    nativeWillBootEmbedded()
  }

  override fun notifyForegroundLaunch(bundle: OTABundleDescriptor) {
    val releaseId = activeReleaseId ?: return
    if (!bundle.isOTA || !ensureNativeInitialized()) return
    val shouldRollback = nativeNotifyForegroundLaunch(releaseId)
    if (shouldRollback) {
      requestReloadFromNative()
      return
    }
    armWatchdog(releaseId)
  }

  override fun reportUncaughtError(source: String, message: String) {
    val releaseId = activeReleaseId ?: return
    if (!ensureNativeInitialized()) return
    if (!nativeIsLaunchUnconfirmed(releaseId)) return
    cancelWatchdog()
    nativeRecordLaunchFailure(releaseId)
    activeReleaseId = null
    requestReloadFromNative()
  }

  override fun resolveImage(name: String, displayScale: Int): OTABitmapAsset? {
    if (!nativeInitialized) return null
    val result = nativeResolveRunningImage(name, displayScale) ?: return null
    val scale = result[1].toIntOrNull() ?: 1
    return OTABitmapAsset(file = File(result[0]), scale = scale)
  }

  override fun hasImage(name: String): Boolean {
    if (!nativeInitialized) return false
    return nativeHasRunningImage(name)
  }

  override fun resolveFont(name: String): File? {
    if (!nativeInitialized) return null
    val path = nativeResolveRunningFont(name) ?: return null
    return File(path)
  }

  @DoNotStrip
  @JvmStatic
  fun requestReloadFromNative() {
    mainHandler.post {
      runCatching { HybridApplication.reloadRuntime() }
    }
  }

  private fun armWatchdog(releaseId: String) {
    cancelWatchdog()
    val timeout = watchdogTimeoutMs
    if (timeout <= 0L) return
    val task = Runnable {
      if (!nativeInitialized || !nativeIsLaunchUnconfirmed(releaseId)) return@Runnable
      nativeRecordLaunchFailure(releaseId)
      activeReleaseId = null
      requestReloadFromNative()
    }
    watchdogRunnable = task
    mainHandler.postDelayed(task, timeout)
  }

  private fun cancelWatchdog() {
    watchdogRunnable?.let { mainHandler.removeCallbacks(it) }
    watchdogRunnable = null
  }

  private data class BinaryIdentity(
    val embeddedBuildId: String,
    val embeddedBaseSha256: String,
    val embeddedBuiltAt: String,
    val fingerprint: String,
    val frameworkId: String,
    val hbcVersion: Int,
    val channel: String,
    val embeddedAssetNames: Array<String>,
  )

  private fun readEmbeddedFingerprint(assets: AssetManager): BinaryIdentity? {
    return try {
      val text = assets.open("fingerprint.json").bufferedReader().use { it.readText() }
      val json = JSONObject(text)
      val fingerprint = json.opt("fingerprint") as? String ?: return null
      val frameworkId = json.opt("frameworkId") as? String ?: return null
      val buildId = json.opt("embeddedBuildId") as? String ?: return null
      val baseHash = json.opt("embeddedBaseSha256") as? String ?: return null
      val builtAt = json.opt("builtAt") as? String ?: return null
      val hbcVersion = json.opt("hbcVersion") as? Int ?: return null
      if (fingerprint.isEmpty() || frameworkId.isEmpty() || hbcVersion <= 0) return null
      if (buildId.isEmpty() || baseHash.isEmpty() || builtAt.isEmpty()) return null
      val names = json.getJSONArray("embeddedAssetNames")
      val embeddedAssetNames = Array(names.length()) { index -> names.getString(index) }
      BinaryIdentity(
        embeddedBuildId = buildId,
        embeddedBaseSha256 = baseHash,
        embeddedBuiltAt = builtAt,
        fingerprint = fingerprint,
        frameworkId = frameworkId,
        hbcVersion = hbcVersion,
        channel = json.optString("channel", ""),
        embeddedAssetNames = embeddedAssetNames,
      )
    } catch (_: Throwable) {
      null
    }
  }

  private external fun nativeInitialize(
    storageRoot: String,
    embeddedBuildId: String,
    embeddedBaseSha256: String,
    embeddedBuiltAt: String,
    fingerprint: String,
    frameworkId: String,
    hbcVersion: Int,
    channel: String,
    embeddedAssetNames: Array<String>,
    assetManager: AssetManager,
    embeddedAssetName: String,
  ): Boolean

  private external fun nativeResolveBootRelease(): Array<String>?
  private external fun nativeWillBootEmbedded()
  private external fun nativeNotifyForegroundLaunch(releaseId: String): Boolean
  private external fun nativeRecordLaunchFailure(releaseId: String): Array<String>?
  private external fun nativeIsLaunchUnconfirmed(releaseId: String): Boolean
  private external fun nativeResolveRunningImage(name: String, displayScale: Int): Array<String>?
  private external fun nativeHasRunningImage(name: String): Boolean
  private external fun nativeResolveRunningFont(name: String): String?
}
