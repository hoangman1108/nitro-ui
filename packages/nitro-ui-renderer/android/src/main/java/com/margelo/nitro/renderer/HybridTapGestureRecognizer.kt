package com.margelo.nitro.renderer

import android.view.MotionEvent
import android.view.ViewConfiguration
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import com.margelo.nitro.core.createMainHandler
import kotlin.math.hypot

class HybridTapGestureRecognizer : HybridTapGestureRecognizerSpec(), AndroidGesture {
  override var numberOfTapsRequired = 1.0
  override var numberOfTouchesRequired = 1.0
  override var gestureRecognizerShouldBegin: Callback<(HybridTapGestureRecognizerSpec, HybridViewSpec) -> Boolean>? = null
  override var shouldRecognizeSimultaneouslyWith: GestureRelationCallback<HybridTapGestureRecognizerSpec>? = null
  override var shouldRequireFailureOf: GestureRelationCallback<HybridTapGestureRecognizerSpec>? = null
  override var shouldBeRequiredToFailBy: GestureRelationCallback<HybridTapGestureRecognizerSpec>? = null
  override var onTap: Callback<(HybridTapGestureRecognizerSpec, HybridViewSpec) -> Unit>? = null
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

  private val handler = createMainHandler()
  private val touch = GestureLocation()
  private var x = 0f
  private var y = 0f
  private var taps = 0
  private var lastUp = 0L
  private var maxTouches = 0

  /** The view of a tap that waits for another gesture to fail. */
  private var waitingView: HybridViewSpec? = null

  // Like UIKit, a tap that needs more taps fails when the next one does not start in time.
  private val failAfterTimeout = Runnable { if (state == GestureRecognizerState.POSSIBLE) fail() }

  override fun location(inView: HybridViewSpec) = touch.locate(inView)

  override fun onTouch(host: ViewState, event: MotionEvent) {
    if (!isEnabled) {
      cancel(host.owner)
      return
    }
    numberOfTouches = event.pointerCount.toDouble()
    // Recognition happens on the final up. Keep the centroid from when all fingers were still present.
    if (numberOfTouches == numberOfTouchesRequired) {
      touch.update(host.view, event, includeLifted = true)
    }
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        handler.removeCallbacks(failAfterTimeout)
        waitingView = null
        if (event.eventTime - lastUp > ViewConfiguration.getDoubleTapTimeout()) taps = 0
        state = GestureRecognizerState.POSSIBLE
        x = event.x
        y = event.y
        maxTouches = 1
      }
      MotionEvent.ACTION_POINTER_DOWN -> maxTouches = maxOf(maxTouches, event.pointerCount)
      MotionEvent.ACTION_POINTER_UP -> {
        // When the first finger lifts, the next move's index zero belongs to another finger.
        if (event.actionIndex == 0) {
          x = event.getX(1)
          y = event.getY(1)
        }
      }
      MotionEvent.ACTION_MOVE -> {
        val distance = hypot(event.x - x, event.y - y)
        val slop = ViewConfiguration.get(host.view.context).scaledTouchSlop
        if (distance > slop && state == GestureRecognizerState.POSSIBLE) fail()
      }
      MotionEvent.ACTION_UP -> {
        val duration = event.eventTime - event.downTime
        val completesTap =
          state == GestureRecognizerState.POSSIBLE &&
            duration <= ViewConfiguration.getLongPressTimeout() &&
            maxTouches.toDouble() == numberOfTouchesRequired
        if (completesTap) {
          taps++
          lastUp = event.eventTime
          if (taps.toDouble() == numberOfTapsRequired) {
            taps = 0
            recognize(host.owner)
          } else {
            handler.postDelayed(failAfterTimeout, ViewConfiguration.getDoubleTapTimeout().toLong())
          }
        } else if (state == GestureRecognizerState.POSSIBLE) {
          fail()
        }
        numberOfTouches = 0.0
      }
      MotionEvent.ACTION_CANCEL -> cancel(host.owner)
    }
  }

  override fun onClick(view: HybridViewSpec): Boolean {
    if (!isEnabled || numberOfTapsRequired != 1.0 || numberOfTouchesRequired != 1.0) return false
    val host = ViewState.of(view)
    touch.center(host.view)
    state = GestureRecognizerState.POSSIBLE
    return recognize(view)
  }

  private fun recognize(view: HybridViewSpec): Boolean {
    when (arbitrate()) {
      GestureDecision.WAIT -> {
        waitingView = view
        return false
      }
      GestureDecision.FAIL -> {
        fail()
        return false
      }
      GestureDecision.BEGIN -> waitingView = null
    }
    val accepted = shouldBegin(view, gestureRecognizerShouldBegin)
    if (!accepted) {
      fail()
      return false
    }
    state = GestureRecognizerState.ENDED
    onTap?.callOnUI(this, view)
    return true
  }

  override fun relates(relation: GestureRelation, other: HybridGestureRecognizerSpec) =
    when (relation) {
      GestureRelation.RECOGNIZE_SIMULTANEOUSLY -> relate(shouldRecognizeSimultaneouslyWith, other)
      GestureRelation.REQUIRE_FAILURE_OF -> relate(shouldRequireFailureOf, other)
      GestureRelation.BE_REQUIRED_TO_FAIL_BY -> relate(shouldBeRequiredToFailBy, other)
    }

  // Like UIKit, a tap does not fail a tap that needs more taps, so a double tap still recognizes after a single tap.
  override fun canPrevent(other: ArbitratedGesture) =
    other !is HybridTapGestureRecognizer || other.numberOfTapsRequired <= numberOfTapsRequired

  override fun retry() {
    val view = waitingView ?: return
    if (state == GestureRecognizerState.POSSIBLE) recognize(view)
  }

  override fun prevent() = fail()

  private fun fail() {
    reset()
    state = GestureRecognizerState.FAILED
  }

  override fun cancel(view: HybridViewSpec) {
    reset()
    state = GestureRecognizerState.CANCELLED
  }

  private fun reset() {
    handler.removeCallbacks(failAfterTimeout)
    waitingView = null
    numberOfTouches = 0.0
    taps = 0
  }

  override fun dispose() {
    gestureRecognizerShouldBegin = null
    shouldRecognizeSimultaneouslyWith = null
    shouldRequireFailureOf = null
    shouldBeRequiredToFailBy = null
    onTap = null
    isEnabled = false
    reset()
    arbiter?.remove(this)
    super.dispose()
  }

  companion object : HybridTapGestureRecognizerSpec.Companion {
    override fun constructor() = HybridTapGestureRecognizer()
  }
}
