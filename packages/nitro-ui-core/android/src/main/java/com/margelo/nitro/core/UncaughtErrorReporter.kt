package com.margelo.nitro.core

import androidx.annotation.Keep

@Keep
object UncaughtErrorReporter {
  @Volatile internal var observer: ((String, String) -> Unit)? = null

  // JNI calls this entry point for C++ errors. Keep the public JVM name stable.
  @JvmStatic
  @Keep
  fun onNativeError(source: String, message: String) {
    notifyObserver(source, message)
  }

  private fun notifyObserver(source: String, message: String) {
    try {
      observer?.invoke(source, message)
    } catch (_: Throwable) {
      // An observer failure must not interrupt the dispatcher or hide the original error.
    }
  }

  internal fun report(source: ErrorSource, error: Throwable) {
    if (observer != null) {
      // Match the source names used by the C++ reporter on both platforms.
      val name = when (source) {
        ErrorSource.JS_CALLBACK -> "JSCallback"
        ErrorSource.NATIVE_CALLBACK -> "NativeCallback"
        ErrorSource.MICROTASK -> "Microtask"
        ErrorSource.TIMER -> "Timer"
        ErrorSource.ANIMATION_FRAME -> "AnimationFrame"
        ErrorSource.UI_CALLBACK -> "UICallback"
      }
      val message = error.message ?: error.toString()
      notifyObserver(name, message)
    }
    GlobalErrorHandler.reportError(source, error)
  }

  /** Asset requests can fail independently of application code, e.g. while offline. */
  internal fun reportAssetFailure(error: Throwable) {
    GlobalErrorHandler.reportError(ErrorSource.UI_CALLBACK, error)
  }
}
