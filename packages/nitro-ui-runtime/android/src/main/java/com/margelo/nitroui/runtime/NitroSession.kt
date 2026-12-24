package com.margelo.nitroui.runtime

import android.content.Intent
import android.nfc.NfcAdapter
import androidx.lifecycle.ViewModel
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.HybridApplication
import com.margelo.nitro.renderer.HybridWindow

internal class NitroSession : ViewModel() {
  var runtime: JSRuntime? = null
  var window: HybridWindow? = null
    private set
  var activeBundle: OTABundleDescriptor? = null
  var notifiedForegroundLaunch: Boolean = false

  private val pendingURLs = mutableListOf<String>()

  fun receiveIntent(intent: Intent) {
    if (intent.action != Intent.ACTION_VIEW && intent.action != NfcAdapter.ACTION_NDEF_DISCOVERED) return
    val url = intent.dataString ?: return
    val scene = window?.scene
    if (scene == null) pendingURLs.add(url)
    else scene.receiveURL(url)
  }

  fun createWindow(): HybridWindow {
    val initialURLs = pendingURLs.toTypedArray()
    val root = HybridApplication.createWindow(initialURLs)
    pendingURLs.clear()
    window = root
    return root
  }

  fun close() {
    runtime?.setActive(false)
    window?.scene?.dispose()
    AndroidHost.clearSession()
    runtime?.close()
    runtime = null
    window = null
    activeBundle = null
    notifiedForegroundLaunch = false
  }

  override fun onCleared() = close()
}
