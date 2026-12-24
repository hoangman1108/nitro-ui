package com.margelo.nitro.renderer

import android.graphics.Matrix
import android.graphics.RectF
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.view.Choreographer
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.annotation.Keep
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.ErrorSource
import com.margelo.nitro.core.UncaughtErrorReporter
import com.margelo.nitro.core.callOnUI
import java.lang.ref.WeakReference
import kotlin.math.roundToInt

class ViewState(
  val view: View,
  measure: LayoutNode.Measure? = null,
) :
  ViewOperations, ActivityAttachment {
  internal lateinit var owner: HybridViewSpec
    private set
  var parentReference: HybridViewSpec? = null
  var density = view.resources.displayMetrics.density
    private set
  val layoutNode = LayoutNode(density, measure, this)

  internal var cornerPixels = squareCorners
    private set
  internal var borderPixels = 0
    private set
  internal val clipsContent: Boolean get() = clipsToBounds
  private val background = GradientDrawable()
  private var gradientBackground: GradientBackground? = null
  private val textInsets = if (view is TextView) FloatArray(4) else null
  // Android can measure and lay out the same frame repeatedly, including from the parent.
  internal var pixelLeft = 0
    private set
  internal var pixelTop = 0
    private set
  internal var pixelWidth = 0
    private set
  internal var pixelHeight = 0
    private set
  var layoutFrame = Frame(0.0, 0.0, 0.0, 0.0)
    set(value) {
      updatePixelFrame(value)
      field = value
    }

  private fun updatePixelFrame(frame: Frame) {
    val scale = density.toDouble()
    val left = (frame.x * scale).roundToInt()
    val top = (frame.y * scale).roundToInt()
    val width = (frame.width * scale).roundToInt()
    val height = (frame.height * scale).roundToInt()
    pixelLeft = left
    pixelTop = top
    pixelWidth = width.coerceAtLeast(0)
    pixelHeight = height.coerceAtLeast(0)
  }

  /**
   * Whether the renderer laid this view out before. Until then its layout request comes from being new.
   * `View.isLaidOut` starts over each time the view is attached to a window.
   */
  internal var wasLaidOut = false
  private var hasPostedLayoutPass = false
  private var gestures: GestureDispatcher? = null
  private var sizeListeners: SizeListeners? = null

  fun bind(owner: HybridViewSpec) {
    AndroidHost.register(this)
    this.owner = owner
    view.tag = this
    showBackground(background)
  }

  /**
   * Discards the measured size and lays the view's tree out again in the next frame, ahead of its measure and draw,
   * so the new frames are drawn with the content that caused them.
   *
   * Call it on the main thread when the content's size changes outside a React update, such as when the user types.
   * A request made inside a frame callback is laid out one frame later.
   * Call it only when the content's size changed, not every time the view receives a frame in `setFrame`. A view
   * that does so lays its tree out in every frame.
   * In a prop setter [LayoutNode.markDirty] is enough, because the renderer runs layout at the end of the update.
   */
  fun invalidateLayout() {
    layoutNode.markDirty()
    if (hasPostedLayoutPass) return
    hasPostedLayoutPass = true
    // Frame callbacks run before the frame's measure and draw. A React update that runs first leaves the tree clean
    // and the callback does nothing.
    val choreographer = Choreographer.getInstance()
    choreographer.postFrameCallback {
      hasPostedLayoutPass = false
      try {
        layoutNode.layoutIfNeeded()
      } catch (error: Throwable) {
        // A measure function or a view can throw. No JavaScript call is on the stack here to take the error.
        UncaughtErrorReporter.report(ErrorSource.UI_CALLBACK, error)
      }
    }
  }

  // A TextureView throws on any background drawable, so it shows no background color, gradient or border.
  private fun showBackground(drawable: Drawable) {
    if (view !is TextureView) view.background = drawable
  }

  override fun onActivityAttached(activity: androidx.fragment.app.FragmentActivity) {
    val nextDensity = view.resources.displayMetrics.density
    if (nextDensity == density) return
    val ratio = nextDensity / density
    density = nextDensity
    updatePixelFrame(layoutFrame)
    layoutNode.setScale(nextDensity)
    view.translationX *= ratio
    view.translationY *= ratio
    view.translationZ *= ratio
    updateBorder()
    updateCorners()
    setFrame(layoutFrame)
  }

  override fun onActivityDetached() {}

  override val parent
    get() = parentReference

  override val layoutNodePtr
    get() = layoutNode.pointer

  private var shownSafeAreaInsets = EdgeInsets(0.0, 0.0, 0.0, 0.0)
  override val safeAreaInsets: EdgeInsets
    get() {
      val windowInsets =
        ViewCompat.getRootWindowInsets(view) ?: return EdgeInsets(0.0, 0.0, 0.0, 0.0)
      val bars = WindowInsetsCompat.Type.systemBars()
      val cutouts = WindowInsetsCompat.Type.displayCutout()
      val types = bars or cutouts
      val insets = windowInsets.getInsets(types)
      if (!view.isAttachedToWindow) return EdgeInsets(0.0, 0.0, 0.0, 0.0)
      if (!view.isShown) return shownSafeAreaInsets
      val location = IntArray(2)
      view.getLocationInWindow(location)
      val root = view.rootView
      val x = location[0]
      val y = location[1]
      val top = maxOf(0, insets.top - y)
      val left = maxOf(0, insets.left - x)
      val bottom = maxOf(0, y + view.height - root.height + insets.bottom)
      val right = maxOf(0, x + view.width - root.width + insets.right)
      val scale = density.toDouble()
      shownSafeAreaInsets = EdgeInsets(top / scale, right / scale, bottom / scale, left / scale)
      return shownSafeAreaInsets
    }

  private var backgroundColorValue: Double? = null
  override val backgroundColor
    get() = backgroundColorValue

  override fun setBackgroundColor(color: Double?) {
    val argb = color?.let(::colorToArgb)
    HybridAnimator.record(this)
    backgroundColorValue = color
    updateSolidColor(argb)
    if (gradientBackground != null) {
      gradientBackground = null
      updateBorder()
      showBackground(background)
    }
  }

  fun setBackgroundGradient(gradient: LinearGradientOptions) {
    val current = gradientBackground
    if (current != null) {
      current.update(gradient)
      return
    }
    val next = GradientBackground()
    next.update(gradient)
    val layers = arrayOf(next, next.border)
    val drawable = LayerDrawable(layers)
    gradientBackground = next
    backgroundColorValue = null
    updateBorder()
    updateCorners()
    showBackground(drawable)
  }

  override var opacity: Double
    get() = view.alpha.toDouble()
    set(value) {
      HybridAnimator.record(this)
      view.alpha = value.toFloat()
    }

  override fun setHidden(hidden: Boolean) {
    view.visibility = if (hidden) View.GONE else View.VISIBLE
  }

  override var borderWidth: Double? = null
    set(value) {
      HybridAnimator.record(this)
      field = value
      updateBorder()
    }

  private var borderColorValue: Double? = null
  override val borderColor
    get() = borderColorValue

  override fun setBorderColor(color: Double?) {
    HybridAnimator.record(this)
    if (color != null) colorToArgb(color)
    borderColorValue = color
    updateBorder()
  }

  private fun updateBorder() {
    val width = borderWidth ?: 0.0
    val color = borderColor?.let(::colorToArgb) ?: 0
    applyAnimatedBorder(color, width)
  }

  override var cornerRadius = 0.0
    set(value) {
      HybridAnimator.record(this)
      field = value
      updateCorners()
    }

  override var maskedCorners = Corner.entries.toTypedArray()
    set(value) {
      HybridAnimator.record(this)
      field = value
      updateCorners()
    }

  // Android exposes circular corners. Continuous is a best-effort shape preference.
  override var cornerCurve = CornerCurve.CIRCULAR

  private fun updateCorners(radius: Double = cornerRadius) {
    val radii = FloatArray(8)
    val corners = arrayOf(Corner.TOPLEFT, Corner.TOPRIGHT, Corner.BOTTOMRIGHT, Corner.BOTTOMLEFT)
    val pixelRadius = (radius * density).toFloat()
    for ((index, corner) in corners.withIndex()) {
      val cornerRadius = if (corner in maskedCorners) pixelRadius else 0f
      radii[index * 2] = cornerRadius
      radii[index * 2 + 1] = cornerRadius
    }
    cornerPixels = radii
    val firstRadius = radii[0]
    if (radii.all { it == firstRadius }) {
      // Android versions before 13 require a round-rect outline to clip rounded corners.
      background.cornerRadius = firstRadius
    } else {
      background.cornerRadii = radii
    }
    gradientBackground?.setCorners(radii)
    view.invalidateOutline()
  }

  override val translation: Point3D
    get() {
      val scale = density.toDouble()
      return Point3D(
        view.translationX / scale,
        view.translationY / scale,
        view.translationZ / scale,
      )
    }

  override fun setTranslation(x: Double, y: Double, z: Double) {
    HybridAnimator.record(this)
    val validX = x.isFinite()
    val validY = y.isFinite()
    val validZ = z.isFinite()
    require(validX && validY && validZ) { "Translation must contain finite numbers." }
    view.translationX = (x * density).toFloat()
    view.translationY = (y * density).toFloat()
    view.translationZ = (z * density).toFloat()
  }

  override val scale: Point3D
    get() {
      val x = view.scaleX.toDouble()
      val y = view.scaleY.toDouble()
      return Point3D(x, y, 1.0)
    }

  override fun setScale(x: Double, y: Double, z: Double) {
    HybridAnimator.record(this)
    val validX = x.isFinite()
    val validY = y.isFinite()
    val validZ = z.isFinite()
    require(validX && validY && validZ) { "Scale must contain finite numbers." }
    require(z == 1.0 || z == x && x == y) {
      "Android views support X/Y scale; independent Z scale is unavailable."
    }
    view.scaleX = x.toFloat()
    view.scaleY = y.toFloat()
  }

  override val rotation: Double
    get() = view.rotation.toDouble()

  override fun setRotation(degrees: Double) {
    HybridAnimator.record(this)
    require(degrees.isFinite()) { "Rotation must be a finite number." }
    view.rotation = degrees.toFloat()
  }

  override fun getFrame(): Frame {
    val scale = density.toDouble()
    return Frame(view.left / scale, view.top / scale, view.width / scale, view.height / scale)
  }

  internal fun observeSize(listener: Callback<(Size) -> Unit>): ListenerSubscription {
    val listeners = sizeListeners ?: SizeListeners(owner)
    sizeListeners = listeners
    val id = Any()
    listeners.callbacks += id to listener
    val state = WeakReference(this)
    val remove: Callback<() -> Unit> = Callback.native {
      val target = state.get()
      target?.removeSizeListener(id)
      Unit
    }
    return ListenerSubscription(remove)
  }

  private fun removeSizeListener(id: Any) {
    val listeners = sizeListeners ?: return
    listeners.callbacks -= id
    if (listeners.callbacks.isEmpty()) sizeListeners = null
  }

  private class SizeListeners(owner: HybridViewSpec) {
    private var previous = owner.getFrame()
    var callbacks = emptyMap<Any, Callback<(Size) -> Unit>>()

    fun emitIfChanged(owner: HybridViewSpec) {
      val frame = owner.getFrame()
      if (frame.width == previous.width && frame.height == previous.height) return
      previous = frame
      val size = Size(frame.width, frame.height)
      for (callback in callbacks.values) callback.callOnUI(size, ErrorSource.UI_CALLBACK)
    }
  }

  override fun getFrameInWindow(): Frame {
    val matrix = windowMatrix
    view.getMatrixToWindow(matrix)
    val rect = windowRect
    rect.set(0f, 0f, view.width.toFloat(), view.height.toFloat())
    matrix.mapRect(rect)
    val scale = density.toDouble()
    return Frame(rect.left / scale, rect.top / scale, rect.width() / scale, rect.height() / scale)
  }

  @Keep
  fun applyLayoutFrame(x: Double, y: Double, width: Double, height: Double) {
    val frame = Frame(x, y, width, height)
    owner.setFrame(frame)
    sizeListeners?.emitIfChanged(owner)
  }

  override fun setFrame(frame: Frame) {
    if (layoutFrame != frame) {
      HybridAnimator.record(this)
      layoutFrame = frame
    }
    val left = pixelLeft
    val top = pixelTop
    val width = pixelWidth
    val height = pixelHeight
    applyTextInsets()
    val boundsChanged = view.left != left || view.top != top || view.width != width || view.height != height
    val measuredSizeChanged = view.measuredWidth != width || view.measuredHeight != height
    val layoutRequested = view.isLayoutRequested
    if (!boundsChanged && !measuredSizeChanged && !layoutRequested && view.isLaidOut) return

    val widthSpec = View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY)
    val heightSpec = View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY)
    // Nitro descendants get their own frames after this one. While this is set they skip their children,
    // also below a native host such as a scroll view.
    val outerFramedView = NitroViewGroup.framedView
    val deferredLayouts = NitroViewGroup.deferredLayouts
    val outerDeferredCount = deferredLayouts.size
    NitroViewGroup.framedView = view
    try {
      view.measure(widthSpec, heightSpec)
      view.layout(left, top, left + width, top + height)
      wasLaidOut = true
    } finally {
      NitroViewGroup.framedView = outerFramedView
      // The layout above cleared these views' requests. Ask again, so the traversal reaches their children.
      while (deferredLayouts.size > outerDeferredCount) {
        deferredLayouts.removeAt(deferredLayouts.lastIndex).requestLayout()
      }
    }
    // The local measure skipped Nitro descendants. Keep any pending Android traversal for them.
    val needsDescendantLayout = view is NitroViewGroup && layoutRequested
    val parent = view.parent
    // The plain Nitro parent uses the same frames. Native hosts and custom subclasses can size themselves from their children.
    val parentUsesNativeLayout = parent != null && parent.javaClass != NitroViewGroup::class.java
    if (needsDescendantLayout || parentUsesNativeLayout && (boundsChanged || measuredSizeChanged)) {
      view.requestLayout()
    }
  }

  private fun applyTextInsets() {
    val insets = textInsets ?: return
    layoutNode.readInsets(insets)
    val insetLeft = (insets[3] * density).roundToInt()
    val insetTop = (insets[0] * density).roundToInt()
    val insetRight = (insets[1] * density).roundToInt()
    val insetBottom = (insets[2] * density).roundToInt()
    if (
      view.paddingLeft != insetLeft ||
        view.paddingTop != insetTop ||
        view.paddingRight != insetRight ||
        view.paddingBottom != insetBottom
    ) {
      view.setPadding(insetLeft, insetTop, insetRight, insetBottom)
    }
  }

  override fun appendChild(child: HybridViewSpec) {
    val group = view as? ViewGroup ?: error("This view does not support children.")
    val state = of(child)
    val previous = state.view.parent as? ViewGroup
    previous?.removeView(state.view)
    group.addView(state.view)
    state.parentReference = owner
  }

  override fun insertBefore(child: HybridViewSpec, beforeChild: HybridViewSpec) {
    if (child === beforeChild) return
    val group = view as? ViewGroup ?: error("This view does not support children.")
    val state = of(child)
    val before = of(beforeChild)
    require(before.view.parent === group) { "beforeChild is not a child of this view." }
    val previous = state.view.parent as? ViewGroup
    previous?.removeView(state.view)
    val index = group.indexOfChild(before.view)
    group.addView(state.view, index)
    state.parentReference = owner
  }

  override fun removeChild(child: HybridViewSpec) {
    val state = of(child)
    require(state.parentReference === owner) { "Cannot remove a view from another parent." }
    val group = view as? ViewGroup ?: error("This view does not support children.")
    group.removeView(state.view)
    state.parentReference = null
  }

  override var clipsToBounds = false
    set(value) {
      if (field == value) return
      field = value
      updateClipping()
      view.invalidate()
    }

  override fun afterUpdate() = updateClipping()

  internal fun updateClipping() {
    val paintsOutside = when (view) {
      is NitroViewGroup -> view.hasBoxShadows
      is VisibleImageView -> view.hasDropShadows
      else -> false
    }
    val clipToOutline = clipsToBounds && cornerRadius > 0 && !paintsOutside
    if (view.clipToOutline != clipToOutline) view.clipToOutline = clipToOutline
    // Both containers clip at their own edge in dispatchDraw.
    if (view is ViewGroup && view !is NitroViewGroup && view !is NitroScrollView) {
      view.clipChildren = clipsToBounds
    }
  }

  override var isUserInteractionEnabled = true
    set(value) {
      field = value
      view.isEnabled = value
    }

  override fun setGestureRecognizers(gestureRecognizers: Array<HybridGestureRecognizerSpec>?) {
    gestures?.detach()
    // A dispatcher consumes every touch, so with no recognizers the touch must reach the parent.
    gestures = gestureRecognizers?.takeIf { it.isNotEmpty() }?.let { GestureDispatcher(this, it) }
  }

  override fun animate(duration: Double, curve: AnimationCurve, animations: Callback<() -> Unit>) =
    HybridAnimator.capture(duration, curve, null, animations)

  override fun animateSpring(
    duration: Double,
    dampingRatio: Double,
    animations: Callback<() -> Unit>,
  ) = HybridAnimator.capture(duration, AnimationCurve.LINEAR, dampingRatio, animations)

  internal fun applyAnimatedBackground(color: Int?) {
    if (gradientBackground == null) updateSolidColor(color)
  }

  private fun updateSolidColor(color: Int?) {
    if (color == null) background.setColor(null)
    else background.setColor(color)
  }

  internal fun applyAnimatedBorder(color: Int, width: Double) {
    val pixels = (width * density).roundToInt()
    borderPixels = pixels.coerceAtLeast(0)
    val border = gradientBackground?.border ?: background
    border.setStroke(pixels, color)
  }

  internal fun applyAnimatedRadius(radius: Double) {
    updateCorners(radius)
  }

  companion object {
    private val squareCorners = FloatArray(8)
    // Scratch space for getFrameInWindow. Views are only measured on the main thread, one at a time.
    private val windowMatrix = Matrix()
    private val windowRect = RectF()

    fun of(view: HybridViewSpec): ViewState =
      when (view) {
        is NativeView -> view.nativeState
        else -> error("View does not expose an Android native view.")
      }

    fun colorToArgb(color: Double): Int {
      val finite = color.isFinite()
      require(finite && color >= 0 && color <= 0xffffffffL && color % 1 == 0.0) {
        "Expected a 0xRRGGBBAA color between 0 and 0xffffffff."
      }
      val rgba = color.toLong()
      return ((rgba ushr 8) or ((rgba and 255) shl 24)).toInt()
    }

    fun argbToColor(argb: Int): Double {
      val value = argb.toLong() and 0xffffffffL
      return (((value and 0xffffff) shl 8) or (value ushr 24)).toDouble()
    }
  }
}

interface NativeView {
  val nativeState: ViewState
}

internal fun View.getMatrixToWindow(matrix: Matrix) {
  // Each view's matrix holds its translation, scale and rotation. Its position and the parent's scroll offset
  // place it in the parent, up to the root view, whose position is the window's origin.
  matrix.reset()
  var current: View = this
  while (true) {
    matrix.postConcat(current.matrix)
    val left = current.left.toFloat()
    val top = current.top.toFloat()
    matrix.postTranslate(left, top)
    val parent = current.parent as? View ?: break
    val scrollX = parent.scrollX.toFloat()
    val scrollY = parent.scrollY.toFloat()
    matrix.postTranslate(-scrollX, -scrollY)
    current = parent
  }
}
