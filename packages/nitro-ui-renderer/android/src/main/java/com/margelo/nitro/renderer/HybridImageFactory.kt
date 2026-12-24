package com.margelo.nitro.renderer

import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import com.margelo.nitro.core.ArrayBuffer
import com.margelo.nitro.core.Promise

class HybridImageFactory : HybridImageFactorySpec() {
  companion object : HybridImageFactorySpec.Companion {
    override fun createBlankImage(
      width: Double,
      height: Double,
      enableAlpha: Boolean,
      fill: Color?,
    ): HybridImageSpec {
      val w = ImageBitmaps.dimension(width)
      val h = ImageBitmaps.dimension(height)
      val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
      bitmap.setHasAlpha(enableAlpha)
      if (fill != null) {
        val red = component(fill.r)
        val green = component(fill.g)
        val blue = component(fill.b)
        val alpha = component(fill.a ?: 1.0)
        val color = AndroidColor.argb(alpha, red, green, blue)
        bitmap.eraseColor(color)
      }
      return HybridImage(bitmap)
    }

    private fun component(value: Double): Float {
      val finite = value.isFinite()
      require(finite && value >= 0 && value <= 1) { "Image colors must be between 0 and 1." }
      return value.toFloat()
    }

    override fun createBlankImageAsync(
      width: Double,
      height: Double,
      enableAlpha: Boolean,
      fill: Color?,
    ): Promise<HybridImageSpec> =
      Promise.parallel { createBlankImage(width, height, enableAlpha, fill) }

    override fun loadFromFile(filePath: String): HybridImageSpec {
      require(filePath.startsWith("file:") == false) { "Pass a filesystem path without file://." }
      val bitmap = ImageDecoding.file(filePath)
      return HybridImage(bitmap)
    }

    override fun loadFromFileAsync(filePath: String): Promise<HybridImageSpec> =
      Promise.parallel { loadFromFile(filePath) }

    override fun loadFromResources(name: String): HybridImageSpec {
      val context = AndroidHost.context.applicationContext
      val drawable = ImageDecoding.resource(context, name)
      return HybridImage.fromResource(drawable, context.resources)
    }

    override fun loadFromResourcesAsync(name: String): Promise<HybridImageSpec> {
      val context = AndroidHost.context.applicationContext
      return Promise.parallel {
        val drawable = ImageDecoding.resource(context, name)
        HybridImage.fromResource(drawable, context.resources)
      }
    }

    override fun hasResource(name: String): Boolean {
      val context = AndroidHost.context.applicationContext
      return ImageDecoding.hasResource(context, name)
    }

    override fun loadFromSymbol(symbolName: String, options: SymbolOptions?): HybridImageSpec =
      throw UnsupportedOperationException(
        "SF Symbols are only available on iOS. Use Platform.select to pass an Android image instead of \"$symbolName\".",
      )

    override fun loadFromRawPixelData(data: RawPixelData, allowGpu: Boolean?): HybridImageSpec {
      val bitmap = ImagePixels.decode(data)
      return HybridImage(bitmap)
    }

    override fun loadFromRawPixelDataAsync(
      data: RawPixelData,
      allowGpu: Boolean?,
    ): Promise<HybridImageSpec> {
      val buffer = data.buffer.asOwning()
      val owned = RawPixelData(buffer, data.width, data.height, data.pixelFormat)
      return Promise.parallel { loadFromRawPixelData(owned, allowGpu) }
    }

    override fun loadFromEncodedImageData(data: ArrayBuffer): HybridImageSpec {
      val buffer = data.getBuffer(false)
      val bitmap = ImageDecoding.encoded(buffer)
      return HybridImage(bitmap)
    }

    override fun loadFromEncodedImageDataAsync(data: ArrayBuffer): Promise<HybridImageSpec> {
      val owned = data.asOwning()
      return Promise.parallel { loadFromEncodedImageData(owned) }
    }
  }
}
