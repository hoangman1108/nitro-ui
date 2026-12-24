package com.margelo.nitroui.example

import android.app.ActivityManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.BitmapDrawable
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.view.inspector.WindowInspector
import android.widget.ImageView
import android.widget.ScrollView
import com.callstack.performanceanalytics.CallstackPerformanceAnalytics
import java.io.File
import kotlin.math.roundToInt

class BenchmarkSnapshot : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.getBooleanExtra("ota-memory", false)) {
      val manager = context.getSystemService(ActivityManager::class.java)
      val status = File("/proc/self/status").readLines()
      fun kib(key: String) = status.first { it.startsWith("$key:") }.substringAfter(':').trim().substringBefore(' ').toLong()
      val pid = android.os.Process.myPid()
      resultData = "$pid ${kib("VmRSS")} ${kib("VmHWM")} ${manager.isLowRamDevice}"
      return
    }
    val imageColor = intent.getStringExtra("image-cache-color")
    if (imageColor != null) {
      val color = when (imageColor) {
        "red" -> Color.RED
        "blue" -> Color.BLUE
        else -> error("Unknown image fixture color: $imageColor")
      }
      val count = intent.getIntExtra("image-cache-count", 0)
      if (visibleImagesMatch(color, count)) resultData = "ready"
      return
    }
    val contentHeight = intent.getIntExtra("scroll-content-height", 0)
    if (contentHeight > 0) {
      if (scrollContentMatches(contentHeight)) resultData = "ready"
      return
    }

    // Avoid serializing the session on the UI thread during a measured draw.
    val paintCount = intent.getIntExtra("paint-count", 0)
    if (BenchmarkPaintActivity.completedPaintActivities < paintCount) return
    val files = CallstackPerformanceAnalytics.readStoredPayloadFilesForDebug(context)
    val session = files.current.singleOrNull() ?: return
    val bytes = session.content.toByteArray(Charsets.UTF_8)
    resultData = Base64.encodeToString(bytes, Base64.NO_WRAP)
  }

  private fun visibleImagesMatch(color: Int, expectedCount: Int): Boolean {
    val windows = WindowInspector.getGlobalWindowViews()
    val root = windows.singleOrNull { it.hasWindowFocus() } ?: return false
    var count = 0
    fun matches(view: View): Boolean {
      if (!view.isShown) return true
      if (view is ImageView) {
        count += 1
        val drawable = view.drawable as? BitmapDrawable ?: return false
        val bitmap = drawable.bitmap
        val pixel = bitmap.getPixel(0, 0)
        if (pixel != color) return false
      }
      if (view is ViewGroup) {
        for (index in 0 until view.childCount) {
          val child = view.getChildAt(index)
          if (!matches(child)) return false
        }
      }
      return true
    }
    return matches(root) && count == expectedCount
  }

  /** Whether the one visible scroll view scrolls over content of this height, in density-independent pixels. */
  private fun scrollContentMatches(expectedHeight: Int): Boolean {
    val windows = WindowInspector.getGlobalWindowViews()
    val root = windows.singleOrNull { it.hasWindowFocus() } ?: return false
    val scrollViews = ArrayList<ScrollView>()
    fun collect(view: View) {
      if (!view.isShown) return
      if (view is ScrollView) scrollViews.add(view)
      if (view is ViewGroup) {
        for (index in 0 until view.childCount) {
          val child = view.getChildAt(index)
          collect(child)
        }
      }
    }
    collect(root)
    val scroll = scrollViews.singleOrNull() ?: return false
    // A ScrollView takes its scroll range from the height its only child was laid out with.
    val content = scroll.getChildAt(0) ?: return false
    val density = scroll.resources.displayMetrics.density
    return content.height == (expectedHeight * density).roundToInt()
  }
}
