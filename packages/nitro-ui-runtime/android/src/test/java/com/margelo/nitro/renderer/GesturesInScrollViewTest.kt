package com.margelo.nitro.renderer

import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.widget.FrameLayout
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.navigation.ShadowLayoutNode
import java.time.Duration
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

// A screen with a container, a vertical scroll view in it, and a handle with gestures in the scroll view's content.
// The frames come from the test instead of the native layout engine.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowLayoutNode::class])
@LooperMode(LooperMode.Mode.PAUSED)
class GesturesInScrollViewTest {
  private val controller = Robolectric.buildActivity(FragmentActivity::class.java)
  private val activity = controller.get()
  private val root = FrameLayout(activity)
  private val viewport = 300.0
  private val handleTop = 100.0
  private val handleSize = 100.0
  private val drag = 120f
  private val offsets = mutableListOf<Point>()
  private val panStates = mutableListOf<GestureRecognizerState>()
  private var taps = 0
  private lateinit var screen: HybridContainerViewSpec
  private lateinit var scrollView: HybridScrollView
  private lateinit var handle: HybridContainerViewSpec

  @Before fun attachHost() {
    activity.setTheme(com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar)
    controller.setup()
    activity.setContentView(root)
    AndroidHost.attach(activity) {}
    RuntimeResources.setActive(true)
    screen = HybridApplication.createView()
    scrollView = HybridScrollView.constructor()
    val content = HybridScrollViewContent.constructor()
    handle = HybridApplication.createView()
    screen.appendChild(scrollView)
    scrollView.appendChild(content)
    content.appendChild(handle)
    root.addView(ViewState.of(screen).view)
    screen.setFrame(Frame(0.0, 0.0, viewport, viewport))
    content.setFrame(Frame(0.0, 0.0, viewport, viewport * 3))
    scrollView.setFrame(Frame(0.0, 0.0, viewport, viewport))
    handle.setFrame(Frame(0.0, handleTop, handleSize, handleSize))
    scrollView.setOnScroll(Callback.native { event: ScrollEvent -> offsets += event.contentOffset })
  }

  @After fun detachHost() {
    controller.pause()
    controller.stop()
    controller.destroy()
    AndroidHost.detach(activity, preserve = false)
    RuntimeResources.close()
  }

  private fun addPan(shouldBegin: Boolean = true): HybridPanGestureRecognizer {
    val pan = HybridPanGestureRecognizer()
    pan.onPan =
      Callback.native { recognizer: HybridPanGestureRecognizerSpec, _: HybridViewSpec ->
        panStates += recognizer.state
      }
    pan.gestureRecognizerShouldBegin =
      Callback.native { _: HybridPanGestureRecognizerSpec, _: HybridViewSpec -> shouldBegin }
    handle.setGestureRecognizers(arrayOf(pan))
    return pan
  }

  private fun addTap() {
    val tap = HybridTapGestureRecognizer()
    tap.onTap = Callback.native { _: HybridTapGestureRecognizerSpec, _: HybridViewSpec -> taps++ }
    handle.setGestureRecognizers(arrayOf(tap))
  }

  /** Drags a finger by a distance in points, from a point in the window's coordinates. */
  private fun dragBy(x: Float, y: Float, fromX: Double = handleSize / 2, fromY: Double = handleTop + handleSize / 2) {
    val density = root.resources.displayMetrics.density
    val down = SystemClock.uptimeMillis()
    val moves = 10
    // Rest the finger before lifting it, so the drag ends without a fling. No frames run here to finish one.
    val rests = 20
    val frame = 16L
    fun send(action: Int, step: Int) {
      val progress = minOf(step, moves).toFloat() / moves
      val pixelX = (fromX.toFloat() + x * progress) * density
      val pixelY = (fromY.toFloat() + y * progress) * density
      val event = MotionEvent.obtain(down, down + step * frame, action, pixelX, pixelY, 0)
      root.dispatchTouchEvent(event)
      event.recycle()
    }
    send(MotionEvent.ACTION_DOWN, 0)
    for (step in 1..moves + rests) send(MotionEvent.ACTION_MOVE, step)
    send(MotionEvent.ACTION_UP, moves + rests)
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis((moves + rests) * frame))
  }

  /** Where the handle's center is drawn, in the window's coordinates in points. */
  private fun handleCenter(): Point {
    val view = ViewState.of(handle).view
    val bounds = android.graphics.RectF(0f, 0f, view.width.toFloat(), view.height.toFloat())
    var current: android.view.View = view
    while (current !== root) {
      current.matrix.mapRect(bounds)
      val parent = current.parent as android.view.View
      bounds.offset((current.left - parent.scrollX).toFloat(), (current.top - parent.scrollY).toFloat())
      current = parent
    }
    val density = view.resources.displayMetrics.density
    return Point(bounds.centerX() / density.toDouble(), bounds.centerY() / density.toDouble())
  }

  private fun scrolledBy(): Double = offsets.lastOrNull()?.y ?: 0.0

  @Test fun aPanInScrollContentTakesADragAlongTheScrollAxis() {
    addPan()
    dragBy(0f, -drag)
    assertEquals(GestureRecognizerState.BEGAN, panStates.firstOrNull())
    assertEquals(GestureRecognizerState.ENDED, panStates.lastOrNull())
    assertEquals(0.0, scrolledBy(), 0.0)
  }

  @Test fun aPanThatDoesNotBeginLeavesTheDragToTheScrollView() {
    addPan(shouldBegin = false)
    dragBy(0f, -drag)
    assertTrue("Expected no pan events, but got $panStates", panStates.isEmpty())
    assertTrue("Expected the content to scroll, but it moved ${scrolledBy()}", scrolledBy() > drag / 2)
  }

  @Test fun aDragOutsideThePanScrolls() {
    addPan()
    dragBy(0f, -drag, fromX = viewport - 20, fromY = viewport - 20)
    assertTrue("Expected no pan events, but got $panStates", panStates.isEmpty())
    assertTrue("Expected the content to scroll, but it moved ${scrolledBy()}", scrolledBy() > drag / 2)
  }

  @Test fun theScrollViewTakesADragFromATap() {
    addTap()
    dragBy(0f, -drag)
    assertEquals(0, taps)
    assertTrue("Expected the content to scroll, but it moved ${scrolledBy()}", scrolledBy() > drag / 2)
  }

  @Test fun aTapInScrolledTransformedContentSeesMovesInItsOwnCoordinates() {
    addTap()
    // Scroll first, then scale the screen, so mapping a move into the handle needs both the scroll offset and the matrix.
    dragBy(0f, -drag, fromX = viewport - 20, fromY = viewport - 20)
    val scrolled = scrolledBy()
    assertTrue("Expected the content to scroll, but it moved $scrolled", scrolled > drag / 2)
    screen.setScale(0.5, 0.5, 1.0)
    val center = handleCenter()
    dragBy(1f, 1f, fromX = center.x, fromY = center.y)
    assertEquals(1, taps)
  }
}
