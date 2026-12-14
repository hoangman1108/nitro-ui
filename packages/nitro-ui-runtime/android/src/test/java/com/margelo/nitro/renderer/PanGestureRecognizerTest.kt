package com.margelo.nitro.renderer

import android.graphics.PointF
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.widget.FrameLayout
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.navigation.ShadowLayoutNode
import kotlin.math.abs
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowLayoutNode::class])
@LooperMode(LooperMode.Mode.PAUSED)
class PanGestureRecognizerTest {
  private val controller = Robolectric.buildActivity(FragmentActivity::class.java)
  private val activity = controller.get()
  private val root = FrameLayout(activity)
  private val states = mutableListOf<GestureRecognizerState>()
  private val translations = mutableListOf<Point>()
  private val fingers = sortedMapOf<Int, PointF>()
  private val down = SystemClock.uptimeMillis()
  private var time = down
  private lateinit var view: HybridView
  private lateinit var pan: HybridPanGestureRecognizer

  @Before fun attachHost() {
    activity.setTheme(com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar)
    controller.setup()
    activity.setContentView(root)
    AndroidHost.attach(activity) {}
    RuntimeResources.setActive(true)
    view = HybridView(ViewState(NitroViewGroup(activity)))
    root.addView(view.nativeState.view)
    view.setFrame(Frame(0.0, 0.0, 400.0, 400.0))
    pan = HybridPanGestureRecognizer.constructor()
    pan.onPan = Callback.native { recognizer: HybridPanGestureRecognizerSpec, target: HybridViewSpec ->
      states += recognizer.state
      translations += recognizer.translation(target)
    }
    view.setGestureRecognizers(arrayOf(pan))
  }

  @After fun detachHost() {
    controller.pause()
    controller.stop()
    controller.destroy()
    AndroidHost.detach(activity, preserve = false)
    RuntimeResources.close()
  }

  private val density get() = view.nativeState.density.toFloat()

  /** Sends one touch event for the current [fingers]; [finger] is the one that lands or lifts. */
  private fun send(action: Int, finger: Int = 0) {
    val ids = fingers.keys.toList()
    val properties = Array(ids.size) { index ->
      MotionEvent.PointerProperties().apply {
        id = ids[index]
        toolType = MotionEvent.TOOL_TYPE_FINGER
      }
    }
    val coordinates = Array(ids.size) { index ->
      MotionEvent.PointerCoords().apply {
        x = fingers.getValue(ids[index]).x * density
        y = fingers.getValue(ids[index]).y * density
        pressure = 1f
        size = 1f
      }
    }
    val pointerAction =
      if (action == MotionEvent.ACTION_POINTER_DOWN || action == MotionEvent.ACTION_POINTER_UP)
        action or (ids.indexOf(finger) shl MotionEvent.ACTION_POINTER_INDEX_SHIFT)
      else action
    time += 16
    val event =
      MotionEvent.obtain(down, time, pointerAction, ids.size, properties, coordinates, 0, 0, 1f, 1f, 0, 0, 0, 0)
    view.nativeState.view.dispatchTouchEvent(event)
    event.recycle()
    shadowOf(Looper.getMainLooper()).idle()
  }

  private fun land(finger: Int, x: Float, y: Float) {
    fingers[finger] = PointF(x, y)
    send(if (fingers.size == 1) MotionEvent.ACTION_DOWN else MotionEvent.ACTION_POINTER_DOWN, finger)
  }

  private fun lift(finger: Int) {
    send(if (fingers.size == 1) MotionEvent.ACTION_UP else MotionEvent.ACTION_POINTER_UP, finger)
    fingers.remove(finger)
  }

  /** Moves every finger by a distance in points, one point per event. */
  private fun moveBy(x: Int, y: Int) {
    val steps = maxOf(abs(x), abs(y))
    repeat(steps) {
      for (point in fingers.values) point.offset(x.toFloat() / steps, y.toFloat() / steps)
      send(MotionEvent.ACTION_MOVE)
    }
  }

  @Test fun aTwoFingerPanBeginsWhenTheSecondFingerLandsAfterTheFirstMoves() {
    pan.minimumNumberOfTouches = 2.0
    land(0, 100f, 100f)
    moveBy(0, 3)
    assertTrue("Expected no pan events with one finger, but got $states", states.isEmpty())
    land(1, 200f, 100f)
    moveBy(0, 60)
    lift(1)
    lift(0)
    assertEquals(GestureRecognizerState.BEGAN, states.first())
    assertEquals(GestureRecognizerState.ENDED, states.last())
  }

  @Test fun theTranslationCarriesOnWhenTheFirstFingerLifts() {
    land(0, 100f, 100f)
    land(1, 300f, 100f)
    moveBy(0, 40)
    val beforeLift = translations.last()
    lift(0)
    moveBy(0, 20)
    lift(1)
    for ((previous, next) in translations.zipWithNext()) {
      val steady = abs(next.x - previous.x) <= 1.0
      assertTrue("Expected a steady translation, but it jumped from $previous to $next", steady)
    }
    assertEquals(beforeLift.y + 20, translations.last().y, 1.0)
    assertEquals(GestureRecognizerState.ENDED, states.last())
  }

  @Test fun theTranslationFollowsTheCenterOfTheFingers() {
    land(0, 100f, 100f)
    land(1, 300f, 100f)
    moveBy(0, 40)
    val began = translations.last()
    repeat(20) {
      fingers.getValue(1).offset(1f, 0f)
      send(MotionEvent.ACTION_MOVE)
    }
    land(2, 200f, 300f)
    moveBy(0, 10)
    lift(2)
    lift(1)
    lift(0)
    assertEquals(began.x + 10, translations.last().x, 1.0)
    assertEquals(began.y + 10, translations.last().y, 1.0)
  }
}
