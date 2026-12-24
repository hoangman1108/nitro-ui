package com.margelo.nitro.renderer

import android.graphics.Matrix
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
  override var shouldRecognizeSimultaneouslyWith: GestureRelationCallback<HybridPanGestureRecognizerSpec>? = null
  override var shouldRequireFailureOf: GestureRelationCallback<HybridPanGestureRecognizerSpec>? = null
  override var shouldBeRequiredToFailBy: GestureRelationCallback<HybridPanGestureRecognizerSpec>? = null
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

  /** The view of the touch in progress. */
  private var touchView: HybridViewSpec? = null

  /** Whether the drag crossed the touch slop while a gesture this one requires to fail was possible. */
  private var waiting = false

  private val touch = GestureLocation()
  private var tracker: VelocityTracker? = null
  private var downTime = 0L
  private val toRoot = Matrix()
  private val point = FloatArray(2)
  private var offsetX = 0f
  private var offsetY = 0f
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

  override fun location(inView: HybridViewSpec) = touch.locate(inView)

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

  override fun onTouch(host: ViewState, event: MotionEvent) {
    if (!isEnabled) {
      cancel(host.owner)
      return
    }
    val view = host.view
    val density = view.resources.displayMetrics.density
    val action = event.actionMasked
    val pointerChange = action == MotionEvent.ACTION_POINTER_DOWN || action == MotionEvent.ACTION_POINTER_UP
    val changing = if (pointerChange) event.actionIndex else -1
    numberOfTouches = (event.pointerCount - if (action == MotionEvent.ACTION_POINTER_UP) 1 else 0).toDouble()
    touch.update(view, event)
    updateTransform(view, event)
    when (action) {
      MotionEvent.ACTION_DOWN -> {
        tracker?.recycle()
        tracker = VelocityTracker.obtain()
        downTime = event.downTime
        touchView = host.owner
        state = GestureRecognizerState.POSSIBLE
        rebase(event, -1, density)
      }
      MotionEvent.ACTION_POINTER_DOWN -> {
        if (state.isActive) track(event, changing, density)
        rebase(event, -1, density)
      }
      MotionEvent.ACTION_POINTER_UP -> {
        if (state.isActive) track(event, -1, density)
        if (state.isActive && numberOfTouches < minimumNumberOfTouches) {
          emit(GestureRecognizerState.ENDED, host.owner)
          return
        }
        rebase(event, changing, density)
      }
      MotionEvent.ACTION_MOVE -> {
        track(event, -1, density)
        if (numberOfTouches > maximumNumberOfTouches) {
          cancel(host.owner)
          return
        }
        if (numberOfTouches < minimumNumberOfTouches) return
        val slop = ViewConfiguration.get(view.context).scaledTouchSlop / density
        if (state == GestureRecognizerState.POSSIBLE && !waiting && hypot(dx, dy) > slop) begin(host.owner)
        else if (state.isActive) emit(GestureRecognizerState.CHANGED, host.owner)
      }
      MotionEvent.ACTION_UP -> {
        if (state.isActive) emit(GestureRecognizerState.ENDED, host.owner)
        else if (state == GestureRecognizerState.POSSIBLE) state = GestureRecognizerState.FAILED
        endTouch()
      }
      MotionEvent.ACTION_CANCEL -> cancel(host.owner)
    }
  }

  private fun begin(view: HybridViewSpec) {
    when (arbitrate()) {
      GestureDecision.WAIT -> {
        waiting = true
        return
      }
      GestureDecision.FAIL -> {
        waiting = false
        state = GestureRecognizerState.FAILED
        return
      }
      GestureDecision.BEGIN -> waiting = false
    }
    val accepted = shouldBegin(view, gestureRecognizerShouldBegin)
    if (!accepted) {
      state = GestureRecognizerState.FAILED
      return
    }
    emit(GestureRecognizerState.BEGAN, view)
  }

  /**
   * Moves the start so the translation carries on from the new set of fingers. Before the pan begins it restarts from
   * zero, so the slop counts from the moment enough fingers are down.
   */
  private fun rebase(event: MotionEvent, skip: Int, density: Float) {
    updateFocus(event, skip, -1)
    if (!state.isActive) {
      dx = 0.0
      dy = 0.0
      waiting = false
      tracker?.clear()
    }
    startX = focusX - (dx * density).toFloat()
    startY = focusY - (dy * density).toFloat()
    if (!state.isActive) addVelocitySample(MotionEvent.ACTION_DOWN, event.eventTime)
  }

  private fun track(event: MotionEvent, skip: Int, density: Float) {
    for (sample in 0 until event.historySize) {
      updateFocus(event, skip, sample)
      addVelocitySample(MotionEvent.ACTION_MOVE, event.getHistoricalEventTime(sample))
    }
    updateFocus(event, skip, -1)
    addVelocitySample(MotionEvent.ACTION_MOVE, event.eventTime)
    dx = (focusX - startX) / density.toDouble()
    dy = (focusY - startY) / density.toDouble()
    val tracker = tracker ?: return
    tracker.computeCurrentVelocity(1000)
    vx = tracker.xVelocity / density.toDouble()
    vy = tracker.yVelocity / density.toDouble()
  }

  /** Feeds the translation itself to the tracker, so a finger that just landed doesn't drag the velocity down. */
  private fun addVelocitySample(action: Int, time: Long) {
    val sample = MotionEvent.obtain(downTime, time, action, focusX - startX, focusY - startY, 0)
    tracker?.addMovement(sample)
    sample.recycle()
  }

  /**
   * Finds how the host's coordinates map to the screen. getRawX(index) needs API 29, and pointer 0's raw-to-local
   * offset alone is wrong for the other pointers once the host or an ancestor is scaled or rotated.
   */
  private fun updateTransform(view: View, event: MotionEvent) {
    toRoot.reset()
    var current = view
    while (true) {
      toRoot.postConcat(current.matrix)
      toRoot.postTranslate(current.left.toFloat(), current.top.toFloat())
      val parent = current.parent as? View ?: break
      toRoot.postTranslate(-parent.scrollX.toFloat(), -parent.scrollY.toFloat())
      current = parent
    }
    point[0] = event.x
    point[1] = event.y
    toRoot.mapPoints(point)
    offsetX = event.rawX - point[0]
    offsetY = event.rawY - point[1]
  }

  /** Averages the screen position of every pointer except [skip] at a history [sample], or now when it is -1. */
  private fun updateFocus(event: MotionEvent, skip: Int, sample: Int) {
    var sumX = 0f
    var sumY = 0f
    var count = 0
    for (index in 0 until event.pointerCount) {
      if (index == skip) continue
      sumX += if (sample < 0) event.getX(index) else event.getHistoricalX(index, sample)
      sumY += if (sample < 0) event.getY(index) else event.getHistoricalY(index, sample)
      count++
    }
    require(count > 0) { "A pan needs at least one pointer that stays down." }
    point[0] = sumX / count
    point[1] = sumY / count
    toRoot.mapPoints(point)
    focusX = point[0] + offsetX
    focusY = point[1] + offsetY
  }

  override fun relates(relation: GestureRelation, other: HybridGestureRecognizerSpec) =
    when (relation) {
      GestureRelation.RECOGNIZE_SIMULTANEOUSLY -> relate(shouldRecognizeSimultaneouslyWith, other)
      GestureRelation.REQUIRE_FAILURE_OF -> relate(shouldRequireFailureOf, other)
      GestureRelation.BE_REQUIRED_TO_FAIL_BY -> relate(shouldBeRequiredToFailBy, other)
    }

  override fun retry() {
    val view = touchView ?: return
    if (waiting && state == GestureRecognizerState.POSSIBLE) begin(view)
  }

  override fun prevent() {
    state = GestureRecognizerState.FAILED
    endTouch()
  }

  override fun cancel(view: HybridViewSpec) {
    if (state.isActive) emit(GestureRecognizerState.CANCELLED, view)
    else state = GestureRecognizerState.FAILED
    endTouch()
  }

  private fun endTouch() {
    waiting = false
    touchView = null
    tracker?.recycle()
    tracker = null
    numberOfTouches = 0.0
  }

  override fun dispose() {
    gestureRecognizerShouldBegin = null
    onPan = null
    shouldRecognizeSimultaneouslyWith = null
    shouldRequireFailureOf = null
    shouldBeRequiredToFailBy = null
    arbiter?.remove(this)
    touchView = null
    isEnabled = false
    tracker?.recycle()
    tracker = null
    super.dispose()
  }

  companion object : HybridPanGestureRecognizerSpec.Companion {
    override fun constructor() = HybridPanGestureRecognizer()
  }
}
