package com.margelo.nitro.navigation

import android.animation.ValueAnimator
import android.graphics.Color
import android.graphics.Outline
import android.graphics.drawable.ColorDrawable
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.animation.PathInterpolator
import androidx.activity.BackEventCompat
import androidx.core.animation.doOnEnd
import androidx.core.view.OneShotPreDrawListener
import androidx.core.view.doOnPreDraw
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.ErrorSource
import com.margelo.nitro.core.UncaughtErrorReporter
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.core.callSync

internal class PredictiveBackPreview(
  private val container: ViewGroup,
  outgoing: NavigationStackScreenView,
  private val incoming: NavigationStackScreenView,
  startEvent: BackEventCompat,
  private val swipeEdge: AndroidBackSwipeEdge,
  private val transition: Callback<(AndroidBackTransitionInput) -> AndroidBackTransitionFrame>,
) {
  private val outgoingSurface = Surface(outgoing)
  private val incomingSurface = Surface(incoming)
  private val density = outgoing.resources.displayMetrics.density.toDouble()
  private val width = outgoing.content.width / density
  private val height = outgoing.content.height / density
  private val initialTouchY = startEvent.touchY
  private val background = container.background
  private val translationZ = outgoing.translationZ
  private val incomingVisibility = incoming.visibility
  private val incomingAccessibility = incoming.importantForAccessibility
  private val incomingFocusability = incoming.descendantFocusability
  private val incomingEnabled = incoming.isEnabled
  private var callbackFailed = false
  private var restored = false
  private var progress = 0.0
  private var touchOffsetY = 0.0
  private var completion = 0.0
  private var animator: ValueAnimator? = null
  private var pendingLayout: OneShotPreDrawListener? = null

  init {
    // Reveal the previous view without changing which fragment is active.
    container.background = ColorDrawable(Color.BLACK)
    incoming.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    incoming.descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
    incoming.isEnabled = false
    outgoing.z = maxOf(outgoing.z, incoming.z + 1f)
    incoming.visibility = View.VISIBLE
    // Let the revealed screen lay out with its own header and insets before transforming it.
    pendingLayout = incoming.doOnPreDraw {
      pendingLayout = null
      applyFrame()
    }
  }

  fun track(event: BackEventCompat) {
    progress = event.progress.toDouble().coerceIn(0.0, 1.0)
    touchOffsetY = (event.touchY - initialTouchY) / density
    applyFrame()
  }

  fun commit(onComplete: () -> Unit) = settle(true, onComplete)

  fun cancel(onComplete: () -> Unit) {
    if (progress == 0.0 && (touchOffsetY == 0.0 || outgoingSurface.isAtRest && incomingSurface.isAtRest)) onComplete()
    else settle(false, onComplete)
  }

  private fun settle(committing: Boolean, onComplete: () -> Unit) {
    val startProgress = progress
    val startTouchOffsetY = touchOffsetY
    animator = ValueAnimator.ofFloat(0f, 1f).apply {
      duration = 180L
      interpolator = PathInterpolator(0.1f, 0.1f, 0f, 1f)
      addUpdateListener {
        val fraction = it.animatedFraction.toDouble()
        if (committing) {
          completion = fraction
        } else {
          progress = startProgress * (1 - fraction)
          touchOffsetY = startTouchOffsetY * (1 - fraction)
        }
        applyFrame()
      }
      doOnEnd {
        animator = null
        onComplete()
      }
    }
    animator?.start()
  }

  private fun applyFrame() {
    if (restored || pendingLayout != null || !RuntimeResources.isActive) return
    val frame =
      if (callbackFailed) null else try {
        transition.callSync(
          AndroidBackTransitionInput(
            progress = progress,
            completion = completion,
            swipeEdge = swipeEdge,
            touchOffsetY = touchOffsetY,
            width = width,
            height = height,
          )
        )
      } catch (error: Throwable) {
        callbackFailed = true
        UncaughtErrorReporter.report(ErrorSource.NATIVE_CALLBACK, error)
        null
      }
    if (restored) return
    if (frame == null) {
      outgoingSurface.apply(null, density, 1f - completion.toFloat())
      incomingSurface.apply(null, density)
    } else {
      outgoingSurface.apply(frame.outgoing, density)
      incomingSurface.apply(frame.incoming, density)
    }
  }

  fun restore() {
    restored = true
    pendingLayout?.removeListener()
    pendingLayout = null
    animator?.let {
      it.removeAllListeners()
      it.removeAllUpdateListeners()
      it.cancel()
    }
    animator = null
    container.background = background
    outgoingSurface.view.translationZ = translationZ
    outgoingSurface.apply(null, density)
    incomingSurface.apply(null, density)
    incoming.visibility = incomingVisibility
    incoming.importantForAccessibility = incomingAccessibility
    incoming.descendantFocusability = incomingFocusability
    incoming.isEnabled = incomingEnabled
  }

  private class Surface(val view: View) {
    private val translationX = view.translationX
    private val translationY = view.translationY
    private val scaleX = view.scaleX
    private val scaleY = view.scaleY
    private val alpha = view.alpha
    private val clipToOutline = view.clipToOutline
    private val originalOutline = view.outlineProvider
    private var radius = 0f
    val isAtRest: Boolean
      get() = view.translationX == translationX && view.translationY == translationY &&
        view.scaleX == scaleX && view.scaleY == scaleY && view.alpha == alpha && radius == 0f

    private val roundedOutline = object : ViewOutlineProvider() {
      override fun getOutline(view: View, outline: Outline) {
        outline.setRoundRect(0, 0, view.width, view.height, radius)
      }
    }

    fun apply(style: AndroidBackTransitionStyle?, density: Double, fallbackOpacity: Float = 1f) {
      val scale = style?.scale.finiteFloatOr(1f)
      view.scaleX = scaleX * scale
      view.scaleY = scaleY * scale
      view.translationX = translationX + style?.translateX?.times(density).finiteFloatOr(0f)
      view.translationY = translationY + style?.translateY?.times(density).finiteFloatOr(0f)
      view.alpha = alpha * style?.opacity.finiteFloatOr(fallbackOpacity).coerceIn(0f, 1f)
      val maxRadius = minOf(view.width, view.height) * 0.5f
      val nextRadius = style?.cornerRadius?.times(density).finiteFloatOr(0f).coerceIn(0f, maxRadius)
      if (radius == nextRadius) return
      val hadRoundedOutline = radius > 0f
      radius = nextRadius
      if (nextRadius == 0f) {
        view.outlineProvider = originalOutline
        view.clipToOutline = clipToOutline
      } else if (hadRoundedOutline) {
        view.invalidateOutline()
      } else {
        view.outlineProvider = roundedOutline
        view.clipToOutline = true
      }
    }

    private fun Double?.finiteFloatOr(fallback: Float): Float {
      return this?.toFloat()?.takeIf { it.isFinite() } ?: fallback
    }
  }
}
