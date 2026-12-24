package com.margelo.nitro.renderer

import android.os.Looper
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.UncaughtErrorReporter
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.core.callSync
import com.margelo.nitro.core.createMainHandler
import java.lang.ref.WeakReference
import java.util.WeakHashMap

private typealias DecodeImage = (ImageDecodeTarget?) -> HybridImageSpec

class HybridImageLoader
private constructor(
  private var load: Callback<() -> Promise<ImageSource>>?,
  private val allowCaching: Boolean,
) : HybridImageLoaderSpec(), AutoCloseable {
  private val handler = createMainHandler()
  private val requests = WeakHashMap<HybridImageViewSpec, Any>()
  private var generation = Any()
  private var source: Promise<DecodeImage>? = null
  private var cachedTarget: ImageDecodeTarget? = null
  private var cached: HybridImageSpec? = null
  private var loading: Promise<HybridImageSpec>? = null

  init {
    RuntimeResources.register(this)
  }

  private fun onMain(action: () -> Unit) {
    val current = Looper.myLooper()
    if (current === handler.looper) action() else handler.post(action)
  }

  private fun loadSource(): Promise<DecodeImage> {
    source?.let { return it }
    val callback = checkNotNull(load) { "The image loader is disposed." }
    val input = callback.callSync()
    val result = Promise<DecodeImage>()
    if (allowCaching) source = result
    input.then { value ->
      try {
        val decode = decoder(value)
        result.resolve(decode)
      } catch (error: Throwable) {
        result.reject(error)
      }
    }
    input.catch(result::reject)
    return result
  }

  private fun decoder(source: ImageSource): DecodeImage {
    return when (source) {
      is ImageSource.First -> { _ -> source.value }
      is ImageSource.Second -> {
        // Capture JS-owned bytes on the runtime thread before dispatching the decode.
        val buffer = source.value.getBuffer(true)
        val decode: DecodeImage = { target ->
          val bitmap = ImageDecoding.encoded(buffer, target)
          HybridImage(bitmap)
        }
        decode
      }
      is ImageSource.Third -> {
        val context = AndroidHost.context.applicationContext
        val name = source.value.resourceName
        { target: ImageDecodeTarget? -> ImageDecoding.resourceImage(context, name, target) }
      }
    }
  }

  override fun loadImage(): Promise<HybridImageSpec> = loadImage(null)

  private fun loadImage(target: ImageDecodeTarget?): Promise<HybridImageSpec> {
    if (allowCaching && cachedTarget == target) {
      val image = cached
      if (image != null) return Promise.resolved(image)
      val pending = loading
      if (pending != null) return pending
    }
    val input = loadSource()
    val result = Promise.async {
      val decode = input.await()
      decode(target)
    }
    if (allowCaching) {
      val token = Any()
      generation = token
      cachedTarget = target
      cached = null
      loading = result
      result.then { image ->
        onMain {
          if (generation === token) {
            cached = image
            loading = null
          }
        }
      }
      result.catch {
        onMain {
          if (generation === token) {
            loading = null
            source = null
          }
        }
      }
    }
    return result
  }

  override fun requestImage(forView: HybridImageViewSpec) {
    requestImage(forView, clearOnMiss = false)
  }

  internal fun requestImage(forView: HybridImageViewSpec, clearOnMiss: Boolean) {
    val size = if (forView.decodeSize != ImageDecodeSize.ORIGINAL && forView.resizeMode != ResizeMode.CENTER) {
      val view = forView.nativeState.view
      if (view.width <= 0 || view.height <= 0) {
        cancelRequest(forView)
        if (clearOnMiss) forView.setLoadedImage(null)
        return
      }
      val hardware = forView.androidEnableHardwareBitmap == true
      ImageDecodeTarget(view.width, view.height, forView.resizeMode == ResizeMode.CONTAIN, hardware)
    } else null
    if (RuntimeResources.isActive && allowCaching && cachedTarget == size) {
      val image = cached
      if (image != null) {
        cancelRequest(forView)
        forView.setLoadedImage(image)
        return
      }
    }
    if (clearOnMiss) forView.setLoadedImage(null)
    val token = Any()
    requests[forView] = token
    val target = WeakReference(forView)
    val result = loadImage(size)
    result.then { image ->
      onMain {
        RuntimeResources.whenActive {
          val view = target.get()
          if (view != null && requests[view] === token) view.setLoadedImage(image)
        }
      }
    }
    result.catch { error ->
      onMain {
        RuntimeResources.whenActive {
          val view = target.get()
          if (view != null && requests[view] === token)
            UncaughtErrorReporter.reportAssetFailure(error)
        }
      }
    }
  }

  internal fun cancelRequest(forView: HybridImageViewSpec) {
    requests.remove(forView)
  }

  override fun dropImage(forView: HybridImageViewSpec) {
    cancelRequest(forView)
    forView.setLoadedImage(null)
  }

  override fun close() {
    RuntimeResources.unregister(this)
    generation = Any()
    requests.clear()
    cached = null
    loading = null
    source = null
    load = null
  }

  override fun dispose() {
    close()
    super.dispose()
  }

  companion object : HybridImageLoaderSpec.Companion {
    override fun constructor(
      load: Callback<() -> Promise<ImageSource>>,
      options: ImageLoaderOptions?,
    ): HybridImageLoader {
      val allowCaching = options?.allowCaching ?: true
      return HybridImageLoader(load, allowCaching)
    }
  }
}
