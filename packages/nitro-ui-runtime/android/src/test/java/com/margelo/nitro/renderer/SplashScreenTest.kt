package com.margelo.nitro.renderer

import android.content.Context
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.fragment.app.FragmentActivity
import androidx.fragment.app.FragmentContainerView
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.core.callSync
import com.margelo.nitro.navigation.ShadowLayoutNode
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode

/** Keeps a child it never lays out, as Compose's root view does on Android 15 and later. */
private class HostWithUnlaidChild(context: Context) : ViewGroup(context) {
  private val label = TextView(context)

  init {
    addView(label)
    addView(View(context), LayoutParams(1, 1))
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    label.measure(widthMeasureSpec, heightMeasureSpec)
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    label.layout(0, 0, label.measuredWidth, label.measuredHeight)
  }
}

// The frames come from the test instead of the native layout engine.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowLayoutNode::class])
@LooperMode(LooperMode.Mode.PAUSED)
class SplashScreenTest {
  private val controller = Robolectric.buildActivity(FragmentActivity::class.java)
  private val activity = controller.get()
  private lateinit var root: HybridViewController
  private lateinit var window: HybridWindow
  private lateinit var label: HybridLabel

  @Before fun mountWindow() {
    activity.setTheme(com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar)
    controller.setup()
    val host = FragmentContainerView(activity)
    host.id = View.generateViewId()
    activity.setContentView(host)
    AndroidHost.attach(activity) {}
    RuntimeResources.setActive(true)
    root = HybridViewController()
    val transaction = activity.supportFragmentManager.beginTransaction()
    transaction.add(host.id, root.fragment)
    transaction.commitNow()
    window = HybridWindow.constructor(HybridWindowScene(), root)
    runLayout()
  }

  @After fun detachHost() {
    controller.pause()
    controller.stop()
    controller.destroy()
    AndroidHost.detach(activity, preserve = false)
    RuntimeResources.close()
  }

  /** Runs the layout pass Android has scheduled. */
  private fun runLayout() = shadowOf(Looper.getMainLooper()).idle()

  private fun mount(child: HybridView) {
    val container = HybridView(ViewState(NitroViewGroup(AndroidHost.context)))
    root.view.appendChild(container)
    container.appendChild(child)
    container.setFrame(Frame(0.0, 0.0, 300.0, 100.0))
    child.setFrame(Frame(0.0, 0.0, 200.0, 40.0))
  }

  private fun mountLabel() {
    val wrapper = HybridView(ViewState(NitroViewGroup(AndroidHost.context)))
    label = HybridLabel.constructor(null)
    label.text = "one"
    wrapper.appendChild(label)
    mount(wrapper)
    label.setFrame(Frame(0.0, 0.0, 80.0, 20.0))
  }

  @Test fun theSplashScreenStaysUntilTheFirstLayoutRan() {
    mountLabel()
    assertTrue(window.shouldKeepSplashScreen())
    runLayout()
    assertFalse(window.shouldKeepSplashScreen())
  }

  @Test fun theSplashScreenStaysWhileTheAppHoldsIt() {
    mountLabel()
    runLayout()
    window.showSplashScreen("LaunchScreen")
    assertTrue(window.shouldKeepSplashScreen())
    window.hideSplashScreen()
    assertFalse(window.shouldKeepSplashScreen())
  }

  @Test fun aLayoutRequestBelowTheRootKeepsTheSplashScreenUntilItRan() {
    mountLabel()
    runLayout()
    label.text = "two"
    assertTrue(window.shouldKeepSplashScreen())
    runLayout()
    assertFalse(window.shouldKeepSplashScreen())
  }

  @Test fun aChildItsParentNeverLaysOutDoesNotKeepTheSplashScreen() {
    val host = HostWithUnlaidChild(AndroidHost.context)
    mount(HybridView(ViewState(host)))
    runLayout()
    assertTrue("Expected the child to keep its layout request", host.getChildAt(1).isLayoutRequested)
    assertFalse(window.shouldKeepSplashScreen())
  }

  @Test fun closingTheWindowCallsItsClosedListenersOnce() {
    var calls = 0
    window.addOnClosedListener(
      Callback.native {
        calls += 1
        Unit
      }
    )
    val removed =
      window.addOnClosedListener(
        Callback.native {
          calls += 10
          Unit
        }
      )
    removed.remove.callSync()
    window.close()
    window.close()
    assertEquals(1, calls)
  }

  @Test fun aHiddenRootDoesNotKeepTheSplashScreen() {
    mountLabel()
    runLayout()
    root.rootState.view.visibility = View.GONE
    label.text = "two"
    assertFalse(window.shouldKeepSplashScreen())
  }
}
