package com.margelo.nitro.dev

import android.content.Context
import android.util.Log
import com.margelo.nitroui.runtime.StoredBundle
import java.util.concurrent.Executors

internal const val LOG_TAG = "NitroUIDev"

/** Owns the selected Debug server across reloads. */
object DevSession {
  val downloads = Executors.newSingleThreadExecutor()
  internal var pendingServer: String? = null
  internal var serverURL: String? = null
  internal var bundleID: String? = null
  internal var isOffline = false
  internal var isAppLoaded = false
  private var loader: DevBundleLoader? = null

  /** Opens a server from the launcher, which may pick one without showing its list. Debug startup calls it first. */
  fun showLauncher(context: Context, onOpen: (String) -> Unit) {
    if (loader == null) loader = DevBundleLoader(context.applicationContext)
    Launcher.show(onOpen, null)
  }

  fun hideLauncher() {
    Launcher.hide()
  }

  /** Loads the server's scripts. Call it off the main thread. */
  fun load(serverURL: String): DevBundleLoad = requireLoader().load(serverURL)

  internal fun storedBundles(): List<StoredBundle> = requireLoader().storedBundles()

  /** Call it before running the dev client, which reads the selected server and bundle. */
  fun prepare(load: DevBundleLoad) {
    serverURL = load.serverURL
    bundleID = load.bundleID
    isOffline = load.isOffline
    isAppLoaded = false
  }

  fun markAppLoaded() {
    isAppLoaded = true
    Launcher.markAppLoaded()
  }

  /** Keeps the scripts the app ran, so the next cold start can skip the download or run offline. */
  fun save(load: DevBundleLoad.Ready) {
    // A test run's server is the harness's own, so its bundle stays out of the saved list.
    if (load.serverURL == Launcher.testServerURL) return
    downloads.execute {
      runCatching { requireLoader().save(load) }
        .onFailure { error -> Log.w(LOG_TAG, "Could not save the Debug bundle.", error) }
    }
  }

  private fun requireLoader(): DevBundleLoader = checkNotNull(loader) { "Show the launcher before loading a bundle." }
}
