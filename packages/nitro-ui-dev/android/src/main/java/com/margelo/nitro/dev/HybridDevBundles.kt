package com.margelo.nitro.dev

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget

// JSRuntime runs JavaScript on the main thread, so Nitro calls these synchronous methods there.
class HybridDevBundles : HybridDevBundlesSpec() {
  companion object : HybridDevBundlesSpec.Companion {
    override fun getServerURL(): String = checkNotNull(DevSession.serverURL) { "No Debug server is selected." }

    override fun getBundleID(): String? = DevSession.bundleID

    override fun isOfflineBundle(): Boolean = DevSession.isOffline

    override fun hasAppBundle(): Boolean = DevSession.isAppLoaded

    override fun showLauncher(onOpen: Callback<(serverURL: String) -> Unit>, onClose: Callback<() -> Unit>?) {
      Launcher.show({ url -> onOpen.callAndForget(url) }, onClose?.let { callback -> { callback.callAndForget() } })
    }

    override fun openAfterRestart(serverURL: String) {
      DevSession.pendingServer = serverURL
    }

    override fun hideLauncher() {
      Launcher.hide()
    }
  }
}
