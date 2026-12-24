package com.margelo.nitro.renderer

import androidx.annotation.Keep
import com.facebook.jni.HybridData

/** The layout engine's node for one native view. A [ViewState] creates and owns it. */
@Keep
class LayoutNode internal constructor(scale: Float, private val measure: Measure?, owner: ViewState) {
  private val mHybridData = initHybrid(scale, measure, owner)
  val pointer: Double = pointerNative()

  /** Measures a view whose content has a size of its own. Pass one to [ViewState]. */
  @Keep
  fun interface Measure {
    /**
     * Returns the size of the view's content in points, packed with [measuredSize].
     *
     * The layout engine passes the space it has for the content in points, without the node's padding and border.
     * [MEASURE_EXACTLY] fixes that dimension and [MEASURE_AT_MOST] limits it. With [MEASURE_UNDEFINED] the
     * dimension is open and its value has no meaning. Called on the main thread during layout.
     */
    fun measure(width: Float, widthMode: Int, height: Float, heightMode: Int): Long
  }

  companion object {
    const val MEASURE_UNDEFINED = 0
    const val MEASURE_EXACTLY = 1
    const val MEASURE_AT_MOST = 2

    /** Packs a size in points into the value that [Measure.measure] returns. */
    fun measuredSize(width: Float, height: Float): Long {
      val rawWidth = width.toRawBits()
      val widthBits = rawWidth.toLong()
      val rawHeight = height.toRawBits()
      val heightBits = rawHeight.toLong() and 0xffffffffL
      return (widthBits shl 32) or heightBits
    }
  }

  /**
   * Discards the measured size, so the next layout pass calls [Measure.measure] again.
   *
   * Call it when content that changes the size changes. The renderer runs layout at the end of each React update.
   * For a change outside a React update, such as typing, call [ViewState.invalidateLayout] instead.
   */
  fun markDirty() = markDirtyNative()

  /** Lays out the tree that holds this node with the viewport of its last layout pass, if a node in it is dirty. */
  internal fun layoutIfNeeded() = layoutIfNeededNative()

  fun setScale(scale: Float) = setScaleNative(scale)

  /** Sets root dimensions in points; Float.NaN leaves an axis content-sized. */
  fun setLayoutConstraints(width: Float, height: Float) = setLayoutConstraintsNative(width, height)

  /** The combined border and padding on the top, right, bottom and left edges. */
  fun readInsets(values: FloatArray) = readInsetsNative(values)

  private external fun initHybrid(scale: Float, measure: Measure?, owner: ViewState): HybridData

  private external fun pointerNative(): Double

  private external fun markDirtyNative()

  private external fun layoutIfNeededNative()

  private external fun setScaleNative(scale: Float)

  private external fun setLayoutConstraintsNative(width: Float, height: Float)

  private external fun readInsetsNative(values: FloatArray)
}
