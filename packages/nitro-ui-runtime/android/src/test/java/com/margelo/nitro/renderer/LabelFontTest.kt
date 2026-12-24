package com.margelo.nitro.renderer

import android.graphics.Typeface
import android.os.Build
import android.widget.FrameLayout
import android.widget.TextView
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.ErrorSource
import com.margelo.nitro.core.GlobalErrorHandler
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.navigation.ShadowLayoutNode
import java.nio.ByteBuffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

// The real handler reports through JNI, which the JVM test doesn't load.
@Implements(GlobalErrorHandler::class, isInAndroidSdk = false)
class ShadowGlobalErrorHandler {
  companion object {
    val errors = mutableListOf<Throwable>()

    @JvmStatic
    @Implementation
    fun reportError(source: ErrorSource, error: Throwable) {
      errors += error
    }
  }
}

// Fonts the dev server sends arrive after the labels that use them are shown.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowLayoutNode::class, ShadowGlobalErrorHandler::class])
@LooperMode(LooperMode.Mode.PAUSED)
class LabelFontTest {
  private val controller = Robolectric.buildActivity(FragmentActivity::class.java)
  private val activity = controller.get()
  private var nextFont = 0

  @Before fun attachHost() {
    activity.setTheme(com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar)
    controller.setup()
    activity.setContentView(FrameLayout(activity))
    AndroidHost.attach(activity) {}
    RuntimeResources.setActive(true)
    ShadowGlobalErrorHandler.errors.clear()
  }

  @After fun detachHost() {
    controller.pause()
    controller.stop()
    controller.destroy()
    AndroidHost.detach(activity, preserve = false)
    RuntimeResources.close()
  }

  // The font registry outlives each test, so every test expects fonts of its own.
  private fun expectedFont(): String {
    val name = "nitro_font_label_test_${nextFont++}_${System.nanoTime()}"
    AssetFonts.expectFont(name)
    return name
  }

  private fun label(font: String, weight: FontWeight = FontWeight.REGULAR): HybridLabel {
    val label = HybridLabel.constructor(null)
    label.text = "Hello"
    label.font = font
    label.fontWeight = weight
    label.afterUpdate()
    return label
  }

  private val HybridLabel.typeface: Typeface get() = (nativeState.view as TextView).typeface

  private fun register(name: String) {
    // Robolectric's Typeface reads only the path, so the bytes don't need to form a valid font.
    AssetFonts.registerFont(name, ByteBuffer.wrap(byteArrayOf(0, 1, 0, 0)))
  }

  @Test
  fun showsTheRegularSystemFontOnAndroid8ForAWeightedLabelWhileItsFontDownloads() {
    val name = expectedFont()
    // The test runs on the Android 14 runtime it has offline. Only the version check needs Android 8.
    val sdk = Build.VERSION.SDK_INT
    ReflectionHelpers.setStaticField(Build.VERSION::class.java, "SDK_INT", Build.VERSION_CODES.O)
    val label = try {
      label(name, FontWeight.BOLD)
    } finally {
      ReflectionHelpers.setStaticField(Build.VERSION::class.java, "SDK_INT", sdk)
    }
    assertSame(Typeface.DEFAULT, label.typeface)

    register(name)
    assertNotEquals(Typeface.DEFAULT, label.typeface)
    assertEquals(listOf<Throwable>(), ShadowGlobalErrorHandler.errors)
  }

  @Test
  fun showsTheRegisteredFontInEveryWaitingLabelWhenOneOfThemFails() {
    val name = expectedFont()
    val failing = label(name)
    val waiting = label(name)
    // Not expected and not packaged, so this label throws when the registration updates it.
    failing.font = "nitro_font_label_test_missing"

    register(name)
    assertNotEquals(Typeface.DEFAULT, waiting.typeface)
    assertSame(Typeface.DEFAULT, failing.typeface)
    assertEquals(1, ShadowGlobalErrorHandler.errors.size)
  }

  @Test
  fun reportsWhyARejectedFontNeverArrived() {
    val name = expectedFont()
    val labels = listOf(label(name), label(name))

    AssetFonts.rejectFont(name, "The download failed.")
    assertEquals(listOf("The download failed.", "The download failed."), ShadowGlobalErrorHandler.errors.map { it.message })
    assertEquals(listOf(Typeface.DEFAULT, Typeface.DEFAULT), labels.map { it.typeface })
    val error = assertThrows(IllegalStateException::class.java) { label(name) }
    assertEquals("The download failed.", error.message)
  }

  @Test
  fun skipsTheDownloadOfAFontThatIsAlreadyRegistered() {
    val name = expectedFont()
    assertEquals(false, AssetFonts.hasFont(name))
    register(name)
    assertEquals(true, AssetFonts.hasFont(name))
  }
}
