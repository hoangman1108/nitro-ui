package com.margelo.nitro.renderer

import android.view.MotionEvent
import android.view.ViewConfiguration
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import com.margelo.nitro.core.createMainHandler
import java.lang.ref.WeakReference
import kotlin.math.hypot

class HybridLongPressGestureRecognizer : HybridLongPressGestureRecognizerSpec(), AndroidGesture {
  override var minimumPressDuration = 0.5
  override var allowableMovement = 10.0
  override var numberOfTapsRequired = 0.0
  override var numberOfTouchesRequired = 1.0
  override var gestureRecognizerShouldBegin: Callback<(HybridLongPressGestureRecognizerSpec, HybridViewSpec) -> Boolean>? = null
  override var onLongPress: Callback<(HybridLongPressGestureRecognizerSpec, HybridViewSpec) -> Unit>? = null
  override var shouldRecognizeSimultaneouslyWith: GestureRelationCallback<HybridLongPressGestureRecognizerSpec>? = null
  override var shouldRequireFailureOf: GestureRelationCallback<HybridLongPressGestureRecognizerSpec>? = null
  override var shouldBeRequiredToFailBy: GestureRelationCallback<HybridLongPressGestureRecognizerSpec>? = null
  override var arbiter: TouchArbiter? = null
  override val recognizer get() = this
  override var isEnabled = true
  override var numberOfTouches = 0.0
    private set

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
  private var pendingView: WeakReference<HybridViewSpec>? = null

  /** The view of a press that waits for another gesture to fail. */
  private var waitingView: WeakReference<HybridViewSpec>? = null
  private val pendingBegin = Runnable {
    val view = pendingView?.get() ?: return@Runnable
    pendingView = null
    if (isEnabled && state == GestureRecognizerState.POSSIBLE && numberOfTouches == numberOfTouchesRequired)
      begin(view)
  }

  private fun begin(view: HybridViewSpec): Boolean {
    when (arbitrate()) {
      GestureDecision.WAIT -> {
        waitingView = WeakReference(view)
        return false
      }
      GestureDecision.FAIL -> {
        waitingView = null
        taps = 0
        state = GestureRecognizerState.FAILED
        return false
      }
      GestureDecision.BEGIN -> waitingView = null
    }
    val accepted = shouldBegin(view, gestureRecognizerShouldBegin)
    if (!accepted) {
      taps = 0
      state = GestureRecognizerState.FAILED
      return false
    }
    emit(GestureRecognizerState.BEGAN, view)
    return true
  }

  private fun emit(next: GestureRecognizerState, view: HybridViewSpec) {
    state = next
    onLongPress?.callOnUI(this, view)
  }

  override fun location(inView: HybridViewSpec) = touch.locate(inView)

  override fun onTouch(host: ViewState, event: MotionEvent) {
    if (!isEnabled) {
      cancel(host.owner)
      return
    }
    numberOfTouches = event.pointerCount.toDouble()
    touch.update(host.view, event)
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        if (event.eventTime - lastUp > ViewConfiguration.getDoubleTapTimeout()) taps = 0
        x = event.x
        y = event.y
        state = GestureRecognizerState.POSSIBLE
        if (taps.toDouble() == numberOfTapsRequired) {
          val finiteDuration = minimumPressDuration.isFinite()
          require(finiteDuration && minimumPressDuration >= 0) {
            "minimumPressDuration must be finite and nonnegative."
          }
          val delay = (minimumPressDuration * 1000).toLong()
          if (delay == 0L && numberOfTouches == numberOfTouchesRequired) {
            begin(host.owner)
          } else {
            pendingView = WeakReference(host.owner)
            handler.postDelayed(pendingBegin, delay)
          }
        }
      }
      MotionEvent.ACTION_MOVE -> {
        if (state == GestureRecognizerState.POSSIBLE) {
          val movement = hypot(event.x - x, event.y - y) / host.density
          if (movement > allowableMovement) cancel(host.owner)
        } else if (state.isActive) {
          emit(GestureRecognizerState.CHANGED, host.owner)
        }
      }
      MotionEvent.ACTION_UP -> {
        cancelPendingBegin()
        if (state == GestureRecognizerState.BEGAN || state == GestureRecognizerState.CHANGED) {
          emit(GestureRecognizerState.ENDED, host.owner)
          taps = 0
        } else if (state == GestureRecognizerState.POSSIBLE) {
          taps++
          lastUp = event.eventTime
          state = GestureRecognizerState.FAILED
        }
        numberOfTouches = 0.0
      }
      MotionEvent.ACTION_POINTER_UP, MotionEvent.ACTION_CANCEL -> cancel(host.owner)
    }
  }

  override fun relates(relation: GestureRelation, other: HybridGestureRecognizerSpec) =
    when (relation) {
      GestureRelation.RECOGNIZE_SIMULTANEOUSLY -> relate(shouldRecognizeSimultaneouslyWith, other)
      GestureRelation.REQUIRE_FAILURE_OF -> relate(shouldRequireFailureOf, other)
      GestureRelation.BE_REQUIRED_TO_FAIL_BY -> relate(shouldBeRequiredToFailBy, other)
    }

  override fun retry() {
    val view = waitingView?.get() ?: return
    if (state == GestureRecognizerState.POSSIBLE) begin(view)
  }

  override fun prevent() {
    cancelPendingBegin()
    taps = 0
    state = GestureRecognizerState.FAILED
  }

  override fun onClick(view: HybridViewSpec): Boolean {
    if (minimumPressDuration != 0.0) return false
    return onLongClick(view)
  }

  override fun onLongClick(view: HybridViewSpec): Boolean {
    if (!isEnabled || numberOfTapsRequired != 0.0 || numberOfTouchesRequired != 1.0) return false
    val host = ViewState.of(view)
    touch.center(host.view)
    state = GestureRecognizerState.POSSIBLE
    val accepted = begin(view)
    if (!accepted) return false
    emit(GestureRecognizerState.ENDED, view)
    return true
  }

  override fun cancel(view: HybridViewSpec) {
    cancelPendingBegin()
    if (state == GestureRecognizerState.BEGAN || state == GestureRecognizerState.CHANGED)
      emit(GestureRecognizerState.CANCELLED, view)
    else state = GestureRecognizerState.FAILED
    numberOfTouches = 0.0
  }

  private fun cancelPendingBegin() {
    pendingView = null
    waitingView = null
    handler.removeCallbacks(pendingBegin)
  }

  override fun dispose() {
    gestureRecognizerShouldBegin = null
    shouldRecognizeSimultaneouslyWith = null
    shouldRequireFailureOf = null
    shouldBeRequiredToFailBy = null
    onLongPress = null
    isEnabled = false
    cancelPendingBegin()
    arbiter?.remove(this)
    super.dispose()
  }

  companion object : HybridLongPressGestureRecognizerSpec.Companion {
    override fun constructor() = HybridLongPressGestureRecognizer()
  }
}
