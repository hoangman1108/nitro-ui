package com.margelo.nitro.dev

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Debug
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Choreographer
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.PopupWindow
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.margelo.nitro.renderer.ActivityAttachment
import com.margelo.nitro.renderer.AndroidHost
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * A card above the app with the main thread's frame rate and the app's memory. React renders on the main thread, so a
 * slow render lowers the frame rate shown here.
 */
internal object PerformanceMonitor : ActivityAttachment, Choreographer.FrameCallback {
  private const val PREFERENCES = "nitro-ui-dev"
  private const val ENABLED_KEY = "performanceMonitor"
  private const val SAMPLE_NANOS = 1_000_000_000L

  private val main = Handler(Looper.getMainLooper())
  // Reading the memory totals takes several milliseconds, so it stays off the thread being measured.
  private val memoryReader by lazy { Executors.newSingleThreadExecutor { task -> Thread(task, "NitroUIDevMemory") } }
  private var popup: PopupWindow? = null
  private var card: PerformanceMonitorView? = null
  private var lifecycleObserver: Pair<Lifecycle, LifecycleEventObserver>? = null
  private var sampling = false
  private var windowStart = 0L
  private var lastFrame = 0L
  private var frames = 0
  private var dropped = 0
  private var minimumFps: Double? = null

  fun isEnabled(context: Context): Boolean = preferences(context).getBoolean(ENABLED_KEY, false)

  fun toggle() {
    val activity = AndroidHost.activity
    val enabled = isEnabled(activity) == false
    preferences(activity).edit().putBoolean(ENABLED_KEY, enabled).apply()
    if (enabled) show(activity) else remove()
  }

  /** Shows the card again after a reload or relaunch if it was on. */
  fun restore() {
    val activity = AndroidHost.activity
    if (isEnabled(activity)) show(activity)
  }

  private fun remove() {
    dismiss()
    minimumFps = null
  }

  private fun show(activity: FragmentActivity) {
    // A reload clears the host's attachments, so register again even while the card is showing.
    AndroidHost.register(this)
    if (popup != null) return
    val decor = activity.window.decorView
    if (decor.windowToken == null) {
      decor.post { if (AndroidHost.activity === activity && isEnabled(activity)) show(activity) }
      return
    }
    val style = DevStyle(activity)
    val card = PerformanceMonitorView(activity, style)
    val popup = PopupWindow(card, ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
    popup.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
    popup.animationStyle = 0
    val top = ViewCompat.getRootWindowInsets(decor)?.getInsets(WindowInsetsCompat.Type.systemBars())?.top ?: 0
    var x = style.px(12f)
    var y = top + style.px(8f)
    card.onDrag = { dx, dy ->
      x = (x - dx).coerceIn(0, max(0, decor.width - card.width))
      y = (y + dy).coerceIn(0, max(0, decor.height - card.height))
      popup.update(x, y, -1, -1)
    }
    popup.showAtLocation(decor, Gravity.TOP or Gravity.RIGHT, x, y)
    this.popup = popup
    this.card = card
    observe(activity)
    if (activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) startSampling()
  }

  private fun dismiss() {
    stopSampling()
    lifecycleObserver?.let { (lifecycle, observer) -> lifecycle.removeObserver(observer) }
    lifecycleObserver = null
    popup?.dismiss()
    popup = null
    card = null
  }

  // Frames stop in the background, so a window open across it would count the whole absence as dropped frames.
  private fun observe(activity: FragmentActivity) {
    val observer = LifecycleEventObserver { _, event ->
      when (event) {
        Lifecycle.Event.ON_RESUME -> startSampling()
        Lifecycle.Event.ON_PAUSE -> stopSampling()
        else -> {}
      }
    }
    activity.lifecycle.addObserver(observer)
    lifecycleObserver = activity.lifecycle to observer
  }

  private fun startSampling() {
    if (sampling) return
    sampling = true
    windowStart = 0L
    Choreographer.getInstance().postFrameCallback(this)
  }

  private fun stopSampling() {
    sampling = false
    Choreographer.getInstance().removeFrameCallback(this)
    frames = 0
    dropped = 0
  }

  /** Counts Choreographer frames each second, as React Native's performance monitor does. */
  override fun doFrame(frameTimeNanos: Long) {
    if (sampling == false) return
    Choreographer.getInstance().postFrameCallback(this)
    if (windowStart == 0L) {
      windowStart = frameTimeNanos
      lastFrame = frameTimeNanos
      return
    }
    val refreshRate = refreshRate(AndroidHost.activity)
    val period = 1_000_000_000.0 / refreshRate
    frames += 1
    dropped += max(0, ((frameTimeNanos - lastFrame) / period).roundToInt() - 1)
    lastFrame = frameTimeNanos
    val elapsed = frameTimeNanos - windowStart
    if (elapsed < SAMPLE_NANOS) return
    val fps = frames * 1_000_000_000.0 / elapsed
    val minimum = minOf(minimumFps ?: fps, fps)
    minimumFps = minimum
    card?.update(fps, minimum, refreshRate.roundToInt(), dropped)
    frames = 0
    dropped = 0
    windowStart = frameTimeNanos
    readMemory()
  }

  private fun readMemory() {
    memoryReader.execute {
      val info = Debug.MemoryInfo()
      Debug.getMemoryInfo(info)
      val megabytes = (info.totalPss / 1024.0).roundToInt()
      main.post { card?.updateMemory(megabytes) }
    }
  }

  private fun refreshRate(activity: Activity): Float {
    val rate = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      activity.display?.refreshRate
    } else {
      @Suppress("DEPRECATION")
      activity.windowManager.defaultDisplay.refreshRate
    }
    return rate?.takeIf { it > 0f } ?: 60f
  }

  private fun preferences(context: Context) = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

  override fun onActivityAttached(activity: FragmentActivity) {
    if (isEnabled(activity)) show(activity)
  }

  override fun onActivityDetached() = dismiss()
}

/** The draggable card that shows the latest sample. */
@SuppressLint("ViewConstructor")
private class PerformanceMonitorView(context: Context, private val style: DevStyle) : LinearLayout(context) {
  private val fpsLabel = TextView(context)
  private val detailLabel = TextView(context)
  private val memoryLabel = TextView(context)
  private val graph = FrameGraphView(context, style)
  private var lastX = 0f
  private var lastY = 0f
  var onDrag: ((Int, Int) -> Unit)? = null

  init {
    orientation = VERTICAL
    background = style.rounded(Color.argb(191, 0, 0, 0), 12f)
    setPadding(style.px(10f), style.px(8f), style.px(10f), style.px(8f))
    contentDescription = "Performance monitor"
    fpsLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
    fpsLabel.typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    fpsLabel.fontFeatureSettings = "tnum"
    fpsLabel.setTextColor(Color.WHITE)
    fpsLabel.includeFontPadding = false
    fpsLabel.minWidth = style.px(64f)
    fpsLabel.text = "– FPS"
    for (label in listOf(detailLabel, memoryLabel)) {
      label.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
      label.fontFeatureSettings = "tnum"
      label.setTextColor(Color.argb(179, 255, 255, 255))
      label.includeFontPadding = false
    }
    detailLabel.text = "Measuring…"
    memoryLabel.text = "RAM –"

    val header = LinearLayout(context)
    header.orientation = HORIZONTAL
    header.gravity = Gravity.CENTER_VERTICAL
    header.addView(fpsLabel)
    val graphParams = LayoutParams(style.px(56f), style.px(20f))
    graphParams.marginStart = style.px(8f)
    header.addView(graph, graphParams)
    addView(header)
    for (label in listOf(detailLabel, memoryLabel)) {
      val params = LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)
      params.topMargin = style.px(3f)
      addView(label, params)
    }
  }

  fun update(fps: Double, minimumFps: Double, refreshRate: Int, dropped: Int) {
    val fraction = fps / refreshRate
    val color = when {
      fraction >= 0.9 -> GREEN
      fraction >= 0.5 -> YELLOW
      else -> RED
    }
    fpsLabel.text = "${fps.roundToInt()} FPS"
    fpsLabel.setTextColor(color)
    detailLabel.text = "min ${minimumFps.roundToInt()} · $dropped dropped · $refreshRate Hz"
    graph.append(fraction, color)
    describe()
  }

  fun updateMemory(megabytes: Int) {
    memoryLabel.text = "RAM $megabytes MB"
    describe()
  }

  private fun describe() {
    contentDescription = "Performance monitor, ${fpsLabel.text}, ${detailLabel.text}, ${memoryLabel.text}"
  }

  // The card is always dark, so it uses the dark variants of the system colors.
  private companion object {
    val GREEN = Color.rgb(48, 209, 88)
    val YELLOW = Color.rgb(255, 214, 10)
    val RED = Color.rgb(255, 69, 58)
  }

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        lastX = event.rawX
        lastY = event.rawY
      }
      MotionEvent.ACTION_MOVE -> {
        onDrag?.invoke((event.rawX - lastX).roundToInt(), (event.rawY - lastY).roundToInt())
        lastX = event.rawX
        lastY = event.rawY
      }
    }
    return true
  }
}

/** Bars for the last samples, each as tall as its share of the refresh rate. */
@SuppressLint("ViewConstructor")
private class FrameGraphView(context: Context, style: DevStyle) : View(context) {
  private val capacity = 28
  private val fractions = ArrayDeque<Double>()
  private val colors = ArrayDeque<Int>()
  private val paint = Paint()

  init {
    background = style.rounded(Color.argb(20, 255, 255, 255), 3f)
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
  }

  fun append(fraction: Double, color: Int) {
    fractions.addLast(fraction.coerceIn(0.0, 1.0))
    colors.addLast(color)
    while (fractions.size > capacity) {
      fractions.removeFirst()
      colors.removeFirst()
    }
    invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    val barWidth = width.toFloat() / capacity
    val offset = capacity - fractions.size
    for (index in fractions.indices) {
      val barHeight = max(1f, height * fractions[index].toFloat())
      val left = (offset + index) * barWidth
      paint.color = colors[index]
      canvas.drawRect(left, height - barHeight, left + max(1f, barWidth - 1f), height.toFloat(), paint)
    }
  }
}
