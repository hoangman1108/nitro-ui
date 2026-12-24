package com.margelo.nitro.renderer

import com.margelo.nitro.core.ArrayBuffer

class HybridFonts : HybridFontsSpec() {
  companion object : HybridFontsSpec.Companion {
    override fun hasFont(name: String): Boolean = AssetFonts.hasFont(name)

    override fun expectFont(name: String) {
      AssetFonts.expectFont(name)
    }

    override fun rejectFont(name: String, reason: String) {
      AssetFonts.rejectFont(name, reason)
    }

    override fun registerFont(name: String, data: ArrayBuffer) {
      AssetFonts.registerFont(name, data.getBuffer(false))
    }
  }
}
