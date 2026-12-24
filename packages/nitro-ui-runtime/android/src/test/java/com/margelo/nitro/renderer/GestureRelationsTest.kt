package com.margelo.nitro.renderer

import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.core.view.children
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.navigation.ShadowLayoutNode
import java.time.Duration
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode

// A screen with a vertical scroll view and a handle in its content, as in GesturesInScrollViewTest. These tests cover
// the UIKit-style relations between gestures, and between a gesture and the scroll view's panGestureRecognizer.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowLayoutNode::class])
@LooperMode(LooperMode.Mode.PAUSED)
class GestureRelationsTest {
  private val controller = Robolectric.buildActivity(FragmentActivity::class.java)
  private val activity = controller.get()
  private val root = FrameLayout(activity)
  private val viewport = 300.0
  private val handleTop = 100.0
  private val handleSize = 100.0
  private val drag = 120f
  private val offsets = mutableListOf<Point>()
  private lateinit var screen: HybridContainerViewSpec
  private lateinit var scrollView: HybridScrollView
  private lateinit var content: HybridScrollViewContent
  private lateinit var handle: HybridContainerViewSpec

  @Before fun attachHost() {
    activity.setTheme(com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar)
    controller.setup()
    activity.setContentView(root)
    AndroidHost.attach(activity) {}
    RuntimeResources.setActive(true)
    screen = HybridApplication.createView()
    scrollView = HybridScrollView.constructor()
    content = HybridScrollViewContent.constructor()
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

  private fun pan(states: MutableList<GestureRecognizerState>): HybridPanGestureRecognizer {
    val pan = HybridPanGestureRecognizer()
    pan.onPan =
      Callback.native { recognizer: HybridPanGestureRecognizerSpec, _: HybridViewSpec -> states += recognizer.state }
    return pan
  }

  private fun tap(taps: Int, onTap: () -> Unit): HybridTapGestureRecognizer {
    val tap = HybridTapGestureRecognizer()
    tap.numberOfTapsRequired = taps.toDouble()
    tap.onTap = Callback.native { _: HybridTapGestureRecognizerSpec, _: HybridViewSpec -> onTap() }
    return tap
  }

  private fun <G : HybridGestureRecognizerSpec> relation(
    answer: (HybridGestureRecognizerSpec) -> Boolean,
  ): Callback<(G, HybridGestureRecognizerSpec) -> Boolean> =
    Callback.native { _: G, other: HybridGestureRecognizerSpec -> answer(other) }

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
    idle((moves + rests) * frame)
  }

  /** Taps a point in the window's coordinates in points, then lets [after] milliseconds pass. */
  private fun tapAt(x: Double = handleSize / 2, y: Double = handleTop + handleSize / 2, after: Long) {
    val density = root.resources.displayMetrics.density
    val down = SystemClock.uptimeMillis()
    val pixelX = (x * density).toFloat()
    val pixelY = (y * density).toFloat()
    val press = MotionEvent.obtain(down, down, MotionEvent.ACTION_DOWN, pixelX, pixelY, 0)
    root.dispatchTouchEvent(press)
    press.recycle()
    idle(50)
    val release = MotionEvent.obtain(down, down + 50, MotionEvent.ACTION_UP, pixelX, pixelY, 0)
    root.dispatchTouchEvent(release)
    release.recycle()
    idle(after)
  }

  private fun idle(milliseconds: Long) {
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(milliseconds))
  }

  private fun scrolledBy(): Double = offsets.lastOrNull()?.y ?: 0.0

  private val doubleTapTimeout = ViewConfiguration.getDoubleTapTimeout().toLong()

  @Test fun theScrollViewKeepsItsPanGestureRecognizer() {
    assertSame(scrollView.panGestureRecognizer, scrollView.panGestureRecognizer)
    assertEquals(GestureRecognizerState.POSSIBLE, scrollView.panGestureRecognizer.state)
  }

  @Test fun thePanGestureRecognizerEndsWhenADragScrolls() {
    dragBy(0f, -drag, fromX = viewport - 20, fromY = viewport - 20)
    assertTrue("Expected the content to scroll, but it moved ${scrolledBy()}", scrolledBy() > drag / 2)
    assertEquals(GestureRecognizerState.ENDED, scrollView.panGestureRecognizer.state)
  }

  @Test fun thePanGestureRecognizerFailsWhenATapEndsTheTouch() {
    tapAt(x = viewport - 20, y = viewport - 20, after = 0)
    assertEquals(GestureRecognizerState.FAILED, scrollView.panGestureRecognizer.state)
  }

  @Test fun disablingThePanGestureRecognizerStopsDragsFromScrolling() {
    scrollView.panGestureRecognizer.isEnabled = false
    dragBy(0f, -drag, fromX = viewport - 20, fromY = viewport - 20)
    assertEquals(0.0, scrolledBy(), 0.0)
  }

  /** Starts a fling that scrolls the content up, as a flick would. */
  private fun fling() {
    fun find(view: View): NitroScrollView? =
      view as? NitroScrollView ?: (view as? ViewGroup)?.children?.firstNotNullOfOrNull { find(it) }
    val nitroScrollView = find(root) ?: throw AssertionError("The scroll view is not in the window.")
    nitroScrollView.fling(5000)
  }

  /** Taps the middle of the handle where the scroll view shows it now. */
  private fun tapHandle() = tapAt(y = handleTop + handleSize / 2 - scrolledBy(), after = 50)

  @Test fun aTouchOnAFlingingScrollViewStopsItInsteadOfReachingTheContent() {
    var taps = 0
    handle.setGestureRecognizers(arrayOf(tap(1) { taps++ }))
    fling()
    tapHandle()
    assertEquals(0, taps)
  }

  @Test fun aDisabledPanGestureRecognizerLeavesATouchOnAFlingingScrollViewToTheContent() {
    var taps = 0
    handle.setGestureRecognizers(arrayOf(tap(1) { taps++ }))
    fling()
    scrollView.panGestureRecognizer.isEnabled = false
    tapHandle()
    assertEquals(1, taps)
    assertEquals(GestureRecognizerState.FAILED, scrollView.panGestureRecognizer.state)
  }

  @Test fun aPanThatRecognizesWithScrollingKeepsReportingWhileTheViewScrolls() {
    val states = mutableListOf<GestureRecognizerState>()
    val pan = pan(states)
    pan.shouldRecognizeSimultaneouslyWith = relation { it === scrollView.panGestureRecognizer }
    handle.setGestureRecognizers(arrayOf(pan))
    dragBy(0f, -drag)
    assertTrue("Expected the content to scroll, but it moved ${scrolledBy()}", scrolledBy() > drag / 2)
    assertEquals(GestureRecognizerState.BEGAN, states.firstOrNull())
    assertEquals(GestureRecognizerState.ENDED, states.lastOrNull())
    assertTrue("Expected changes while scrolling, but got $states", states.count { it == GestureRecognizerState.CHANGED } > 5)
  }

  @Test fun aPanThatDoesNotRelateToScrollingStillTakesTheDrag() {
    val states = mutableListOf<GestureRecognizerState>()
    val pan = pan(states)
    pan.shouldRecognizeSimultaneouslyWith = relation { false }
    handle.setGestureRecognizers(arrayOf(pan))
    dragBy(0f, -drag)
    assertEquals(0.0, scrolledBy(), 0.0)
    assertEquals(GestureRecognizerState.ENDED, states.lastOrNull())
    assertEquals(GestureRecognizerState.FAILED, scrollView.panGestureRecognizer.state)
  }

  @Test fun theRelationIsAskedWithThePanOfTheScrollViewItIsIn() {
    val others = mutableListOf<HybridGestureRecognizerSpec>()
    val pan = pan(mutableListOf())
    pan.shouldRecognizeSimultaneouslyWith = relation {
      others += it
      false
    }
    handle.setGestureRecognizers(arrayOf(pan))
    dragBy(0f, -drag)
    assertTrue("Expected the scroll view's pan, but got $others", others.all { it === scrollView.panGestureRecognizer })
    assertTrue("Expected the relation to be asked", others.isNotEmpty())
  }

  @Test fun aPanThatRequiresTheScrollViewToFailDoesNotBeginWhileItScrolls() {
    val states = mutableListOf<GestureRecognizerState>()
    val pan = pan(states)
    pan.shouldRequireFailureOf = relation { it === scrollView.panGestureRecognizer }
    handle.setGestureRecognizers(arrayOf(pan))
    dragBy(0f, -drag)
    assertTrue("Expected no pan events, but got $states", states.isEmpty())
    assertTrue("Expected the content to scroll, but it moved ${scrolledBy()}", scrolledBy() > drag / 2)
  }

  @Test fun aPanThatRequiresTheScrollViewToFailBeginsWhenTheContentFits() {
    content.setFrame(Frame(0.0, 0.0, viewport, viewport))
    // Lay the scroll view out again, so it no longer has room to scroll.
    idle(16)
    val states = mutableListOf<GestureRecognizerState>()
    val pan = pan(states)
    pan.shouldRequireFailureOf = relation { it === scrollView.panGestureRecognizer }
    handle.setGestureRecognizers(arrayOf(pan))
    dragBy(0f, -drag)
    assertEquals(GestureRecognizerState.FAILED, scrollView.panGestureRecognizer.state)
    assertEquals(GestureRecognizerState.BEGAN, states.firstOrNull())
    assertEquals(GestureRecognizerState.ENDED, states.lastOrNull())
  }

  @Test fun theScrollViewWaitsForAPanItIsRequiredToFailBy() {
    val states = mutableListOf<GestureRecognizerState>()
    val pan = pan(states)
    // The pan only begins on sideways drags, and the scroll view waits for it to fail.
    pan.gestureRecognizerShouldBegin =
      Callback.native { recognizer: HybridPanGestureRecognizerSpec, view: HybridViewSpec ->
        val translation = recognizer.translation(view)
        kotlin.math.abs(translation.x) > kotlin.math.abs(translation.y)
      }
    pan.shouldBeRequiredToFailBy = relation { it === scrollView.panGestureRecognizer }
    handle.setGestureRecognizers(arrayOf(pan))
    dragBy(0f, -drag)
    assertTrue("Expected no pan events, but got $states", states.isEmpty())
    assertTrue("Expected the content to scroll, but it moved ${scrolledBy()}", scrolledBy() > drag / 2)
  }

  @Test fun aViewsGestureWinsOverItsAncestorsGesture() {
    var inner = 0
    var outer = 0
    handle.setGestureRecognizers(arrayOf(tap(1) { inner++ }))
    screen.setGestureRecognizers(arrayOf(tap(1) { outer++ }))
    tapAt(after = 0)
    assertEquals(1, inner)
    assertEquals(0, outer)
  }

  @Test fun gesturesThatRecognizeSimultaneouslyBothRecognize() {
    var inner = 0
    var outer = 0
    val innerTap = tap(1) { inner++ }
    innerTap.shouldRecognizeSimultaneouslyWith = relation { true }
    handle.setGestureRecognizers(arrayOf(innerTap))
    screen.setGestureRecognizers(arrayOf(tap(1) { outer++ }))
    tapAt(after = 0)
    assertEquals(1, inner)
    assertEquals(1, outer)
  }

  @Test fun aPanInAViewWinsOverItsAncestorsPan() {
    val innerStates = mutableListOf<GestureRecognizerState>()
    val outerStates = mutableListOf<GestureRecognizerState>()
    handle.setGestureRecognizers(arrayOf(pan(innerStates)))
    screen.setGestureRecognizers(arrayOf(pan(outerStates)))
    dragBy(drag, 0f)
    assertEquals(GestureRecognizerState.ENDED, innerStates.lastOrNull())
    assertTrue("Expected no outer pan events, but got $outerStates", outerStates.isEmpty())
  }

  @Test fun aSingleTapWaitsForADoubleTapToFail() {
    var singles = 0
    var doubles = 0
    val double = tap(2) { doubles++ }
    val single = tap(1) { singles++ }
    single.shouldRequireFailureOf = relation { it === double }
    handle.setGestureRecognizers(arrayOf(single, double))
    tapAt(after = 50)
    assertEquals(0, singles)
    idle(doubleTapTimeout)
    assertEquals(1, singles)
    assertEquals(0, doubles)
  }

  @Test fun aDoubleTapFailsTheSingleTapThatWaitsForIt() {
    var singles = 0
    var doubles = 0
    val double = tap(2) { doubles++ }
    val single = tap(1) { singles++ }
    double.shouldBeRequiredToFailBy = relation { true }
    handle.setGestureRecognizers(arrayOf(single, double))
    tapAt(after = 50)
    tapAt(after = doubleTapTimeout * 2)
    assertEquals(0, singles)
    assertEquals(1, doubles)
  }

  @Test fun withoutARelationASingleTapAndADoubleTapBothRecognize() {
    var singles = 0
    var doubles = 0
    handle.setGestureRecognizers(arrayOf(tap(1) { singles++ }, tap(2) { doubles++ }))
    tapAt(after = 50)
    tapAt(after = doubleTapTimeout * 2)
    assertEquals(2, singles)
    assertEquals(1, doubles)
  }

  @Test fun aWaitingTapRecognizesWhenTheGestureItWaitsForIsRemoved() {
    var singles = 0
    val double = tap(2) {}
    val single = tap(1) { singles++ }
    single.shouldRequireFailureOf = relation { it === double }
    handle.setGestureRecognizers(arrayOf(single))
    screen.setGestureRecognizers(arrayOf(double))
    tapAt(after = 50)
    assertEquals(0, singles)
    screen.setGestureRecognizers(null)
    assertEquals(1, singles)
  }
}
