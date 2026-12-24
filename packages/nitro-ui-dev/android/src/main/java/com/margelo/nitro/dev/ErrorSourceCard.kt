package com.margelo.nitro.dev

import android.content.Context
import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.drawable.Drawable
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.TextUtils
import android.text.style.ForegroundColorSpan
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.ceil
import kotlin.math.max

internal class ErrorSourceCard(context: Context, private val style: DevStyle) : LinearLayout(context) {
  private val header = LinearLayout(context)
  private val message = TextView(context)
  private val headerDivider = View(context)
  private val codeScroll = HorizontalScrollView(context)
  private val lines = LinearLayout(context)
  private val footer = LinearLayout(context)
  private val fileRow = LinearLayout(context)
  private val fileName = TextView(context)
  private val lineNumber = TextView(context)
  private val arrow = ImageView(context)
  private var editorLocation: String? = null

  var showsMessage = true
    set(value) {
      field = value
      updateHeader()
    }

  init {
    orientation = VERTICAL
    background = style.rounded(style.glass, 20f, style.glassBorder)
    clipToOutline = true

    style.text(message, DevStyle.FOOTNOTE, style.label)
    header.addView(message, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
    val inset = style.px(16f)
    header.setPadding(inset, inset, inset, inset)
    headerDivider.setBackgroundColor(style.separator)

    codeScroll.setBackgroundColor(DevStyle.withAlpha(style.background, 0.2f))
    codeScroll.isFillViewport = true
    codeScroll.isHorizontalScrollBarEnabled = false
    lines.orientation = VERTICAL
    lines.setPadding(style.px(10f), style.px(20f), style.px(10f), style.px(14f))
    codeScroll.addView(lines)

    style.text(fileName, DevStyle.FOOTNOTE, style.secondaryLabel, medium = true)
    fileName.isSingleLine = true
    fileName.ellipsize = TextUtils.TruncateAt.MIDDLE
    style.text(lineNumber, DevStyle.CAPTION, style.secondaryLabel)
    arrow.setImageDrawable(DevIcon.OPEN.drawable(style.px(16f), style.secondaryLabel))
    fileRow.orientation = HORIZONTAL
    fileRow.gravity = Gravity.CENTER_VERTICAL
    fileRow.setPadding(style.px(16f), style.px(10f), style.px(16f), style.px(10f))
    fileRow.addView(fileName, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
    val lineParams = LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)
    lineParams.marginStart = style.px(8f)
    fileRow.addView(lineNumber, lineParams)
    val arrowParams = LayoutParams(style.px(16f), style.px(16f))
    arrowParams.marginStart = style.px(8f)
    fileRow.addView(arrow, arrowParams)
    fileRow.setOnClickListener { editorLocation?.let(ErrorEditor::open) }
    footer.orientation = VERTICAL
    val divider = View(context)
    divider.setBackgroundColor(style.separator)
    footer.addView(divider, LayoutParams(LayoutParams.MATCH_PARENT, style.hairline))
    footer.addView(fileRow, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))

    addView(header, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
    addView(headerDivider, LayoutParams(LayoutParams.MATCH_PARENT, style.hairline))
    addView(codeScroll, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
    addView(footer, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
  }

  fun update(report: ErrorReport) {
    clear()
    val accent = report.accentColor(style)
    message.text = report.summary
    message.setTextColor(style.textColor(accent))
    header.setBackgroundColor(DevStyle.withAlpha(accent, 0.04f))
    val source = report.source
    codeScroll.visibility = if (source == null) GONE else VISIBLE
    updateHeader()
    if (source == null) return
    footer.visibility = VISIBLE
    editorLocation = source.editorLocation
    fileRow.isClickable = editorLocation != null
    arrow.visibility = if (editorLocation == null) GONE else VISIBLE
    fileName.text = source.fileName.substringAfterLast('/')
    lineNumber.text = "Line ${source.line}"

    val font = style.monospace(13f)
    val rowHeight = ceil(font.fontSpacing).toInt() + style.px(8f)
    val codeLines = source.code.split("\n")
    // Fit the widest line number; lines in large files can have five digits.
    val lastNumber = (source.firstLine + codeLines.size - 1).toString()
    val gutterWidth = ceil(max(font.textSize * 1.8f, font.measureText(lastNumber) + style.dp(4f))).toInt()
    for ((index, line) in codeLines.withIndex()) {
      val number = source.firstLine + index
      val gutter = TextView(context)
      codeText(gutter, style.secondaryLabel)
      gutter.text = number.toString()
      gutter.gravity = Gravity.CENTER
      val code = TextView(context)
      codeText(code, style.label)
      code.text = if (index < source.tokens.size) highlighted(source.tokens[index]) else line
      val divider = View(context)
      divider.setBackgroundColor(style.separator)
      val row = LinearLayout(context)
      row.orientation = HORIZONTAL
      row.gravity = Gravity.CENTER_VERTICAL
      row.setPadding(style.px(6f), 0, style.px(12f), 0)
      if (number == source.line) row.background = SelectedLine(style, accent)
      row.addView(gutter, LayoutParams(gutterWidth, LayoutParams.WRAP_CONTENT))
      val dividerParams = LayoutParams(style.hairline, LayoutParams.MATCH_PARENT)
      dividerParams.marginStart = style.px(12f)
      dividerParams.marginEnd = style.px(12f)
      row.addView(divider, dividerParams)
      row.addView(code, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
      lines.addView(row, LayoutParams(LayoutParams.MATCH_PARENT, rowHeight))
    }
  }

  private fun updateHeader() {
    header.visibility = if (showsMessage) VISIBLE else GONE
    headerDivider.visibility = if (showsMessage && codeScroll.visibility == VISIBLE) VISIBLE else GONE
    // Without the message or code, the card has nothing to show.
    visibility = if (showsMessage || codeScroll.visibility == VISIBLE) VISIBLE else GONE
  }

  fun clear() {
    editorLocation = null
    lines.removeAllViews()
    message.text = null
    footer.visibility = GONE
    fileName.text = null
    lineNumber.text = null
    codeScroll.scrollTo(0, 0)
  }

  private fun codeText(view: TextView, color: Int) {
    view.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
    view.typeface = android.graphics.Typeface.MONOSPACE
    view.setTextColor(color)
    view.includeFontPadding = false
    view.isSingleLine = true
  }

  private fun highlighted(tokens: List<ErrorToken>): CharSequence {
    val text = SpannableStringBuilder()
    for (token in tokens) {
      val start = text.length
      text.append(token.text)
      val rgb = if (style.isDark) token.dark else token.light
      text.setSpan(ForegroundColorSpan(rgb or 0xFF000000.toInt()), start, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    }
    return text
  }
}

/** The error line's tint, rounded on the right, with an accent marker on the left. */
private class SelectedLine(private val style: DevStyle, accent: Int) : Drawable() {
  private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
  private val marker = Paint(Paint.ANTI_ALIAS_FLAG)
  private val rect = RectF()

  init {
    fill.color = DevStyle.withAlpha(accent, 0.06f)
    marker.color = DevStyle.withAlpha(accent, 0.85f)
  }

  override fun draw(canvas: Canvas) {
    val radius = style.dp(6f)
    rect.set(bounds)
    rect.left -= radius
    canvas.save()
    canvas.clipRect(bounds)
    canvas.drawRoundRect(rect, radius, radius, fill)
    canvas.restore()
    rect.set(bounds.left.toFloat(), bounds.top.toFloat(), bounds.left + style.dp(2f), bounds.bottom.toFloat())
    canvas.drawRoundRect(rect, style.dp(1f), style.dp(1f), marker)
  }

  override fun setAlpha(alpha: Int) {}

  override fun setColorFilter(colorFilter: ColorFilter?) {}

  @Deprecated("Deprecated in Java")
  override fun getOpacity() = PixelFormat.TRANSLUCENT
}
