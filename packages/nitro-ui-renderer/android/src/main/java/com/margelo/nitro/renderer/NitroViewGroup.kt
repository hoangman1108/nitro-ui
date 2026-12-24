package com.margelo.nitro.renderer

import android.content.Context
import android.graphics.Canvas
import android.graphics.RectF
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import androidx.annotation.RequiresApi
import kotlin.math.roundToInt

open class NitroViewGroup(context: Context) : ViewGroup(context), GestureHost {
  private var shadows: BoxShadowRenderer? = null
  internal val hasBoxShadows: Boolean get() = shadows != null
  private var contentClip: ContentClip? = null

  internal fun setBoxShadows(options: Array<BoxShadowOptions>, useRenderEffectForOutsets: Boolean) {
    if (options.isEmpty()) {
      if (shadows == null) return
      shadows = null
    } else {
      if (!HybridApplication.supportsShadows) {
        throw UnsupportedOperationException("Shadows require Android 12 (API 31) or newer.")
      }
      if (shadows?.matches(options, useRenderEffectForOutsets) == true) return
      shadows = BoxShadowRenderer(options, useRenderEffectForOutsets)
      paintAlpha = (alpha * 255).toInt()
    }
    val state = tag as ViewState
    state.updateClipping()
    invalidate()
  }

  @RequiresApi(31)
  internal fun includeBoxShadowBounds(bounds: RectF) {
    val renderer = shadows ?: return
    val state = tag as ViewState
    renderer.update(width, height, state)
    bounds.union(renderer.visualBounds)
  }

  private var paintAlpha = 255

  override fun onDescendantInvalidated(child: View, target: View) {
    // A transform can change an overflow-visible child's extent without rerecording its parent.
    if (shadows != null && paintAlpha < 255) {
      val state = tag as? ViewState
      if (state?.clipsContent == false) invalidate()
    }
    super.onDescendantInvalidated(child, target)
  }

  override fun onSetAlpha(alpha: Int): Boolean {
    if (shadows == null) return super.onSetAlpha(alpha)
    paintAlpha = alpha
    return true
  }

  override fun draw(canvas: Canvas) {
    val renderer = shadows
    if (renderer == null || !HybridApplication.supportsShadows) {
      super.draw(canvas)
      return
    }
    val state = tag as ViewState
    requireShadowCanvas(canvas)
    renderer.update(width, height, state)
    // Android's implicit alpha layer is bounded by the layout frame, cropping the outset.
    val save = if (paintAlpha < 255) {
      val bounds = renderer.opacityBounds(this, state)
      canvas.saveLayerAlpha(bounds, paintAlpha)
    } else 0
    renderer.drawOutsets(canvas)
    super.draw(canvas)
    if (save != 0) canvas.restoreToCount(save)
  }

  override fun dispatchDraw(canvas: Canvas) {
    val renderer = shadows
    if (renderer != null && HybridApplication.supportsShadows) {
      renderer.drawInsets(canvas)
    }
    val state = tag as? ViewState
    if (state?.clipsContent != true) {
      super.dispatchDraw(canvas)
      return
    }
    val save = canvas.save()
    if (state.cornerPixels.any { it > 0f } && !clipToOutline) {
      val clip = contentClip ?: ContentClip().also { contentClip = it }
      clip.apply(canvas, width, height, state.cornerPixels)
    } else {
      canvas.clipRect(0, 0, width, height)
    }
    super.dispatchDraw(canvas)
    canvas.restoreToCount(save)
  }

  // Lists can defer their cell layout beyond the normal View layout pass.
  internal open val hasPendingLayout: Boolean get() = false

  override var observeTouch: ((MotionEvent) -> Unit)? = null

  override var touchArbiter: TouchArbiter? = null

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (!isEnabled) return false
    return dispatchObserved(event) { super.dispatchTouchEvent(it) }
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    if (observeTouch != null) return true
    return super.onTouchEvent(event)
  }

  init {
    clipChildren = false
    clipToPadding = false
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val state = tag as ViewState
    val desiredWidth = state.layoutFrame.width
    val desiredHeight = state.layoutFrame.height
    val density = resources.displayMetrics.density
    val width =
      if (MeasureSpec.getMode(widthMeasureSpec) == MeasureSpec.UNSPECIFIED)
        (desiredWidth * density).roundToInt()
      else MeasureSpec.getSize(widthMeasureSpec)
    val height =
      if (MeasureSpec.getMode(heightMeasureSpec) == MeasureSpec.UNSPECIFIED)
        (desiredHeight * density).roundToInt()
      else MeasureSpec.getSize(heightMeasureSpec)
    setMeasuredDimension(width, height)
    val framed = framedView
    if (framed != null) {
      // Views get their frames parent first, so the children still have the frames from before this update.
      // A TextView measured at a width of 0 puts one character on each line, which is slow for long text.
      if (framed !== this && isLayoutRequested) deferredLayouts.add(this)
      return
    }
    for (index in 0 until childCount) {
      val child = getChildAt(index)
      val state = child.tag as ViewState
      val widthSpec = MeasureSpec.makeMeasureSpec(state.pixelWidth, MeasureSpec.EXACTLY)
      val heightSpec = MeasureSpec.makeMeasureSpec(state.pixelHeight, MeasureSpec.EXACTLY)
      child.measure(widthSpec, heightSpec)
    }
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    val framed = framedView
    // Below the framed view the children were not measured. They keep their layout requests for the traversal
    // that measures them.
    if (framed != null && framed !== this) return
    for (index in 0 until childCount) {
      val child = getChildAt(index)
      val state = child.tag as ViewState
      val x = state.pixelLeft
      val y = state.pixelTop
      // Laying out a child clears its layout request. A new child gets its own frame next. A group that was laid
      // out before has its request for a view below it, which this pass does not reach.
      if (framed != null && state.wasLaidOut && child is ViewGroup && child.isLayoutRequested) {
        deferredLayouts.add(child)
      }
      state.wasLaidOut = true
      child.layout(x, y, x + child.measuredWidth, y + child.measuredHeight)
    }
  }

  internal companion object {
    /** The view `ViewState.setFrame` is measuring and laying out, on the UI thread. */
    var framedView: View? = null

    /** Views below the framed view whose layout request this pass cleared without reaching their children. */
    val deferredLayouts = ArrayList<View>()
  }
}
