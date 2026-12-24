package com.margelo.nitro.renderer

import android.content.Context
import android.graphics.Canvas
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.HorizontalScrollView
import android.widget.ScrollView
import kotlin.math.abs

/**
 * Scrolls its content on both axes, like `UIScrollView`. `ScrollView` only scrolls vertically, so the content goes
 * into a `HorizontalScrollView`, this view's only direct child. A drag scrolls along one axis at a time.
 */
class NitroScrollView(context: Context) : ScrollView(context), GestureHost {
  override var observeTouch: ((MotionEvent) -> Unit)? = null

  override var touchArbiter: TouchArbiter? = null

  /** Called with the content offset in pixels when either axis scrolls. */
  var onContentOffsetChange: ((x: Int, y: Int) -> Unit)? = null

  /** Stands in for `UIScrollView.panGestureRecognizer`. */
  val scrollPan = HybridScrollPanGestureRecognizer(this)

  private val horizontal = HorizontalScroller(context)
  private var downX = 0f
  private var downY = 0f

  /** Whether a drag scrolled or overscrolled the view during the current `onTouchEvent`. */
  private var dragged = false

  init {
    horizontal.clipChildren = false
    horizontal.clipToPadding = false
    // This view draws the horizontal indicator, so it stays at the bottom of the viewport instead of the content.
    horizontal.isHorizontalScrollBarEnabled = false
    super.addView(horizontal, -1, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
  }

  override fun addView(child: View) = horizontal.addView(child)

  override fun addView(child: View, index: Int) = horizontal.addView(child, index)

  override fun addView(child: View, params: ViewGroup.LayoutParams) = horizontal.addView(child, params)

  override fun addView(child: View, index: Int, params: ViewGroup.LayoutParams) =
    horizontal.addView(child, index, params)

  override fun removeView(view: View) {
    if (view.parent === horizontal) horizontal.removeView(view) else super.removeView(view)
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (!isEnabled) return false
    if (scrollPan.arbiter?.deliveredAction != event.actionMasked) scrollPan.updateLocation(this, event)
    return dispatchObserved(event) { dispatchScrolling(it) }
  }

  private fun dispatchScrolling(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        downX = event.x
        downY = event.y
        scrollPan.touchStarted(event)
      }
      MotionEvent.ACTION_MOVE -> {
        if (scrollPan.state != GestureRecognizerState.FAILED) {
          scrollPan.moved(event, event.x - downX, event.y - downY)
        }
        return super.dispatchTouchEvent(event)
      }
    }
    try {
      return super.dispatchTouchEvent(event)
    } finally {
      val action = event.actionMasked
      if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) scrollPan.touchEnded(event)
    }
  }

  internal fun canScrollContent() = canScrollVertically(1) || canScrollVertically(-1) || horizontal.scrolls

  override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
    // ScrollView also takes ACTION_DOWN while a fling runs. A disabled pan leaves every touch to the content.
    if (!scrollPan.isEnabled) return false
    if (event.actionMasked == MotionEvent.ACTION_MOVE) {
      // ScrollView takes any drag past the touch slop vertically. Leave mostly sideways drags to the content scroller.
      if (horizontal.scrolls && abs(event.x - downX) > abs(event.y - downY)) return false
      if (!scrollPan.mayStart()) return false
    }
    val intercepted = super.onInterceptTouchEvent(event)
    if (intercepted) scrollPan.started(tookTouch = event.actionMasked == MotionEvent.ACTION_MOVE)
    return intercepted
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    if (!scrollPan.isEnabled) return false
    // A drag that starts on the scroll view itself waits for, or loses to, gestures here and in its ancestors.
    if (event.actionMasked == MotionEvent.ACTION_MOVE && !scrollPan.mayContinue()) return true
    dragged = false
    val handled = super.onTouchEvent(event)
    if (dragged) scrollPan.started(tookTouch = false)
    return handled
  }

  override fun onOverScrolled(scrollX: Int, scrollY: Int, clampedX: Boolean, clampedY: Boolean) {
    super.onOverScrolled(scrollX, scrollY, clampedX, clampedY)
    dragged = true
  }

  override fun computeHorizontalScrollRange() = horizontal.horizontalRange()

  override fun computeHorizontalScrollOffset() = horizontal.horizontalOffset()

  override fun computeHorizontalScrollExtent() = horizontal.horizontalExtent()

  override fun onScrollChanged(left: Int, top: Int, oldLeft: Int, oldTop: Int) {
    super.onScrollChanged(left, top, oldLeft, oldTop)
    reportContentOffset()
  }

  internal fun horizontalOffsetChanged() {
    awakenScrollBars()
    reportContentOffset()
  }

  // The horizontal offset lives on the content scroller, the vertical one on this view.
  private fun reportContentOffset() {
    onContentOffsetChange?.invoke(horizontal.scrollX, scrollY)
  }

  // clipChildren only clips each child to its own bounds, so clip the content at this view's edge.
  // The canvas is in scrolled content coordinates here.
  override fun dispatchDraw(canvas: Canvas) {
    if ((tag as? ViewState)?.clipsContent != true) {
      super.dispatchDraw(canvas)
      return
    }
    val save = canvas.save()
    canvas.clipRect(scrollX, scrollY, scrollX + width, scrollY + height)
    super.dispatchDraw(canvas)
    canvas.restoreToCount(save)
  }
}

private class HorizontalScroller(context: Context) : HorizontalScrollView(context) {
  /** Whether the content is wider than the viewport, or is scrolled. */
  val scrolls: Boolean
    get() = canScrollHorizontally(1) || canScrollHorizontally(-1)

  private val scrollPan: HybridScrollPanGestureRecognizer?
    get() = (parent as? NitroScrollView)?.scrollPan

  /** Whether a drag scrolled or overscrolled the view during the current `onTouchEvent`. */
  private var dragged = false

  // HorizontalScrollView takes sideways drags even when the content fits, which would block vertical scrolling and
  // sideways gestures in the content.
  override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
    val pan = scrollPan
    if (!scrolls || pan?.isEnabled == false) return false
    if (event.actionMasked == MotionEvent.ACTION_MOVE && pan != null && !pan.mayStart()) return false
    val intercepted = super.onInterceptTouchEvent(event)
    if (intercepted) pan?.started(tookTouch = event.actionMasked == MotionEvent.ACTION_MOVE)
    return intercepted
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    val pan = scrollPan
    if (!scrolls || pan?.isEnabled == false) return false
    if (event.actionMasked == MotionEvent.ACTION_MOVE && pan?.mayContinue() == false) return true
    dragged = false
    val handled = super.onTouchEvent(event)
    if (dragged) pan?.started(tookTouch = false)
    return handled
  }

  override fun onOverScrolled(scrollX: Int, scrollY: Int, clampedX: Boolean, clampedY: Boolean) {
    super.onOverScrolled(scrollX, scrollY, clampedX, clampedY)
    dragged = true
  }

  override fun onScrollChanged(left: Int, top: Int, oldLeft: Int, oldTop: Int) {
    super.onScrollChanged(left, top, oldLeft, oldTop)
    (parent as? NitroScrollView)?.horizontalOffsetChanged()
  }

  fun horizontalRange() = computeHorizontalScrollRange()

  fun horizontalOffset() = computeHorizontalScrollOffset()

  fun horizontalExtent() = computeHorizontalScrollExtent()
}
