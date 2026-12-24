package com.margelo.nitro.core

/** Native UI events already run on the JS Looper; no dispatcher round trip is needed. */
internal fun Callback<() -> Unit>.callOnUI(source: ErrorSource = ErrorSource.NATIVE_CALLBACK) {
  RuntimeResources.whenActive {
    try {
      callSync()
    } catch (error: Throwable) {
      UncaughtErrorReporter.report(source, error)
    }
  }
}

internal fun <T> Callback<(T) -> Unit>.callOnUI(value: T, source: ErrorSource = ErrorSource.NATIVE_CALLBACK) {
  RuntimeResources.whenActive {
    try {
      callSync(value)
    } catch (error: Throwable) {
      UncaughtErrorReporter.report(source, error)
    }
  }
}

internal fun <T, U> Callback<(T, U) -> Unit>.callOnUI(first: T, second: U) {
  RuntimeResources.whenActive {
    try {
      callSync(first, second)
    } catch (error: Throwable) {
      UncaughtErrorReporter.report(ErrorSource.NATIVE_CALLBACK, error)
    }
  }
}
