package com.margelo.nitro.renderer

import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import kotlin.math.hypot

class HybridPanGestureRecognizer : HybridPanGestureRecognizerSpec(), AndroidGesture {
  override var maximumNumberOfTouches = Double.MAX_VALUE
  override var minimumNumberOfTouches = 1.0
  override var gestureRecognizerShouldBegin: Callback<(HybridPanGestureRecognizerSpec, HybridViewSpec) -> Boolean>? = null
  override var onPan: Callback<(HybridPanGestureRecognizerSpec, HybridViewSpec) -> Unit>? = null
  override var isEnabled = true
  override var numberOfTouches = 0.0
    private set

  override var state = GestureRecognizerState.POSSIBLE
    private set

  private var tracker: VelocityTracker? = null
  private var startX = 0f
  private var startY = 0f
  private var focusX = 0f
  private var focusY = 0f
  private var dx = 0.0
  private var dy = 0.0
  private var vx = 0.0
  private var vy = 0.0

  private fun emit(next: GestureRecognizerState, view: HybridViewSpec) {
    state = next
    onPan?.callOnUI(this, view)
  }

  override fun translation(inParent: HybridViewSpec) = mapVector(inParent, dx, dy)

  override fun velocity(inParent: HybridViewSpec) = mapVector(inParent, vx, vy)

  private fun mapVector(parent: HybridViewSpec, x: Double, y: Double): Point {
    var native: View? = ViewState.of(parent).view
    var scaleX = 1.0
    var scaleY = 1.0
    while (native != null) {
      scaleX *= native.scaleX
      scaleY *= native.scaleY
      native = native.parent as? View
    }
    require(scaleX != 0.0 && scaleY != 0.0) {
      "Cannot resolve gesture coordinates in a view with zero scale."
    }
    return Point(x / scaleX, y / scaleY)
  }

  private val isActive
    get() = state == GestureRecognizerState.BEGAN || state == GestureRecognizerState.CHANGED

  override fun onTouch(host: ViewState, event: MotionEvent) {
    if (!isEnabled) {
      cancel(host.owner)
      return
    }
    val view = host.view
    val density = view.resources.displayMetrics.density
    val lifting = if (event.actionMasked == MotionEvent.ACTION_POINTER_UP) event.actionIndex else -1
    numberOfTouches = (event.pointerCount - if (lifting >= 0) 1 else 0).toDouble()
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        tracker?.recycle()
        tracker = VelocityTracker.obtain()
        tracker?.addMovement(event)
        state = GestureRecognizerState.POSSIBLE
        rebase(event, lifting, density)
      }
      MotionEvent.ACTION_POINTER_DOWN, MotionEvent.ACTION_POINTER_UP -> {
        tracker?.addMovement(event)
        rebase(event, lifting, density)
      }
      MotionEvent.ACTION_MOVE -> {
        tracker?.addMovement(event)
        track(event, density)
        if (numberOfTouches > maximumNumberOfTouches) {
          cancel(host.owner)
          return
        }
        if (numberOfTouches < minimumNumberOfTouches) {
          if (isActive) cancel(host.owner)
          return
        }
        val slop = ViewConfiguration.get(view.context).scaledTouchSlop / density
        if (state == GestureRecognizerState.POSSIBLE && hypot(dx, dy) > slop) {
          val accepted = shouldBegin(host.owner, gestureRecognizerShouldBegin)
          if (!accepted) {
            state = GestureRecognizerState.FAILED
            return
          }
          view.parent?.requestDisallowInterceptTouchEvent(true)
          emit(GestureRecognizerState.BEGAN, host.owner)
        } else if (isActive) emit(GestureRecognizerState.CHANGED, host.owner)
      }
      MotionEvent.ACTION_UP -> {
        if (isActive) emit(GestureRecognizerState.ENDED, host.owner)
        else state = GestureRecognizerState.FAILED
        tracker?.recycle()
        tracker = null
        numberOfTouches = 0.0
      }
      MotionEvent.ACTION_CANCEL -> cancel(host.owner)
    }
  }

  /**
   * Moves the start so the translation carries on from the new set of fingers. Before the pan begins it restarts from
   * zero, so the slop counts from the moment enough fingers are down.
   */
  private fun rebase(event: MotionEvent, lifting: Int, density: Float) {
    updateFocus(event, lifting)
    if (!isActive) {
      dx = 0.0
      dy = 0.0
    }
    startX = focusX - (dx * density).toFloat()
    startY = focusY - (dy * density).toFloat()
  }

  private fun track(event: MotionEvent, density: Float) {
    updateFocus(event, -1)
    dx = (focusX - startX) / density.toDouble()
    dy = (focusY - startY) / density.toDouble()
    val tracker = tracker ?: return
    tracker.computeCurrentVelocity(1000)
    var sumX = 0f
    var sumY = 0f
    for (index in 0 until event.pointerCount) {
      val id = event.getPointerId(index)
      sumX += tracker.getXVelocity(id)
      sumY += tracker.getYVelocity(id)
    }
    vx = sumX / event.pointerCount / density.toDouble()
    vy = sumY / event.pointerCount / density.toDouble()
  }

  /** Averages the screen position of every pointer except [skip], the one lifting. */
  private fun updateFocus(event: MotionEvent, skip: Int) {
    // getRawX(index) needs API 29; pointer 0's raw-to-local offset applies to every pointer of the event.
    val offsetX = event.rawX - event.x
    val offsetY = event.rawY - event.y
    var sumX = 0f
    var sumY = 0f
    var count = 0
    for (index in 0 until event.pointerCount) {
      if (index == skip) continue
      sumX += event.getX(index)
      sumY += event.getY(index)
      count++
    }
    focusX = sumX / count + offsetX
    focusY = sumY / count + offsetY
  }

  override fun cancel(view: HybridViewSpec) {
    if (isActive)
      emit(GestureRecognizerState.CANCELLED, view)
    else state = GestureRecognizerState.FAILED
    tracker?.recycle()
    tracker = null
    numberOfTouches = 0.0
  }

  override fun dispose() {
    gestureRecognizerShouldBegin = null
    onPan = null
    isEnabled = false
    tracker?.recycle()
    tracker = null
    super.dispose()
  }

  companion object : HybridPanGestureRecognizerSpec.Companion {
    override fun constructor() = HybridPanGestureRecognizer()
  }
}
