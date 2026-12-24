package com.margelo.nitroui.runtime

import com.margelo.nitro.core.ErrorSource
import com.margelo.nitro.core.UncaughtErrorReporter
import com.margelo.nitro.renderer.ShadowGlobalErrorHandler
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowGlobalErrorHandler::class])
class UncaughtErrorReporterTest {
  @After fun reset() {
    UncaughtErrorReporter.observer = null
    ShadowGlobalErrorHandler.errors.clear()
  }

  @Test fun reportsCallbacksBeforeLoggingAndKeepsAssetFailuresOutOfTheObserver() {
    ShadowGlobalErrorHandler.errors.clear()
    val reported = mutableListOf<String>()
    UncaughtErrorReporter.observer = { _, message ->
      assertEquals(0, ShadowGlobalErrorHandler.errors.size)
      reported.add(message)
    }
    val failure = IllegalStateException("timer failed")
    val missing = IllegalStateException("image unavailable")
    UncaughtErrorReporter.report(ErrorSource.TIMER, failure)
    UncaughtErrorReporter.reportAssetFailure(missing)
    assertEquals(listOf("timer failed"), reported)
    assertEquals(listOf(failure, missing), ShadowGlobalErrorHandler.errors)
  }

  @Test fun aThrowingObserverDoesNotInterruptDispatchOrHideTheOriginalFailure() {
    val failure = IllegalStateException("frame failed")
    UncaughtErrorReporter.observer = { _, _ -> error("observer failed") }
    UncaughtErrorReporter.report(ErrorSource.ANIMATION_FRAME, failure)
    UncaughtErrorReporter.onNativeError("JSCallback", "native report")
    assertEquals(listOf(failure), ShadowGlobalErrorHandler.errors)
  }

  @Test fun kotlinReportsUseTheSameSourceNamesAsNativeReports() {
    val sources = mutableListOf<String>()
    UncaughtErrorReporter.observer = { source, _ -> sources.add(source) }
    val failure = IllegalStateException("callback failed")
    for (source in ErrorSource.entries) UncaughtErrorReporter.report(source, failure)
    val expected = listOf("JSCallback", "NativeCallback", "Microtask", "Timer", "AnimationFrame", "UICallback")
    assertEquals(expected, sources)
  }

  @Test fun nativeEntryPointHasAStableStaticNameAndAcceptsWorkerThreadReports() {
    val type = UncaughtErrorReporter::class.java
    val method = type.getMethod("onNativeError", String::class.java, String::class.java)
    val reported = mutableListOf<String>()
    UncaughtErrorReporter.observer = { source, message -> reported.add("$source $message") }
    val worker = Thread { method.invoke(null, "Microtask", "rejected") }
    worker.start()
    worker.join()
    assertEquals(listOf("Microtask rejected"), reported)
  }
}
