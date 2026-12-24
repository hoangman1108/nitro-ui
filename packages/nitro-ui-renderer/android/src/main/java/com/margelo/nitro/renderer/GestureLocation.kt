package com.margelo.nitro.renderer

import android.graphics.Matrix
import android.view.MotionEvent
import android.view.View

/** The host can move between a touch and recognition, so keep the position in window pixels. */
internal class GestureLocation {
  private var windowX = 0f
  private var windowY = 0f

  fun update(view: View, event: MotionEvent, includeLifted: Boolean = false) {
    val count = event.pointerCount
    if (count == 1) {
      store(view, event.x, event.y)
      return
    }
    val lifting = event.actionMasked == MotionEvent.ACTION_POINTER_UP
    val excluded = if (lifting && !includeLifted) event.actionIndex else -1
    var x = 0f
    var y = 0f
    for (index in 0 until count) {
      if (index == excluded) continue
      x += event.getX(index)
      y += event.getY(index)
    }
    val touches = if (excluded < 0) count else count - 1
    store(view, x / touches, y / touches)
  }

  /** Activations without a touch, such as from TalkBack, happen at the view's center. */
  fun center(view: View) {
    store(view, view.width / 2f, view.height / 2f)
  }

  private fun store(view: View, x: Float, y: Float) {
    view.getMatrixToWindow(matrix)
    point[0] = x
    point[1] = y
    matrix.mapPoints(point)
    windowX = point[0]
    windowY = point[1]
  }

  fun locate(target: HybridViewSpec): Point {
    val state = ViewState.of(target)
    state.view.getMatrixToWindow(matrix)
    val invertible = matrix.invert(inverse)
    require(invertible) { "Cannot resolve gesture coordinates in a view with zero scale." }
    point[0] = windowX
    point[1] = windowY
    inverse.mapPoints(point)
    val density = state.density.toDouble()
    return Point(point[0] / density, point[1] / density)
  }

  companion object {
    // Shared scratch space for the main thread.
    private val matrix = Matrix()
    private val inverse = Matrix()
    private val point = FloatArray(2)
  }
}
