package com.margelo.nitro.renderer

import android.view.View
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.navigation.ShadowLayoutNode
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowLayoutNode::class])
class ViewFrameTest {
  private val controller = Robolectric.buildActivity(FragmentActivity::class.java)
  private val activity = controller.get()

  @Test fun anUnchangedFrameRestoresBoundsAndUsesTheNewDensity() {
    val view = View(activity)
    val metrics = view.resources.displayMetrics
    metrics.density = 1f
    val state = ViewState(view)
    val frame = Frame(2.25, 4.0, 10.25, 20.0)
    state.setFrame(frame)
    view.layout(0, 0, 1, 1)
    state.setFrame(frame)
    assertEquals(2, view.left)
    assertEquals(4, view.top)
    assertEquals(10, view.width)
    assertEquals(20, view.height)

    metrics.density = 2f
    state.onActivityAttached(activity)
    assertEquals(5, view.left)
    assertEquals(8, view.top)
    assertEquals(21, view.width)
    assertEquals(40, view.height)
  }

  @Test fun aParentUsesTheLatestFrameAssignedByACustomView() {
    val parent = NitroViewGroup(activity)
    parent.resources.displayMetrics.density = 2f
    parent.tag = ViewState(parent)
    val child = View(activity)
    val state = ViewState(child)
    child.tag = state
    parent.addView(child)
    val spec = View.MeasureSpec.makeMeasureSpec(200, View.MeasureSpec.EXACTLY)
    state.layoutFrame = Frame(1.0, 2.0, 10.0, 20.0)
    parent.measure(spec, spec)
    parent.layout(0, 0, 200, 200)
    assertEquals(2, child.left)
    assertEquals(40, child.measuredHeight)

    state.layoutFrame = Frame(-2.25, 4.0, 20.25, -5.0)
    parent.requestLayout()
    parent.measure(spec, spec)
    parent.layout(0, 0, 200, 200)
    assertEquals(-4, child.left)
    assertEquals(8, child.top)
    assertEquals(41, child.width)
    assertEquals(0, child.height)
  }
}
