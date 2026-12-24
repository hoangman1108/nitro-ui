package com.margelo.nitro.renderer

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ColorSpace
import android.graphics.Matrix
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.util.TypedValue
import androidx.exifinterface.media.ExifInterface
import java.io.File
import java.io.InputStream
import java.nio.ByteBuffer
import kotlin.math.ceil

/** The view an image is decoded for. With [hardware] the decode ends up in a graphics buffer where it can. */
internal data class ImageDecodeTarget(val width: Int, val height: Int, val contain: Boolean, val hardware: Boolean)

internal object ImageDecoding {
  fun encoded(buffer: ByteBuffer, target: ImageDecodeTarget? = null): Bitmap = decode(target) {
    val source = buffer.duplicate()
    ByteBufferInputStream(source)
  }

  fun file(path: String): Bitmap {
    val file = File(path)
    return decode { file.inputStream() }
  }

  /**
   * Decodes at the source size, or at [target]'s size for display. A view only draws its image, so a view that
   * enabled hardware bitmaps gets its decode in a graphics buffer where that is possible. JS reads pixels from
   * source-sized decodes, which stay on the heap.
   */
  private fun decode(
    target: ImageDecodeTarget? = null,
    sourceDensityDpi: Int? = null,
    open: () -> InputStream,
  ): Bitmap {
    val bitmap = decodePixels(target, open)
    if (sourceDensityDpi != null && target == null) {
      bitmap.density = sourceDensityDpi
    }
    if (target == null || !target.hardware) return bitmap
    val buffered = ImagePixels.inGraphicsBuffer(bitmap) ?: return bitmap
    ScratchBitmaps.put(bitmap)
    return buffered
  }

  private fun decodePixels(target: ImageDecodeTarget?, open: () -> InputStream): Bitmap {
    val options = BitmapFactory.Options()
    options.inPreferredConfig = Bitmap.Config.ARGB_8888
    options.inPreferredColorSpace = ColorSpace.get(ColorSpace.Named.SRGB)
    val orientation: Int
    val bitmap: Bitmap
    if (target != null) {
      options.inJustDecodeBounds = true
      open().use { BitmapFactory.decodeStream(it, null, options) }
      require(options.outWidth > 0 && options.outHeight > 0) { "Invalid encoded image dimensions." }
      orientation = orientation(options.outMimeType, open)
      val scale = configureSampling(options, orientation, target)
      options.inJustDecodeBounds = false
      // The decoder rounds the scaled size, so leave room for one more pixel on each axis.
      val width = ceil(options.outWidth * scale).toInt() + 1
      val height = ceil(options.outHeight * scale).toInt() + 1
      if (target.hardware && ImagePixels.fitsGraphicsBuffer(width.toLong(), height.toLong())) {
        // These pixels only pass through the heap, so they can land in a bitmap an earlier decode left behind.
        options.inMutable = true
        options.inBitmap = ScratchBitmaps.take(width, height)
      }
      bitmap = decodeBitmap(options, open)
    } else {
      bitmap = decodeBitmap(options, open)
      orientation = orientation(options.outMimeType, open)
    }
    if (
      orientation == ExifInterface.ORIENTATION_NORMAL ||
        orientation == ExifInterface.ORIENTATION_UNDEFINED
    )
      return bitmap
    val matrix = Matrix()
    when (orientation) {
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
      ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> {
        matrix.setRotate(90f)
        matrix.postScale(-1f, 1f)
      }
      ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
      ExifInterface.ORIENTATION_TRANSVERSE -> {
        matrix.setRotate(270f)
        matrix.postScale(-1f, 1f)
      }
      ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(270f)
    }
    val rotated = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    if (options.inMutable) ScratchBitmaps.put(bitmap)
    return rotated
  }

  private fun decodeBitmap(options: BitmapFactory.Options, open: () -> InputStream): Bitmap {
    val scratch = options.inBitmap
    if (scratch != null) {
      try {
        val reused = open().use { BitmapFactory.decodeStream(it, null, options) }
        if (reused != null) return reused
      } catch (error: IllegalArgumentException) {
        // The decoder reports every failure to reuse a bitmap this way. A 16-bit image, for one, decodes to twice
        // the bytes per pixel and no longer fits.
      }
      options.inBitmap = null
      options.inMutable = false
      ScratchBitmaps.put(scratch)
    }
    val bitmap = open().use { BitmapFactory.decodeStream(it, null, options) }
    return requireNotNull(bitmap) { "The image bytes could not be decoded." }
  }

  private fun orientation(mimeType: String?, open: () -> InputStream): Int {
    when (mimeType) {
      "image/jpeg", "image/png", "image/webp", "image/heif", "image/heic" -> Unit
      else -> return ExifInterface.ORIENTATION_NORMAL
    }
    return open().use { stream ->
      val exif = ExifInterface(stream)
      exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
    }
  }

  /** Returns the factor the decode scales the source by. */
  private fun configureSampling(options: BitmapFactory.Options, orientation: Int, target: ImageDecodeTarget): Double {
    val swapsAxes = orientation in ExifInterface.ORIENTATION_TRANSPOSE..ExifInterface.ORIENTATION_ROTATE_270
    val width = if (swapsAxes) options.outHeight else options.outWidth
    val height = if (swapsAxes) options.outWidth else options.outHeight
    val widthRatioIsSmaller = target.width.toLong() * height < target.height.toLong() * width
    val useWidth = widthRatioIsSmaller == target.contain
    val source = if (useWidth) width else height
    val destination = if (useWidth) target.width else target.height
    if (destination >= source) return 1.0

    // Sample in the codec first, then scale the remaining fraction in the same decode.
    val sample = Integer.highestOneBit(source / destination)
    options.inSampleSize = sample
    options.inScaled = true
    options.inDensity = source
    options.inTargetDensity = destination * sample
    return destination.toDouble() / source
  }

  fun resourceImage(context: Context, name: String, target: ImageDecodeTarget?): HybridImage {
    val resources = context.resources
    val id = embeddedResourceId(context, name)
    if (id != 0) {
      val value = TypedValue()
      resources.getValue(id, value, true)
      val path = value.string?.toString().orEmpty()
      val png = path.endsWith(".png") && !path.endsWith(".9.png")
      if (png || path.endsWith(".jpg") || path.endsWith(".jpeg") || path.endsWith(".webp")) {
        val bitmap = decode(target = target) { resources.openRawResource(id) }
        return HybridImage(bitmap)
      }
      val drawable = resources.getDrawable(id, context.theme)
      return HybridImage.fromResource(drawable, resources)
    }
    val scale = displayScale(context)
    val asset = OTAAssetRegistry.provider?.resolveImage(name, scale)
    requireNotNull(asset) { "No Android drawable named $name exists." }
    val bitmap = decode(target = target, sourceDensityDpi = asset.densityDpi) { asset.file.inputStream() }
    return HybridImage(bitmap)
  }

  fun resource(context: Context, name: String): Drawable {
    val id = embeddedResourceId(context, name)
    if (id != 0) {
      return context.resources.getDrawable(id, context.theme)
    }
    val scale = displayScale(context)
    val asset = OTAAssetRegistry.provider?.resolveImage(name, scale)
    requireNotNull(asset) { "No Android drawable named $name exists." }
    val bitmap = decode(sourceDensityDpi = asset.densityDpi) { asset.file.inputStream() }
    return BitmapDrawable(context.resources, bitmap)
  }

  fun hasResource(context: Context, name: String): Boolean {
    if (embeddedResourceId(context, name) != 0) return true
    return OTAAssetRegistry.provider?.hasImage(name) == true
  }

  private fun embeddedResourceId(context: Context, name: String): Int =
    context.resources.getIdentifier(name, "drawable", context.packageName)

  internal fun displayScale(context: Context): Int {
    val density = context.resources.displayMetrics.density
    return when {
      density >= 2.5f -> 3
      density >= 1.5f -> 2
      else -> 1
    }
  }
}

private class ByteBufferInputStream(private val buffer: ByteBuffer) : InputStream() {
  override fun read(): Int {
    if (buffer.hasRemaining() == false) return -1
    val byte = buffer.get()
    return byte.toInt() and 255
  }

  override fun read(bytes: ByteArray, offset: Int, length: Int): Int {
    if (length == 0) return 0
    if (buffer.hasRemaining() == false) return -1
    val remaining = buffer.remaining()
    val count = minOf(length, remaining)
    buffer.get(bytes, offset, count)
    return count
  }

  override fun available() = buffer.remaining()
}
