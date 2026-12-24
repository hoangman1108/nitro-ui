package com.margelo.nitro.renderer

import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import kotlin.math.hypot

/**
 * Stands in for `UIScrollView.panGestureRecognizer` on a [NitroScrollView]. Android scroll views have no gesture
 * object: this one begins when the scroll view or its horizontal scroller starts dragging, and the [TouchArbiter]
 * relates it to the other gestures of the touch. The scroll view does not take a drag while this gesture waits for
 * another to fail or after another gesture won the touch.
 */
class HybridScrollPanGestureRecognizer internal constructor(private val scrollView: NitroScrollView) :
  HybridGestureRecognizerSpec(), ArbitratedGesture {
  /** Whether a drag can scroll the view. */
  override var isEnabled = true
  override var numberOfTouches = 0.0
    private set
  override var arbiter: TouchArbiter? = null
  override val recognizer get() = this

  override var state = GestureRecognizerState.POSSIBLE
    private set(value) {
      val previous = field
      field = value
      arbiter?.stateChanged(this, previous, value)
    }

  private val slop = ViewConfiguration.get(scrollView.context).scaledTouchSlop
  private val touch = GestureLocation()

  override fun location(inView: HybridViewSpec) = touch.locate(inView)

  internal fun updateLocation(source: View, event: MotionEvent) {
    if (isEnabled) touch.update(source, event)
  }

  /** Called when the scroll view receives `ACTION_DOWN`, before its content does. */
  internal fun touchStarted(event: MotionEvent) {
    // Joining after the reset keeps the previous touch's end out of this touch's arbitration.
    arbiter?.remove(this)
    if (!isEnabled) {
      state = GestureRecognizerState.FAILED
      numberOfTouches = 0.0
      return
    }
    state = GestureRecognizerState.POSSIBLE
    numberOfTouches = event.pointerCount.toDouble()
    val current = TouchArbiter.of(scrollView)
    current?.add(this, scrollView)
  }

  /** Called for each move, with how far it went from `ACTION_DOWN`, in pixels. */
  internal fun moved(event: MotionEvent, dx: Float, dy: Float) {
    numberOfTouches = event.pointerCount.toDouble()
    when {
      state == GestureRecognizerState.BEGAN -> state = GestureRecognizerState.CHANGED
      // Like UIScrollView, a drag fails to scroll content that fits on both axes.
      state == GestureRecognizerState.POSSIBLE && hypot(dx, dy) > slop && !scrollView.canScrollContent() ->
        state = GestureRecognizerState.FAILED
    }
  }

  /** Whether the scroll view may start dragging now. */
  internal fun mayStart(): Boolean =
    isEnabled && state == GestureRecognizerState.POSSIBLE && arbitrate() == GestureDecision.BEGIN

  /** Whether the scroll view may keep handling a drag: it is already dragging, or may start now. */
  internal fun mayContinue(): Boolean = state.isActive || mayStart()

  /** Called when the scroll view starts dragging. [tookTouch] is true when it took the touch from its content. */
  internal fun started(tookTouch: Boolean) {
    if (!isEnabled || state != GestureRecognizerState.POSSIBLE) return
    if (tookTouch) arbiter?.scrollTookTouch(scrollView)
    state = GestureRecognizerState.BEGAN
  }

  /** Called after the scroll view dispatched `ACTION_UP` or `ACTION_CANCEL`. */
  internal fun touchEnded(event: MotionEvent) {
    val cancelled = event.actionMasked == MotionEvent.ACTION_CANCEL
    numberOfTouches = 0.0
    if (state.isActive) {
      if (cancelled) arbiter?.scrollLostTouch(scrollView, event)
      state = if (cancelled) GestureRecognizerState.CANCELLED else GestureRecognizerState.ENDED
    } else if (state == GestureRecognizerState.POSSIBLE) {
      state = GestureRecognizerState.FAILED
    }
  }

  // A drag the scroll view already took cannot go back to its content.
  override fun prevent() {
    if (state == GestureRecognizerState.POSSIBLE) state = GestureRecognizerState.FAILED
  }

  override fun dispose() {
    arbiter?.remove(this)
    super.dispose()
  }
}
