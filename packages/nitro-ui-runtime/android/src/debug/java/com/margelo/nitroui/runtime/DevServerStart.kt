package com.margelo.nitroui.runtime

import android.os.Handler
import android.os.Looper
import com.facebook.jni.CppException
import com.margelo.nitro.dev.DevBundleLoad
import com.margelo.nitro.dev.DevErrors
import com.margelo.nitro.dev.DevSession

/** Loads Debug JavaScript from the dev server. Release builds compile an empty copy, so they contain no dev tools. */
internal object DevServerStart {
  private val main = Handler(Looper.getMainLooper())
  // The Activity the running download reports to. A recreated Activity takes over from the destroyed one.
  private var waiting: NitroActivity? = null
  // A download that finished while its Activity was being recreated.
  private var finished: Result<DevBundleLoad>? = null

  /** Whether a bundle is downloading. Until the app has a window, anything else means the launcher or an error is on screen. */
  val isLoading: Boolean get() = waiting != null

  fun start(activity: NitroActivity) {
    val result = finished
    if (result != null) {
      finished = null
      activity.session.close()
      return open(activity, result)
    }
    if (waiting != null) waiting = activity
    else DevSession.showLauncher(activity) { serverURL -> load(activity, serverURL) }
    // A reload's server opens right away, so the old runtime closes while the new scripts download.
    activity.session.close()
  }

  private fun load(activity: NitroActivity, serverURL: String) {
    waiting = activity
    DevSession.hideLauncher()
    DevSession.downloads.execute {
      val result = runCatching { DevSession.load(serverURL) }
      main.post {
        val current = checkNotNull(waiting)
        waiting = null
        if (current.isDestroyed) finished = result else open(current, result)
      }
    }
  }

  private fun open(activity: NitroActivity, result: Result<DevBundleLoad>) {
    result.fold({ load -> runScripts(activity, load) }) { error ->
      // The launcher opens first so the error sheet shows on top of it.
      start(activity)
      DevErrors.showLoadError(error.toString(), "Dev Server Error")
    }
  }

  private fun runScripts(activity: NitroActivity, load: DevBundleLoad) {
    val runtime = JSRuntime(activity)
    activity.session.runtime = runtime
    DevSession.prepare(load)
    try {
      runtime.evaluateFile(load.client.absolutePath, "${load.serverURL}/client.js")
    } catch (error: CppException) {
      // The failed runtime has to close on the main thread, not when the garbage collector frees it.
      activity.session.close()
      // The launcher opens first so the error sheet shows on top of it.
      start(activity)
      DevErrors.showLoadError(checkNotNull(error.message), "Dev Client Error")
      return
    }
    when (load) {
      is DevBundleLoad.BuildError -> DevErrors.showBuildError(load.message, load.title)
      is DevBundleLoad.Ready -> runApp(activity, runtime, load)
    }
  }

  private fun runApp(activity: NitroActivity, runtime: JSRuntime, load: DevBundleLoad.Ready) {
    try {
      runtime.evaluateFile(load.app.absolutePath, "${load.serverURL}/app.js")
    } catch (error: CppException) {
      // The dev client stays connected and reloads once the app is fixed.
      DevErrors.show(checkNotNull(error.message), "Bundle Error")
      return
    }
    DevSession.markAppLoaded()
    val window = activity.session.createWindow()
    window.makeKeyAndVisible()
    DevSession.save(load)
  }
}
