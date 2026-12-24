package com.margelo.nitro.renderer

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.text.Layout
import android.text.SpannableString
import android.text.Spanned
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View as AndroidView
import android.widget.TextView
import kotlin.math.ceil

class HybridLabel
private constructor(
  private val label: ParagraphTextView,
  override val nativeState: ViewState,
  // Only iOS uses this.
  override val iosRenderer: IOSTextRenderer,
) :
  HybridLabelSpec(), NativeView, ViewOperations by nativeState, ActivityAttachment {
  init {
    nativeState.bind(this)
    AndroidHost.register(this)
  }

  override fun onActivityAttached(activity: androidx.fragment.app.FragmentActivity) {
    val metrics = label.resources.displayMetrics
    val size = fontSize.toFloat()
    val pixels = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, size, metrics)
    updateLineHeight()
    if (label.textSize == pixels) return
    label.setTextSize(TypedValue.COMPLEX_UNIT_PX, pixels)
    nativeState.layoutNode.markDirty()
  }

  override fun onActivityDetached() {}

  override var color: Double = 0x000000ff.toDouble()
    set(value) {
      val nativeColor = ViewState.colorToArgb(value)
      field = value
      label.setTextColor(nativeColor)
    }

  override var fontSize: Double = 17.0
    set(value) {
      require(value.isFinite() && value > 0) { "fontSize must be positive and finite." }
      field = value
      label.textSize = value.toFloat()
      nativeState.layoutNode.markDirty()
    }

  private var needsFontUpdate = false

  override var fontWeight: FontWeight = FontWeight.REGULAR
    set(value) {
      field = value
      needsFontUpdate = true
    }

  override var font: String? = null
    set(value) {
      field = value
      needsFontUpdate = true
    }

  override var lineHeight: Double? = null
    set(value) {
      if (value != null) {
        require(value.isFinite() && value > 0) { "lineHeight must be positive and finite." }
      }
      field = value
      updateLineHeight()
    }

  override var textAlign: TextAlignment?
    get() = label.paragraphAlignment
    set(value) { label.paragraphAlignment = value }

  override var numberOfLines: Double = 0.0
    set(value) {
      require(value.isFinite() && value >= 0 && value <= Int.MAX_VALUE && value % 1 == 0.0) {
        "numberOfLines must be a nonnegative integer."
      }
      field = value
      label.maxLines = if (value == 0.0) Int.MAX_VALUE else value.toInt()
      nativeState.layoutNode.markDirty()
    }

  override var ellipsizeMode: EllipsizeMode = EllipsizeMode.TAIL
    set(value) {
      field = value
      label.ellipsize = if (value == EllipsizeMode.TAIL) TextUtils.TruncateAt.END else null
      nativeState.layoutNode.markDirty()
    }

  override val lineCount: Double
    get() {
      // TextView lays out empty text as one line, and as one line per character without a width.
      if (label.text.isEmpty()) return 0.0
      val width = label.width - label.totalPaddingLeft - label.totalPaddingRight
      if (width <= 0) return 0.0
      // ViewState.setFrame measures the label at its frame, so its layout matches the drawn text.
      // Without an ellipsis the layout keeps every line and the view clips them at maxLines.
      return label.lineCount.coerceAtMost(label.maxLines).toDouble()
    }

  override fun afterUpdate() {
    nativeState.afterUpdate()
    if (needsFontUpdate) {
      applyFont()
      needsFontUpdate = false
      nativeState.layoutNode.markDirty()
    }
  }

  /** Shows the downloaded font and lays the text out again, or throws why the font never arrived. */
  internal fun fontSettled() {
    applyFont()
    nativeState.invalidateLayout()
  }

  private fun applyFont() {
    val asset = font
    if (asset != null) {
      val typeface = AssetFonts.load(asset, this)
      if (typeface != null) {
        label.typeface = typeface
        return
      }
      // The system font only stands in until the download finishes, so Android 8 skips the weight it can't show.
      if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.P) {
        label.typeface = Typeface.DEFAULT
        return
      }
    }
    if (fontWeight == FontWeight.REGULAR) {
      label.typeface = Typeface.DEFAULT
      return
    }
    check(android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
      "Non-regular system font weights require Android 9 or later."
    }
    val weight = when (fontWeight) {
      FontWeight.REGULAR -> 400
      FontWeight.MEDIUM -> 500
      FontWeight.SEMIBOLD -> 600
      FontWeight.BOLD -> 700
    }
    label.typeface = Typeface.create(Typeface.DEFAULT, weight, false)
  }

  private var heightSpan: TextLineHeightSpan? = null

  private fun updateLineHeight() {
    val height = lineHeight
    val pixels = if (height == null) null else {
      val metrics = label.resources.displayMetrics
      val scaled = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, height.toFloat(), metrics)
      ceil(scaled).toInt()
    }
    if (heightSpan?.pixels == pixels) return
    heightSpan = pixels?.let(::TextLineHeightSpan)
    setContent(text)
    nativeState.layoutNode.markDirty()
  }

  private fun setContent(value: String?) {
    val span = heightSpan
    if (value == null || span == null) {
      label.text = value
      return
    }
    val content = SpannableString(value)
    content.setSpan(span, 0, content.length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
    label.text = content
  }

  override var text: String?
    get() = label.text?.toString()
    set(value) {
      if (label.text?.toString() == value) return
      setContent(value)
      nativeState.layoutNode.markDirty()
    }

  companion object : HybridLabelSpec.Companion {
    override fun constructor(iosRenderer: IOSTextRenderer?): HybridLabel {
      val label = ParagraphTextView(AndroidHost.context)
      label.setTextColor(Color.BLACK)
      label.textSize = 17f
      label.includeFontPadding = false
      label.ellipsize = TextUtils.TruncateAt.END
      val measure = textMeasure(label)
      val state = ViewState(label, measure)
      return HybridLabel(label, state, iosRenderer ?: IOSTextRenderer.LABEL)
    }
  }
}

private class ParagraphTextView(context: Context) : TextView(context) {
  private val defaultGravity = gravity and Gravity.RELATIVE_HORIZONTAL_GRAVITY_MASK
  private val defaultAlignment = textAlignment

  var paragraphAlignment: TextAlignment? = null
    set(value) {
      field = value
      // TextView resolves textAlignment to GRAVITY in apps without Android RTL support.
      textAlignment = if (value == null) defaultAlignment else AndroidView.TEXT_ALIGNMENT_GRAVITY
      justificationMode = if (value == TextAlignment.JUSTIFY) Layout.JUSTIFICATION_MODE_INTER_WORD else Layout.JUSTIFICATION_MODE_NONE
      updateHorizontalGravity(layoutDirection)
    }

  override fun onRtlPropertiesChanged(layoutDirection: Int) {
    super.onRtlPropertiesChanged(layoutDirection)
    if (paragraphAlignment != null) updateHorizontalGravity(layoutDirection)
  }

  private fun updateHorizontalGravity(direction: Int) {
    val rtl = direction == AndroidView.LAYOUT_DIRECTION_RTL
    val horizontal = when (paragraphAlignment) {
      TextAlignment.START -> if (rtl) Gravity.RIGHT else Gravity.LEFT
      TextAlignment.CENTER -> Gravity.CENTER_HORIZONTAL
      TextAlignment.END -> if (rtl) Gravity.LEFT else Gravity.RIGHT
      TextAlignment.JUSTIFY -> if (rtl) Gravity.RIGHT else Gravity.LEFT
      null -> defaultGravity
    }
    val aligned = (gravity and Gravity.RELATIVE_HORIZONTAL_GRAVITY_MASK.inv()) or horizontal
    if (gravity != aligned) gravity = aligned
  }
}
