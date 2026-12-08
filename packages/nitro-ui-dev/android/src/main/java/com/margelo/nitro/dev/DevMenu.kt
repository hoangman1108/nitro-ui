package com.margelo.nitro.dev

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Outline
import android.text.TextUtils
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewOutlineProvider
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import com.margelo.nitro.renderer.ActivityAttachment
import com.margelo.nitro.renderer.AndroidHost

/** The Debug menu that `m` in the terminal opens. */
internal object DevMenu : ActivityAttachment {
  var onSwitchServer: (() -> Unit)? = null
  var isConnected = false
    set(value) {
      field = value
      connectionRow?.let(::updateConnection)
    }
  private var sheet: DevSheet? = null
  private var connectionRow: DevMenuRow? = null
  private var serverURL = ""

  val isVisible: Boolean get() = sheet != null

  fun toggle() {
    if (isVisible) return hide()
    val serverURL = DevSession.serverURL
    val activity = AndroidHost.activity
    if (onSwitchServer == null || Launcher.isVisible || ReloadAnimation.isReloading || serverURL == null ||
      activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) == false
    ) {
      return
    }
    this.serverURL = serverURL
    // The menu closes with the Activity.
    AndroidHost.register(this)
    val style = DevStyle(activity)
    val header = header(activity, style)
    val connection = DevMenuRow(activity, style, serverURL, DevIcon.ONLINE, null)
    connectionRow = connection
    updateConnection(connection)
    val reload = DevMenuRow(activity, style, "Reload", DevIcon.RELOAD) {
      hide()
      ErrorSheet.onReload?.invoke()
    }
    val home = DevMenuRow(activity, style, "Go home", DevIcon.HOME) {
      hide()
      onSwitchServer?.invoke()
    }
    val actions = LinearLayout(activity)
    actions.orientation = LinearLayout.HORIZONTAL
    actions.addView(reload, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f))
    val homeParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f)
    homeParams.marginStart = style.px(12f)
    actions.addView(home, homeParams)
    val performanceTitle =
      if (PerformanceMonitor.isEnabled(activity)) "Hide performance monitor" else "Show performance monitor"
    val performance = DevMenuRow(activity, style, performanceTitle, DevIcon.SPEED) {
      hide()
      PerformanceMonitor.toggle()
    }
    performance.configure(performanceTitle, "Frame rate and memory", DevIcon.SPEED, style.secondaryLabel)
    val copy = DevMenuRow(activity, style, "Copy server URL", DevIcon.COPY) {
      val clipboard = activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      clipboard.setPrimaryClip(ClipData.newPlainText("Server URL", serverURL))
    }
    val footer = TextView(activity)
    footer.text = "Press M in the terminal to toggle this menu."
    style.text(footer, DevStyle.FOOTNOTE, style.secondaryLabel)
    footer.gravity = Gravity.CENTER

    val content = LinearLayout(activity)
    content.orientation = LinearLayout.VERTICAL
    content.setPadding(style.px(20f), style.px(24f), style.px(20f), style.px(24f))
    val views = listOf(header to 0f, connection to 24f, actions to 12f, performance to 24f, copy to 12f, footer to 12f)
    for ((view, spacing) in views) {
      val params = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
      params.topMargin = style.px(spacing)
      content.addView(view, params)
    }
    val scroll = ScrollView(activity)
    // Lets the menu scroll before the sheet takes over the drag.
    scroll.isNestedScrollingEnabled = true
    scroll.addView(content)
    sheet = DevSheet(activity, style, scroll) { onDismissed() }
    ErrorSheet.updateNotification()
  }

  fun hide() {
    val sheet = sheet ?: return
    sheet.close()
    onDismissed()
  }

  private fun onDismissed() {
    sheet = null
    connectionRow = null
    ErrorSheet.updateNotification()
  }

  override fun onActivityAttached(activity: FragmentActivity) {}

  override fun onActivityDetached() {
    sheet?.close()
    sheet = null
    connectionRow = null
  }

  private fun updateConnection(row: DevMenuRow) {
    // Android has no saved bundles yet, so the app is never running a cached one.
    val subtitle = if (isConnected) "Connected" else "Bundler disconnected"
    val style = row.style
    row.configure(serverURL, subtitle, if (isConnected) DevIcon.ONLINE else DevIcon.OFFLINE, if (isConnected) style.green else style.secondaryLabel)
  }

  private fun header(activity: FragmentActivity, style: DevStyle): View {
    val header = LinearLayout(activity)
    header.orientation = LinearLayout.HORIZONTAL
    header.gravity = Gravity.CENTER_VERTICAL
    val icon = ImageView(activity)
    icon.setImageDrawable(activity.packageManager.getApplicationIcon(activity.applicationInfo))
    icon.scaleType = ImageView.ScaleType.FIT_CENTER
    icon.clipToOutline = true
    icon.outlineProvider = object : ViewOutlineProvider() {
      override fun getOutline(view: View, outline: Outline) {
        outline.setRoundRect(0, 0, view.width, view.height, style.dp(16f))
      }
    }
    icon.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    header.addView(icon, LinearLayout.LayoutParams(style.px(44f), style.px(44f)))

    val labels = LinearLayout(activity)
    labels.orientation = LinearLayout.VERTICAL
    val name = TextView(activity)
    name.text = activity.applicationInfo.loadLabel(activity.packageManager)
    style.text(name, 20f, style.menuText, medium = true)
    val version = TextView(activity)
    val versionName = activity.packageManager.getPackageInfo(activity.packageName, 0).versionName
    version.text = if (versionName == null) "Development build" else "Version $versionName"
    style.text(version, 14f, style.secondaryLabel)
    labels.addView(name)
    val versionParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT)
    versionParams.topMargin = style.px(3f)
    labels.addView(version, versionParams)
    val labelParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
    labelParams.marginStart = style.px(12f)
    labelParams.marginEnd = style.px(12f)
    header.addView(labels, labelParams)

    val close = ImageView(activity)
    close.background = style.rounded(style.fill, 22f)
    close.scaleType = ImageView.ScaleType.CENTER
    close.setImageDrawable(DevIcon.CLOSE.drawable(style.px(20f), style.secondaryLabel))
    close.contentDescription = "Close dev menu"
    close.setOnClickListener { hide() }
    header.addView(close, LinearLayout.LayoutParams(style.px(44f), style.px(44f)))
    return header
  }
}

/** A rounded row with an icon, a title and an optional subtitle. */
@SuppressLint("ViewConstructor")
internal class DevMenuRow(
  context: Context,
  val style: DevStyle,
  title: String,
  icon: DevIcon,
  onPress: (() -> Unit)?,
) : LinearLayout(context) {
  private val iconView = ImageView(context)
  private val titleLabel = TextView(context)
  private val subtitleLabel = TextView(context)

  init {
    orientation = HORIZONTAL
    gravity = Gravity.CENTER_VERTICAL
    background = style.rounded(style.menuRow, 16f)
    minimumHeight = style.px(52f)
    setPadding(style.px(16f), style.px(12f), style.px(16f), style.px(12f))
    iconView.scaleType = ImageView.ScaleType.CENTER
    iconView.importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    addView(iconView, LayoutParams(style.px(20f), style.px(20f)))
    val labels = LinearLayout(context)
    labels.orientation = VERTICAL
    style.text(titleLabel, 16f, style.menuText)
    style.text(subtitleLabel, 13f, style.secondaryLabel)
    titleLabel.ellipsize = TextUtils.TruncateAt.END
    labels.addView(titleLabel)
    val subtitleParams = LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)
    subtitleParams.topMargin = style.px(3f)
    labels.addView(subtitleLabel, subtitleParams)
    val labelParams = LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f)
    labelParams.marginStart = style.px(12f)
    addView(labels, labelParams)
    if (onPress != null) setOnClickListener { onPress() }
    configure(title, null, icon, style.secondaryLabel)
  }

  fun configure(title: String, subtitle: String?, icon: DevIcon, iconColor: Int) {
    titleLabel.text = title
    subtitleLabel.text = subtitle
    subtitleLabel.visibility = if (subtitle == null) GONE else VISIBLE
    iconView.setImageDrawable(icon.drawable(style.px(20f), iconColor))
    contentDescription = if (subtitle == null) title else "$title, $subtitle"
  }

  // The row dims to 70% while it is pressed.
  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent): Boolean {
    if (isClickable) {
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> alpha = 0.7f
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> alpha = 1f
      }
    }
    return super.onTouchEvent(event)
  }
}
