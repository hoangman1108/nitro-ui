package com.margelo.nitroui.example

import android.app.Instrumentation
import android.content.BroadcastReceiver
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.drawable.BitmapDrawable
import android.net.Uri
import android.os.Build
import android.os.Debug
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.util.Base64
import android.view.Choreographer
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.inputmethod.EditorInfo
import android.view.inspector.WindowInspector
import android.widget.EditText
import android.widget.ImageView
import android.widget.ScrollView
import android.widget.TextView
import com.callstack.performanceanalytics.CallstackPerformanceAnalytics
import com.callstack.performanceanalytics.ThreadBenchmark
import com.margelo.nitroui.runtime.NitroActivity
import java.util.UUID
import kotlin.coroutines.Continuation
import kotlin.coroutines.EmptyCoroutineContext
import kotlin.coroutines.resume
import kotlin.coroutines.startCoroutine
import kotlin.coroutines.suspendCoroutine
import kotlin.math.abs
import kotlin.math.min
import org.json.JSONObject

/** Drives a mounted Nitro view on the Android main looper: one native edit, move or link per vsync, or one tap per round of photos. */
class BenchmarkInteraction : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val pending = goAsync()
    val work = suspend {
      val action = intent.getStringExtra("scenario") ?: error("Missing interaction name")
      measure(context, action)
    }
    work.startCoroutine(object : Continuation<JSONObject> {
      override val context = EmptyCoroutineContext
      override fun resumeWith(result: Result<JSONObject>) {
        try {
          val error = result.exceptionOrNull()
          val message = if (error == null) result.getOrThrow().toString() else error.toString()
          pending.resultCode = if (error == null) 0 else 1
          pending.resultData = Base64.encodeToString(message.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
        } finally {
          pending.finish()
        }
      }
    })
  }
}

private suspend fun measure(context: Context, action: String): JSONObject {
  check(Build.VERSION.SDK_INT >= 31) { "Frame deadline benchmarks require Android 12 or newer" }
  val root = WindowInspector.getGlobalWindowViews().single { it.hasWindowFocus() }
  val deadline = SystemClock.uptimeMillis() + 8_000
  nextFrame(deadline)
  val scope = UUID.randomUUID().toString()
  val gesture = when (action) {
    "text-input" -> textEdits(root, deadline, selfSizing = false)
    "self-sizing-input" -> textEdits(root, deadline, selfSizing = true)
    // A pan that recognizes simultaneously with scrolling takes the same drag as a plain scroll.
    "scroll", "pan-with-scroll" -> scrollDrag(root)
    "pan-in-scroll" -> panDrag(root)
    "images", "hardware-images" -> photoRounds(root, deadline)
    "links" -> linkDeliveries(root)
    else -> error("Unknown interaction")
  }
  val window: ThreadBenchmark.Result
  CallstackPerformanceAnalytics.markFrameScope(action, "active", "", scope)
  try {
    nextFrame(deadline)
    window = ThreadBenchmark(action).use { benchmark ->
      for (frame in 0 until gesture.steps) {
        gesture.step(frame)
        nextFrame(deadline)
      }
      benchmark.end()
    }
  } finally {
    CallstackPerformanceAnalytics.markFrameScope(action, "finished", "", scope)
  }
  gesture.verify()
  // A later frame on this same window is a delivery barrier for the SDK's asynchronous listener.
  root.postInvalidateOnAnimation()
  var frames = scopedFrames(context, scope)
  while (frames == null) {
    nextFrame(deadline)
    frames = scopedFrames(context, scope)
  }
  return JSONObject().apply {
    put("window", window.toJson())
    put("frames", frames)
    put("readings", gesture.readings())
  }
}

private suspend fun nextFrame(deadline: Long) {
  check(SystemClock.uptimeMillis() < deadline) { "Timed out waiting for the interaction or SDK frame delivery" }
  suspendCoroutine<Unit> { continuation ->
    Choreographer.getInstance().postFrameCallback { continuation.resume(Unit) }
  }
}

/** Runs [block] as its own main looper message, the way the platform delivers an IME edit, and resumes after it. */
private suspend fun betweenFrames(looper: Handler, block: () -> Unit) {
  suspendCoroutine<Unit> { continuation ->
    looper.post { continuation.resumeWith(runCatching(block)) }
  }
}

private class Gesture(
  val steps: Int,
  val step: suspend (Int) -> Unit,
  val verify: () -> Unit,
  val readings: () -> JSONObject = { JSONObject() },
)

private fun touch(root: View, downAt: Long, at: Long, action: Int, x: Float, y: Float, unhandled: String) {
  val event = MotionEvent.obtain(downAt, at, action, x, y, 0)
  try {
    event.source = InputDevice.SOURCE_TOUCHSCREEN
    check(root.dispatchTouchEvent(event)) { unhandled }
  } finally {
    event.recycle()
  }
}

/**
 * Types into the mounted TextInput. The self-sizing screen keeps the text as typed and takes the editor's width from it.
 * Its edits arrive the way an IME's do, as main looper messages between frames, so the layout pass the editor asks
 * for runs in the frame that draws the edit.
 */
private fun textEdits(root: View, deadline: Long, selfSizing: Boolean): Gesture {
  val editor = root.descendants().filterIsInstance<EditText>().single()
  check(editor.requestFocus()) { "The mounted TextInput could not take focus" }
  val connection = editor.onCreateInputConnection(EditorInfo()) ?: error("Missing TextInput input connection")
  val input = "sphinxofblackquartzjudgemyvow"
  val emptyWidth = editor.width
  val looper = Handler(Looper.getMainLooper())
  // The text length and the editor's width, in pairs, for each frame that is about to draw.
  val drawn = IntArray(256)
  var drawnCount = 0
  val recordFrame = ViewTreeObserver.OnPreDrawListener {
    if (drawnCount < drawn.size) {
      drawn[drawnCount] = editor.length()
      drawn[drawnCount + 1] = editor.width
      drawnCount += 2
    }
    true
  }
  if (selfSizing) editor.viewTreeObserver.addOnPreDrawListener(recordFrame)
  return Gesture(input.length, { index ->
    val edit = { check(connection.commitText(input[index].toString(), 1)) { "Native IME edit failed" } }
    if (selfSizing) {
      betweenFrames(looper, edit)
      // The next frame draws the last edit. Its measure and draw belong in the window like every other edit's.
      if (index == input.lastIndex) nextFrame(deadline)
    } else {
      edit()
    }
  }, {
    connection.closeConnection()
    if (selfSizing) {
      editor.viewTreeObserver.removeOnPreDrawListener(recordFrame)
      check(editor.text.toString() == input) { "The native editor did not apply every edit" }
      var length = 0
      var width = emptyWidth
      for (at in 0 until drawnCount step 2) {
        if (drawn[at] > length) {
          check(drawn[at + 1] > width) { "A frame drew new text at the native editor's old width" }
        }
        length = drawn[at]
        width = drawn[at + 1]
      }
      check(length == input.length) { "No frame drew the last edit" }
    } else {
      check(editor.text.toString() == input.uppercase(java.util.Locale.ROOT)) { "The native editor did not apply every transformed edit" }
    }
  })
}

private fun scrollDrag(root: View): Gesture {
  val scroll = root.descendants().filterIsInstance<ScrollView>().single()
  val viewport = scroll.height
  check(viewport > 0 && scroll.canScrollVertically(1)) { "The mounted ScrollView has no scrollable content" }
  val location = IntArray(2)
  scroll.getLocationInWindow(location)
  val x = location[0] + scroll.width * 0.5f
  val initialY = scroll.scrollY
  var downAt = 0L
  val moves = 48
  return Gesture(moves + 2, { frame ->
    val action = when (frame) {
      0 -> MotionEvent.ACTION_DOWN
      moves + 1 -> MotionEvent.ACTION_UP
      else -> MotionEvent.ACTION_MOVE
    }
    val now = SystemClock.uptimeMillis()
    if (frame == 0) downAt = now
    val fraction = minOf(frame, moves).toFloat() / moves
    val y = location[1] + viewport * (0.8f - 0.6f * fraction)
    touch(root, downAt, now, action, x, y, "The app did not handle the scroll gesture")
  }, {
    check(scroll.scrollY - initialY > viewport / 4) { "The scroll gesture did not move the native viewport" }
  })
}

/** Drags sideways across a pan in the scroll view's content. Every move goes to the pan, and the scroll view stays. */
private fun panDrag(root: View): Gesture {
  val scroll = root.descendants().filterIsInstance<ScrollView>().single()
  check(scroll.height > 0 && scroll.canScrollVertically(1)) { "The mounted ScrollView has no scrollable content" }
  val location = IntArray(2)
  scroll.getLocationInWindow(location)
  val y = location[1] + scroll.height * 0.5f
  val initialY = scroll.scrollY
  var downAt = 0L
  val moves = 48
  return Gesture(moves + 2, { frame ->
    val action = when (frame) {
      0 -> MotionEvent.ACTION_DOWN
      moves + 1 -> MotionEvent.ACTION_UP
      else -> MotionEvent.ACTION_MOVE
    }
    val now = SystemClock.uptimeMillis()
    if (frame == 0) downAt = now
    val fraction = minOf(frame, moves).toFloat() / moves
    val x = location[0] + scroll.width * (0.8f - 0.6f * fraction)
    touch(root, downAt, now, action, x, y, "The app did not handle the pan gesture")
  }, {
    check(scroll.scrollY == initialY) { "The pan gesture scrolled the native viewport" }
  })
}

// Keep both in step with scenarios/images.tsx.
private const val PHOTO_ROUNDS = 6
private const val PHOTOS_PER_ROUND = 6
private const val PHOTO_WIDTH = 1200
private const val PHOTO_HEIGHT = 1500

/** Taps to mount each round of photos and waits for the frame that draws all of them. */
private fun photoRounds(root: View, deadline: Long): Gesture {
  val existing = root.descendants().filterIsInstance<ImageView>().toSet()
  var shown = emptyList<ImageView>()
  var cpuStartMs = 0L
  var cpuMs = 0L
  return Gesture(PHOTO_ROUNDS, { round ->
    if (round == 0) cpuStartMs = Process.getElapsedCpuTime()
    val now = SystemClock.uptimeMillis()
    val x = root.width * 0.5f
    val y = root.height * 0.5f
    touch(root, now, now, MotionEvent.ACTION_DOWN, x, y, "The app did not handle the tap")
    touch(root, now, now, MotionEvent.ACTION_UP, x, y, "The app did not handle the tap")
    // One commit replaces the previous round's views with the next ones.
    val previous = shown
    do {
      nextFrame(deadline)
      val mounted = root.descendants().filterIsInstance<ImageView>()
      shown = mounted.filter { it.isShown && it !in existing && it !in previous }.toList()
    } while (shown.size != PHOTOS_PER_ROUND || shown.any { it.drawable == null })
    frameCommitted(root, deadline)
    // Decoding runs on worker threads and texture uploads on the render thread, so count the whole process.
    if (round == PHOTO_ROUNDS - 1) cpuMs = Process.getElapsedCpuTime() - cpuStartMs
  }, {
    for (view in shown) {
      val bitmap = (view.drawable as? BitmapDrawable)?.bitmap ?: error("An image view does not draw a decoded bitmap")
      // The photo and its view share one aspect ratio, so a view-sized decode has the size of the smaller one.
      val width = min(view.width, PHOTO_WIDTH)
      val height = min(view.height, PHOTO_HEIGHT)
      check(view.width > 0 && abs(bitmap.width - width) <= 2 && abs(bitmap.height - height) <= 2) {
        "Expected a ${width}x$height decode, got ${bitmap.width}x${bitmap.height}"
      }
    }
  }, {
    // Free the photos an earlier scenario left unreferenced, so the readings cover this one's.
    Runtime.getRuntime().gc()
    System.runFinalization()
    val memory = Debug.MemoryInfo()
    Debug.getMemoryInfo(memory)
    JSONObject().apply {
      put("processCpuMs", cpuMs)
      put("hardwareBitmaps", shown.count { (it.drawable as BitmapDrawable).bitmap.config == Bitmap.Config.HARDWARE })
      // Every round's decoded photo is still held by its loader here. With hardware bitmaps, so are the heap bitmaps
      // the last decodes passed through, which are released half a second later.
      put("pssBytes", memory.totalPss * 1024L)
      put("nativeHeapBytes", memory.getMemoryStat("summary.native-heap").toLong() * 1024)
      put("graphicsBytes", memory.getMemoryStat("summary.graphics").toLong() * 1024)
    }
  })
}

// Keep in step with scenarios/links.tsx.
private const val LINKS = 24

/** Delivers one link per frame through the Activity that owns the scene. */
private fun linkDeliveries(root: View): Gesture {
  var context = root.findViewById<View>(android.R.id.content).context
  while (context !is NitroActivity) context = (context as ContextWrapper).baseContext
  val activity = context
  val instrumentation = Instrumentation()
  val last = "nitroui-example://items/$LINKS"
  return Gesture(LINKS, { index ->
    val url = Uri.parse("nitroui-example://items/${index + 1}")
    val intent = Intent(Intent.ACTION_VIEW, url)
    instrumentation.callActivityOnNewIntent(activity, intent)
  }, {
    check(root.descendants().filterIsInstance<TextView>().any { it.text.toString() == last }) { "The screen does not show the last link" }
  })
}

/** Resumes after the render thread has drawn a frame with the view tree's current content. */
private suspend fun frameCommitted(root: View, deadline: Long) {
  check(SystemClock.uptimeMillis() < deadline) { "Timed out waiting for the photos to draw" }
  suspendCoroutine<Unit> { continuation ->
    root.viewTreeObserver.registerFrameCommitCallback { continuation.resume(Unit) }
    root.invalidate()
  }
}

private fun View.descendants(): Sequence<View> = sequence {
  yield(this@descendants)
  if (this@descendants is ViewGroup) {
    for (index in 0 until childCount) yieldAll(getChildAt(index).descendants())
  }
}

private fun ThreadBenchmark.Result.toJson() = JSONObject().apply {
  put("name", name)
  put("threadId", threadId)
  put("elapsedMs", elapsedMs)
  put("threadCpuMs", threadCpuMs)
  put("countersAvailable", countersAvailable)
  put("instructions", instructions)
  put("cycles", cycles)
  put("timeEnabledNs", timeEnabledNs)
  put("timeRunningNs", timeRunningNs)
  put("counterErrno", counterErrno)
}

private fun scopedFrames(context: Context, scope: String): JSONObject? {
  val files = CallstackPerformanceAnalytics.readStoredPayloadFilesForDebug(context)
  val session = files.current.singleOrNull() ?: return null
  val samples = JSONObject(session.content).getJSONArray("samples")
  var ended = false
  var total = 0L
  var janky = 0L
  var dropped = 0L
  var time = 0.0
  var overrun = 0.0
  for (index in 0 until samples.length()) {
    val sample = samples.getJSONObject(index)
    if (sample.getString("type") != "frames") continue
    val dimensions = sample.getJSONObject("dimensions")
    if (dimensions.optString("transitionId") != scope) continue
    val metrics = sample.getJSONObject("metrics")
    if (dimensions.getString("phase") == "finished") {
      if (metrics.getLong("totalFrameCount") > 0) ended = true
      continue
    }
    check(dimensions.getString("frameTimingSource") == "androidDeadline")
    total += metrics.getLong("totalFrameCount")
    janky += metrics.getLong("jankFrameCount")
    dropped += metrics.getLong("droppedFrameReportCount")
    time += metrics.getDouble("totalFrameTimeMs")
    overrun += metrics.getDouble("frameDeadlineOverrunMs")
  }
  if (!ended) return null
  check(total > 0) { "The SDK reported no frames within the interaction" }
  return JSONObject().apply {
    put("totalFrames", total)
    put("jankyFrames", janky)
    put("droppedReports", dropped)
    put("totalFrameTimeMs", time)
    put("deadlineOverrunMs", overrun)
  }
}
