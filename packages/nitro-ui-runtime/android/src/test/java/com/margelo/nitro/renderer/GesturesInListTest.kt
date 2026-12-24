package com.margelo.nitro.renderer

import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.widget.FrameLayout
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.core.callSync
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

// A vertical list whose rows each have a drag handle with a pan at their leading edge, as in a reorderable queue.
// A vertical drag that starts on a handle moves the handle's pan, and the same drag on the rest of the row scrolls.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowLayoutNode::class])
@LooperMode(LooperMode.Mode.PAUSED)
class GesturesInListTest {
  private val controller = Robolectric.buildActivity(FragmentActivity::class.java)
  private val activity = controller.get()
  private val root = FrameLayout(activity)
  private val viewport = 300.0
  private val rowHeight = 60.0
  private val handleSize = 40.0
  private val drag = 120f
  private val offsets = mutableListOf<Point>()
  private val panStates = mutableListOf<GestureRecognizerState>()
  private val handles = mutableMapOf<HybridViewSpec, HybridViewSpec>()
  private lateinit var list: HybridListView

  @Before fun attachHost() {
    activity.setTheme(com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar)
    controller.setup()
    activity.setContentView(root)
    AndroidHost.attach(activity) {}
    RuntimeResources.setActive(true)
    val screen = HybridApplication.createView()
    list = HybridListView.constructor(Callback.native { apply: Callback<() -> Unit> -> apply.callSync() })
    screen.appendChild(list)
    root.addView(ViewState.of(screen).view)
    screen.setFrame(Frame(0.0, 0.0, viewport, viewport))
    list.setFrame(Frame(0.0, 0.0, viewport, viewport))
    list.setOnScroll(Callback.native { event: ScrollEvent -> offsets += event.contentOffset })
    val items = Array(30) { ListItemDescriptor("$it", "row", 0.0, null, rowHeight) }
    val renderer =
      Callback.native { _: Double, container: HybridViewSpec, _: String, _: Double ->
        if (container !in handles) handles[container] = addHandle(container)
      }
    list.applySnapshot(items, false, renderer, Callback.native {})
    idle(100)
  }

  @After fun detachHost() {
    controller.pause()
    controller.stop()
    controller.destroy()
    AndroidHost.detach(activity, preserve = false)
    RuntimeResources.close()
  }

  private fun addHandle(row: HybridViewSpec): HybridViewSpec {
    val handle = HybridApplication.createView()
    val pan = HybridPanGestureRecognizer()
    pan.onPan =
      Callback.native { recognizer: HybridPanGestureRecognizerSpec, _: HybridViewSpec -> panStates += recognizer.state }
    handle.setGestureRecognizers(arrayOf(pan))
    row.appendChild(handle)
    handle.setFrame(Frame(0.0, (rowHeight - handleSize) / 2, handleSize, handleSize))
    return handle
  }

  private fun idle(milliseconds: Long) {
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(milliseconds))
  }

  /** Drags a finger up by [drag] points, from a point in the window's coordinates. */
  private fun dragUp(fromX: Double, fromY: Double) {
    val density = root.resources.displayMetrics.density
    val down = SystemClock.uptimeMillis()
    val moves = 10
    val rests = 20
    val frame = 16L
    fun send(action: Int, step: Int) {
      val progress = minOf(step, moves).toFloat() / moves
      val event =
        MotionEvent.obtain(
          down,
          down + step * frame,
          action,
          fromX.toFloat() * density,
          (fromY.toFloat() - drag * progress) * density,
          0,
        )
      root.dispatchTouchEvent(event)
      event.recycle()
    }
    send(MotionEvent.ACTION_DOWN, 0)
    for (step in 1..moves + rests) send(MotionEvent.ACTION_MOVE, step)
    send(MotionEvent.ACTION_UP, moves + rests)
    idle((moves + rests) * frame)
  }

  private fun scrolledBy(): Double = offsets.lastOrNull()?.y ?: 0.0

  @Test fun aHandleInARowTakesAVerticalDrag() {
    assertTrue("Expected rows to be bound", handles.isNotEmpty())
    dragUp(fromX = handleSize / 2, fromY = rowHeight * 3 + rowHeight / 2)
    assertEquals(GestureRecognizerState.BEGAN, panStates.firstOrNull())
    assertEquals(GestureRecognizerState.ENDED, panStates.lastOrNull())
    assertEquals(0.0, scrolledBy(), 0.0)
  }

  @Test fun theSameDragOnTheRestOfTheRowScrolls() {
    dragUp(fromX = viewport - 20, fromY = rowHeight * 3 + rowHeight / 2)
    assertTrue("Expected no pan events, but got $panStates", panStates.isEmpty())
    assertTrue("Expected the list to scroll, but it moved ${scrolledBy()}", scrolledBy() > drag / 2)
  }
}
