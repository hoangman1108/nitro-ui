package com.margelo.nitro.renderer

import android.graphics.Typeface
import com.margelo.nitro.core.UncaughtErrorReporter
import java.io.File
import java.nio.ByteBuffer
import java.util.WeakHashMap

internal object AssetFonts {
  // Labels and registration both run on the main Looper.
  private val registered = mutableMapOf<String, Typeface>()
  // The labels that show the system font until their expected font is registered.
  private val waiting = mutableMapOf<String, WeakHashMap<HybridLabel, Unit>>()
  // Why an expected font never arrived, reported by every label that uses it.
  private val rejected = mutableMapOf<String, String>()

  fun hasFont(name: String): Boolean = registered.containsKey(name) || resourceId(name) != 0 || OTAAssetRegistry.provider?.resolveFont(name) != null

  fun expectFont(name: String) {
    rejected.remove(name)
    waiting.getOrPut(name) { WeakHashMap() }
  }

  fun registerFont(name: String, data: ByteBuffer) {
    // Typeface reads fonts from files, not from memory.
    val directory = File(AndroidHost.context.cacheDir, "fonts")
    directory.mkdirs()
    val file = File(directory, name)
    file.outputStream().channel.use { channel -> channel.write(data.duplicate()) }
    registered[name] = Typeface.createFromFile(file)
    rejected.remove(name)
    updateWaitingLabels(name)
  }

  fun rejectFont(name: String, reason: String) {
    rejected[name] = reason
    updateWaitingLabels(name)
  }

  /** Returns null while the font is still downloading, and updates [label] once it arrives. */
  fun load(name: String, label: HybridLabel): Typeface? {
    registered[name]?.let { return it }
    rejected[name]?.let { reason -> throw IllegalStateException(reason) }
    val labels = waiting[name]
    if (labels != null) {
      labels[label] = Unit
      return null
    }
    val id = resourceId(name)
    if (id != 0) return AndroidHost.context.resources.getFont(id)
    val file = OTAAssetRegistry.provider?.resolveFont(name)
    require(file != null) { "Font asset $name is missing from the app's resources. Import the font file and rebuild the app." }
    val typeface = Typeface.createFromFile(file)
    registered[name] = typeface
    return typeface
  }

  fun clearCache() {
    registered.clear()
    waiting.clear()
    rejected.clear()
  }

  private fun updateWaitingLabels(name: String) {
    val labels = waiting.remove(name) ?: return
    // One label's error must not keep the others on the system font.
    for (label in labels.keys.toList()) {
      try {
        label.fontSettled()
      } catch (error: Throwable) {
        UncaughtErrorReporter.reportAssetFailure(error)
      }
    }
  }

  private fun resourceId(name: String): Int {
    val context = AndroidHost.context
    return context.resources.getIdentifier(name, "font", context.packageName)
  }
}
