package com.margelo.nitroui.runtime

import android.content.Context
import android.content.res.AssetManager
import android.os.Looper
import com.facebook.jni.HybridData
import com.facebook.soloader.nativeloader.NativeLoader
import com.facebook.soloader.nativeloader.SystemDelegate
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.networking.HybridNetworking
import kotlin.concurrent.thread

/** A Hermes runtime confined to Android's main Looper. Close it when its session ends. */
class JSRuntime(context: Context) : AutoCloseable {
  private val mHybridData: HybridData

  init {
    checkMainThread()
    HybridNetworking.initialize(context)
    mHybridData = initHybrid()
    RuntimeResources.setActive(true)
  }

  /** Runs the file at [path], naming it [sourceURL] in stack traces. */
  fun evaluateFile(path: String, sourceURL: String = path): String {
    checkMainThread()
    check(mHybridData.isValid) { "The JavaScript runtime is closed." }
    return evaluateFileNative(path, sourceURL)
  }

  /** Runs the asset [name] from [assets], mapped from the APK when it is stored uncompressed. */
  fun evaluateAsset(assets: AssetManager, name: String, sourceURL: String = "app:///$name"): String {
    checkMainThread()
    check(mHybridData.isValid) { "The JavaScript runtime is closed." }
    return evaluateAssetNative(assets, name, sourceURL)
  }

  internal fun setActive(active: Boolean) {
    checkMainThread()
    if (mHybridData.isValid) {
      setActiveNative(active)
      RuntimeResources.setActive(active)
    }
  }

  internal fun handleMemoryPressure() {
    checkMainThread()
    if (mHybridData.isValid) handleMemoryPressureNative()
  }

  override fun close() {
    checkMainThread()
    if (!mHybridData.isValid) return
    RuntimeResources.close()
    mHybridData.resetNative()
  }

  private fun checkMainThread() {
    val current = Looper.myLooper()
    val main = Looper.getMainLooper()
    check(current === main) { "Access JSRuntime on the main Looper." }
  }

  private external fun setActiveNative(active: Boolean)

  private external fun handleMemoryPressureNative()

  private external fun initHybrid(): HybridData

  private external fun evaluateFileNative(path: String, sourceURL: String): String

  private external fun evaluateAssetNative(assets: AssetManager, name: String, sourceURL: String): String

  companion object {
    init {
      RuntimeLibrary.load()
    }
  }
}

/** Loads the native runtime once. A failed load is retried, so the runtime's creator sees its error. */
internal object RuntimeLibrary {
  private val library = lazy {
    NativeLoader.initIfUninitialized(SystemDelegate())
    System.loadLibrary("NitroUIRuntime")
  }

  fun load() = library.value

  /** Starts loading the library in the background, so creating the first runtime does not wait for it. */
  fun preload() {
    if (library.isInitialized()) return
    // NativeLoader initialization is not thread-safe, so only the library load leaves this thread.
    NativeLoader.initIfUninitialized(SystemDelegate())
    thread(name = "NitroUILibrary") { runCatching { library.value } }
  }
}

/** Public entry point for native modules whose JNI symbols live in `libNitroUIRuntime.so`. */
object NitroRuntimeLibrary {
  fun ensureLoaded() {
    RuntimeLibrary.load()
  }
}
