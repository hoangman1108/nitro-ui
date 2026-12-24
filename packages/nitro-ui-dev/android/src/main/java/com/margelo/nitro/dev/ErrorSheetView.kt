package com.margelo.nitro.dev

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.LinearGradient
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Shader
import android.graphics.drawable.Drawable
import android.text.TextUtils
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import kotlin.math.pow

/** The sheet's contents: the title bar, the report's source and call stack, and the toolbar. */
@SuppressLint("ViewConstructor")
internal class ErrorSheetView(
  context: Context,
  private val style: DevStyle,
  private val actions: Actions,
) : LinearLayout(context) {
  interface Actions {
    fun toggleSize()
    fun showPrevious()
    fun showNext()
    fun reload()
    fun hideErrors()
    fun deleteError()
    fun copyError()
  }

  private val sheetBackground = SheetBackground(style)
  val grabber = View(context)
  val navigationBar = FrameLayout(context)
  private val expandButton = ImageView(context)
  private val titleLabel = TextView(context)
  private val subtitleLabel = TextView(context)
  private val badge = TextView(context)
  private val details = DetailsScrollView(context)
  private val card = ErrorSourceCard(context, style)
  private val stack = ErrorStackView(context, style)
  private val positionLabel = TextView(context)
  private val toolbar = FrameLayout(context)
  private val previousButton = pageButton(DevIcon.CHEVRON_LEFT, "Previous error") { actions.showPrevious() }
  private val nextButton = pageButton(DevIcon.CHEVRON_RIGHT, "Next error") { actions.showNext() }
  private val hideButton = actionButton(DevIcon.HIDE, "Hide errors") { actions.hideErrors() }
  private val deleteButton = actionButton(DevIcon.DELETE, "Delete error") { actions.deleteError() }
  private val copyButton = actionButton(DevIcon.COPY, "Copy error") { copyError() }
  var isExpanded = false
    private set
  private var subtitleIsWholeMessage = false

  init {
    orientation = VERTICAL
    background = sheetBackground
    clipToOutline = true
    outlineProvider = object : ViewOutlineProvider() {
      override fun getOutline(view: View, outline: Outline) {
        // Round only the top corners.
        val radius = style.dp(SHEET_CORNER_RADIUS)
        outline.setRoundRect(0, 0, view.width, view.height + radius.toInt(), radius)
      }
    }

    grabber.background = style.rounded(style.tertiaryLabel, 2.5f)
    val grabberParams = LayoutParams(style.px(36f), style.px(5f))
    grabberParams.gravity = Gravity.CENTER_HORIZONTAL
    grabberParams.topMargin = style.px(5f)
    addView(grabber, grabberParams)

    glassCircle(expandButton)
    expandButton.scaleType = ImageView.ScaleType.CENTER
    expandButton.setOnClickListener { actions.toggleSize() }
    navigationBar.addView(expandButton, FrameLayout.LayoutParams(style.px(48f), style.px(48f), Gravity.START or Gravity.CENTER_VERTICAL))
    val titles = LinearLayout(context)
    titles.orientation = VERTICAL
    titles.gravity = Gravity.CENTER_HORIZONTAL
    style.text(titleLabel, 15f, style.label, medium = true)
    style.text(subtitleLabel, 12f, style.label)
    for (label in listOf(titleLabel, subtitleLabel)) {
      label.isSingleLine = true
      label.ellipsize = TextUtils.TruncateAt.END
      titles.addView(label, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
    }
    val titleParams = FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER)
    titleParams.marginStart = style.px(60f)
    titleParams.marginEnd = style.px(60f)
    navigationBar.addView(titles, titleParams)
    glassCircle(badge)
    style.text(badge, 16f, style.label)
    badge.gravity = Gravity.CENTER
    badge.isSingleLine = true
    badge.minWidth = style.px(48f)
    badge.setPadding(style.px(12f), 0, style.px(12f), 0)
    navigationBar.addView(badge, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, style.px(48f), Gravity.END or Gravity.CENTER_VERTICAL))
    navigationBar.setPadding(style.px(16f), 0, style.px(16f), 0)
    val navigationParams = LayoutParams(LayoutParams.MATCH_PARENT, style.px(56f))
    navigationParams.topMargin = style.px(5f)
    addView(navigationBar, navigationParams)

    val content = LinearLayout(context)
    content.orientation = VERTICAL
    content.clipChildren = false
    content.setPadding(style.px(20f), style.px(16f), style.px(20f), style.px(20f))
    content.addView(card, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
    val stackParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
    stackParams.topMargin = style.px(24f)
    stack.visibility = GONE
    stack.alpha = 0f
    content.addView(stack, stackParams)
    details.clipChildren = false
    details.clipToPadding = false
    details.isVerticalScrollBarEnabled = false
    details.overScrollMode = OVER_SCROLL_NEVER
    details.addView(content, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
    addView(details, LayoutParams(LayoutParams.MATCH_PARENT, 0, 1f))

    style.text(positionLabel, DevStyle.FOOTNOTE, style.tertiaryLabel)
    positionLabel.gravity = Gravity.CENTER
    val positionParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
    positionParams.bottomMargin = style.px(12f)
    addView(positionLabel, positionParams)

    toolbar.addView(previousButton, FrameLayout.LayoutParams(style.px(44f), style.px(44f), Gravity.START or Gravity.CENTER_VERTICAL))
    toolbar.addView(actionGroup(), FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, style.px(36f), Gravity.CENTER))
    toolbar.addView(nextButton, FrameLayout.LayoutParams(style.px(44f), style.px(44f), Gravity.END or Gravity.CENTER_VERTICAL))
    toolbar.setPadding(style.px(36f), 0, style.px(36f), 0)
    addView(toolbar, LayoutParams(LayoutParams.MATCH_PARENT, style.px(56f)))
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    // Show the message in the card only when the subtitle doesn't already show all of it.
    val showsMessage = subtitleIsWholeMessage == false || subtitleLabel.layout.getEllipsisCount(0) > 0
    if (card.showsMessage == showsMessage) return
    card.showsMessage = showsMessage
    super.onMeasure(widthMeasureSpec, heightMeasureSpec)
  }

  fun update(report: ErrorReport, buildError: Boolean, index: Int, count: Int) {
    val accent = report.accentColor(style)
    sheetBackground.accent = accent
    val textColor = style.textColor(accent)
    titleLabel.text = report.title
    titleLabel.setTextColor(textColor)
    val lines = report.summary.lines()
    subtitleLabel.text = if (lines.size == 1) lines[0] else lines[0] + "…"
    subtitleLabel.setTextColor(textColor)
    subtitleIsWholeMessage = lines.size == 1
    card.update(report)
    stack.update(report.frames)
    details.scrollTo(0, 0)
    badge.text = report.occurrences.toString()
    badge.visibility = if (report.occurrences == 1) INVISIBLE else VISIBLE
    badge.contentDescription = "Occurred ${report.occurrences} times"
    // A build error closes only when an update builds again, so it offers just Reload and Copy.
    val paging = buildError == false && count > 1
    expandButton.visibility = if (buildError) GONE else VISIBLE
    grabber.visibility = if (buildError) INVISIBLE else VISIBLE
    hideButton.visibility = if (buildError) GONE else VISIBLE
    deleteButton.visibility = if (buildError) GONE else VISIBLE
    positionLabel.text = if (buildError) null else "${index + 1} of $count"
    previousButton.visibility = if (paging) VISIBLE else INVISIBLE
    nextButton.visibility = if (paging) VISIBLE else INVISIBLE
    setEnabled(previousButton, index > 0)
    setEnabled(nextButton, index < count - 1)
  }

  fun clear() {
    card.clear()
    stack.update(emptyList())
  }

  fun setExpanded(expanded: Boolean) {
    expandButton.setImageDrawable((if (expanded) DevIcon.COLLAPSE else DevIcon.EXPAND).drawable(style.px(20f), style.secondaryLabel))
    expandButton.contentDescription = if (expanded) "Collapse sheet" else "Expand sheet"
    if (isExpanded == expanded) return
    isExpanded = expanded
    details.isScrollEnabled = expanded
    if (expanded) stack.visibility = VISIBLE else details.scrollTo(0, 0)
    stack.animate().cancel()
    stack.animate().alpha(if (expanded) 1f else 0f).setDuration(180).withEndAction {
      if (isExpanded == expanded) stack.visibility = if (expanded) VISIBLE else GONE
    }.start()
  }

  /** The height that shows the source card and both bars, without the call stack. */
  fun compactHeight(width: Int, bottomInset: Int): Int {
    val cardWidth = width - style.px(40f)
    card.measure(MeasureSpec.makeMeasureSpec(cardWidth, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED))
    positionLabel.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED))
    val top = style.px(5f) + style.px(5f) + style.px(5f) + style.px(56f)
    val bottom = positionLabel.measuredHeight + style.px(12f) + style.px(56f) + bottomInset
    return top + card.measuredHeight + style.px(36f) + bottom
  }

  private fun glassCircle(view: View) {
    view.background = style.rounded(style.glass, 24f, style.glassBorder)
  }

  private fun setEnabled(button: View, enabled: Boolean) {
    button.isEnabled = enabled
    button.alpha = if (enabled) 1f else 0.35f
  }

  private fun pageButton(icon: DevIcon, label: String, action: () -> Unit): ImageView {
    val button = ImageView(context)
    val circle = style.rounded(style.glass, 18f, style.glassBorder)
    val inset = style.px(4f)
    button.background = android.graphics.drawable.InsetDrawable(circle, inset)
    button.scaleType = ImageView.ScaleType.CENTER
    button.setImageDrawable(icon.drawable(style.px(20f), style.secondaryLabel))
    button.contentDescription = label
    button.setOnClickListener { action() }
    return button
  }

  private fun actionButton(icon: DevIcon, label: String, action: () -> Unit): ImageView {
    val button = ImageView(context)
    button.scaleType = ImageView.ScaleType.CENTER
    button.setImageDrawable(icon.drawable(style.px(18f), style.secondaryLabel))
    button.contentDescription = label
    button.setOnClickListener { action() }
    return button
  }

  private fun copyError() {
    actions.copyError()
    copyButton.setImageDrawable(DevIcon.CHECK.drawable(style.px(18f), style.secondaryLabel))
    copyButton.postDelayed({ copyButton.setImageDrawable(DevIcon.COPY.drawable(style.px(18f), style.secondaryLabel)) }, 1600)
  }

  private fun actionGroup(): View {
    // The visible buttons size the group, so hidden ones leave no gap.
    val group = LinearLayout(context)
    group.orientation = HORIZONTAL
    group.background = style.rounded(style.glass, 18f, style.glassBorder)
    group.setPadding(style.px(8f), 0, style.px(8f), 0)
    val reloadButton = actionButton(DevIcon.RELOAD, "Reload") { actions.reload() }
    for (button in listOf(reloadButton, hideButton, deleteButton, copyButton)) {
      group.addView(button, LayoutParams(style.px(36f), LayoutParams.MATCH_PARENT))
    }
    return group
  }

  companion object {
    const val SHEET_CORNER_RADIUS = 38f
  }
}

/** Scrolls only while the sheet is expanded. */
private class DetailsScrollView(context: Context) : ScrollView(context) {
  var isScrollEnabled = false

  override fun onInterceptTouchEvent(event: MotionEvent): Boolean = isScrollEnabled && super.onInterceptTouchEvent(event)

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent): Boolean = isScrollEnabled && super.onTouchEvent(event)
}

/** The grouped background with the accent fading out from the top. */
private class SheetBackground(private val style: DevStyle) : Drawable() {
  private val fill = Paint()
  private val gradient = Paint()
  var accent = style.pink
    set(value) {
      field = value
      gradient.shader = null
      invalidateSelf()
    }

  init {
    fill.color = style.grouped
  }

  override fun draw(canvas: Canvas) {
    canvas.drawRect(bounds, fill)
    val height = style.dp(280f)
    if (gradient.shader == null) {
      val colors = IntArray(13) { step -> DevStyle.withAlpha(accent, 0.6f * (1f - step / 12f).pow(3)) }
      gradient.shader = LinearGradient(0f, 0f, 0f, height, colors, null, Shader.TileMode.CLAMP)
    }
    canvas.drawRect(bounds.left.toFloat(), bounds.top.toFloat(), bounds.right.toFloat(), bounds.top + height, gradient)
  }

  override fun setAlpha(alpha: Int) {}

  override fun setColorFilter(colorFilter: ColorFilter?) {}

  @Deprecated("Deprecated in Java")
  override fun getOpacity() = PixelFormat.TRANSLUCENT
}
