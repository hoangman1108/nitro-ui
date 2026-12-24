package com.margelo.nitro.dev

import android.app.Dialog
import android.content.Context
import android.graphics.Color
import android.text.TextUtils
import android.text.format.DateUtils
import android.text.format.Formatter
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.content.edit
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.margelo.nitro.renderer.ActivityAttachment
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitroui.runtime.StoredBundle

/** Shows nearby dev servers and saved bundles. */
internal object Launcher : ActivityAttachment {
  private const val PREFERENCES = "NitroUIDev"
  private const val LAST_SERVER_URL = "lastServerURL"
  private const val LAST_SERVER_NAME = "lastServerName"
  // `adb reverse tcp:8081 tcp:8081` forwards this to the computer over USB, where network discovery can't find it.
  private const val USB_SERVER_URL = "http://localhost:8081"
  // `am start --es NitroUIDevServerURL <url>` opens a server without the list, and the launcher remembers it like a tapped one.
  private const val LAUNCH_SERVER_URL = "NitroUIDevServerURL"
  // `--ez NitroUITestRun true` marks the launch server as a test run's, so the launcher saves nothing about it.
  private const val TEST_RUN = "NitroUITestRun"

  private var dialog: Dialog? = null
  private var browser: DevServerBrowser? = null
  private var lifecycle: Lifecycle? = null
  // Finishing the Activity clears the attachments before it detaches, so the Activity's own lifecycle closes the dialog.
  private val dismissOnDestroy = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_DESTROY) dismissWindow() }
  private var onOpen: ((String) -> Unit)? = null
  private var onClose: (() -> Unit)? = null
  private var shouldRestoreLastServer = true
  private var attemptedURL: String? = null

  val isVisible: Boolean get() = dialog != null

  /** The server a test run passed at launch. Read on the first [show], so a later intent can't change it. */
  var testServerURL: String? = null
    private set

  fun show(onOpen: (String) -> Unit, onClose: (() -> Unit)?) {
    val restoreLastServer = shouldRestoreLastServer
    shouldRestoreLastServer = false
    val pendingServer = DevSession.pendingServer
    if (pendingServer != null) {
      DevSession.pendingServer = null
      attemptedURL = pendingServer
      onOpen(pendingServer)
      return
    }
    val launchServer = if (restoreLastServer) AndroidHost.activity.intent.getStringExtra(LAUNCH_SERVER_URL) else null
    if (launchServer != null) {
      if (AndroidHost.activity.intent.getBooleanExtra(TEST_RUN, false)) testServerURL = launchServer
      else remember(launchServer, null)
      attemptedURL = launchServer
      onOpen(launchServer)
      return
    }
    val lastServer = preferences().getString(LAST_SERVER_URL, null) ?: DevSession.storedBundles().firstOrNull()?.source
    if (restoreLastServer && lastServer != null) {
      attemptedURL = lastServer
      onOpen(lastServer)
      return
    }
    this.onOpen = onOpen
    this.onClose = onClose
    present()
  }

  fun hide() {
    onOpen = null
    onClose = null
    dismissWindow()
    ErrorSheet.updateNotification()
  }

  fun markAppLoaded() {
    attemptedURL = null
  }

  private fun close() {
    val onClose = onClose
    attemptedURL = null
    hide()
    onClose?.invoke()
  }

  private fun select(url: String, name: String?) {
    attemptedURL = url
    remember(url, name)
    onOpen?.invoke(url)
  }

  private fun remember(url: String, name: String?) {
    preferences().edit {
      putString(LAST_SERVER_URL, url)
      putString(LAST_SERVER_NAME, name)
    }
  }

  private fun preferences() = AndroidHost.activity.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

  private fun present() {
    if (onOpen == null || dialog != null) return
    val activity = AndroidHost.activity
    // The launcher closes with the Activity and opens again in the recreated one.
    AndroidHost.register(this)
    activity.lifecycle.addObserver(dismissOnDestroy)
    lifecycle = activity.lifecycle
    Toast.hide()
    val lastName = preferences().getString(LAST_SERVER_NAME, null)
    var reconnect = attemptedURL?.let { url -> lastName?.let { name -> name to url } }
    val style = DevStyle(activity)
    val view = LauncherView(activity, style, DevSession.storedBundles(), onClose?.let { { close() } }) { url, name -> select(url, name) }
    val browser = DevServerBrowser(activity) { servers ->
      view.updateServers(servers)
      // A server that comes back with a new address, for example after a network change, opens again.
      val previous = reconnect
      val server = previous?.let { (name, url) -> servers.firstOrNull { it.name == name && it.url != url } }
      if (server != null) {
        reconnect = null
        select(server.url, server.name)
      }
    }
    this.browser = browser
    browser.start()

    val dialog = Dialog(activity, android.R.style.Theme_Translucent_NoTitleBar)
    dialog.setContentView(view)
    val window = checkNotNull(dialog.window)
    window.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT)
    WindowCompat.setDecorFitsSystemWindows(window, false)
    // The legacy translucent theme leaves the system bars opaque without this.
    window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
    window.statusBarColor = Color.TRANSPARENT
    window.navigationBarColor = Color.TRANSPARENT
    WindowCompat.getInsetsController(window, view).isAppearanceLightStatusBars = style.isDark == false
    dialog.setCancelable(onClose != null)
    dialog.setOnCancelListener { close() }
    this.dialog = dialog
    dialog.show()
    ErrorSheet.updateNotification()
  }

  private fun dismissWindow() {
    lifecycle?.removeObserver(dismissOnDestroy)
    lifecycle = null
    browser?.stop()
    browser = null
    dialog?.dismiss()
    dialog = null
  }

  override fun onActivityAttached(activity: FragmentActivity) {
    present()
  }

  override fun onActivityDetached() = dismissWindow()

  /** The server list. */
  private class LauncherView(
    context: Context,
    private val style: DevStyle,
    bundles: List<StoredBundle>,
    onClose: (() -> Unit)?,
    private val onOpen: (String, String?) -> Unit,
  ) : LinearLayout(context) {
    private val nearby = LinearLayout(context)
    private val nearbyFooter = TextView(context)
    private var servers: List<DevServerBrowser.Server> = emptyList()

    init {
      orientation = VERTICAL
      setBackgroundColor(style.groupedBackground)
      val bar = FrameLayout(context)
      val title = TextView(context)
      title.text = "Dev Servers"
      style.text(title, DevStyle.HEADLINE, style.label, medium = true)
      bar.addView(title, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
      if (onClose != null) {
        val close = ImageView(context)
        close.background = style.rounded(style.glass, 22f, style.glassBorder)
        close.scaleType = ImageView.ScaleType.CENTER
        close.setImageDrawable(DevIcon.CLOSE.drawable(style.px(22f), style.label))
        close.contentDescription = "Close"
        close.setOnClickListener { onClose() }
        val closeParams = FrameLayout.LayoutParams(style.px(44f), style.px(44f), Gravity.END or Gravity.CENTER_VERTICAL)
        closeParams.marginEnd = style.px(16f)
        bar.addView(close, closeParams)
      }
      addView(bar, LayoutParams(LayoutParams.MATCH_PARENT, style.px(44f)))

      val sections = LinearLayout(context)
      sections.orientation = VERTICAL
      sections.setPadding(0, style.px(26f), 0, style.px(26f))
      section(sections, "USB", listOf(row("This computer", USB_SERVER_URL) { onOpen(USB_SERVER_URL, null) }))
      nearby.orientation = VERTICAL
      addHeader(sections, "Nearby")
      sections.addView(card(nearby), cardParams())
      nearbyFooter.text = "No dev servers found. Check the server and the Wi-Fi network."
      style.text(nearbyFooter, DevStyle.FOOTNOTE, style.secondaryLabel)
      val footerParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
      footerParams.setMargins(style.px(37f), style.px(8f), style.px(37f), 0)
      sections.addView(nearbyFooter, footerParams)
      if (bundles.isNotEmpty()) {
        val rows = bundles.map { saved ->
          val age = DateUtils.getRelativeTimeSpanString(saved.createdAt, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS)
          val size = Formatter.formatShortFileSize(context, saved.file("app.js").length())
          row(saved.source, "Saved $age · $size") {
            onOpen(saved.source, servers.firstOrNull { it.url == saved.source }?.name)
          }
        }
        section(sections, "Recent", rows)
      }
      val scroll = ScrollView(context)
      scroll.addView(sections)
      addView(scroll, LayoutParams(LayoutParams.MATCH_PARENT, 0, 1f))
      updateServers(emptyList())
      ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
        val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
        setPadding(0, bars.top, 0, bars.bottom)
        insets
      }
    }

    fun updateServers(servers: List<DevServerBrowser.Server>) {
      this.servers = servers
      val rows = servers.map { server -> row(server.name, server.url) { onOpen(server.url, server.name) } }
      fill(nearby, rows)
      // An empty section shows only its footer.
      nearby.visibility = if (rows.isEmpty()) GONE else VISIBLE
      nearbyFooter.visibility = if (rows.isEmpty()) VISIBLE else GONE
    }

    private fun section(parent: LinearLayout, title: String, rows: List<View>) {
      val content = LinearLayout(context)
      content.orientation = VERTICAL
      fill(content, rows)
      addHeader(parent, title)
      parent.addView(card(content), cardParams())
    }

    private fun addHeader(parent: LinearLayout, title: String) {
      val header = TextView(context)
      header.text = title
      style.text(header, DevStyle.HEADLINE, style.secondaryLabel, medium = true)
      val params = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
      params.setMargins(style.px(37f), if (parent.childCount == 0) 0 else style.px(29f), style.px(37f), style.px(10f))
      parent.addView(header, params)
    }

    private fun card(content: LinearLayout): View {
      content.background = style.rounded(style.cell, 26f)
      content.clipToOutline = true
      return content
    }

    private fun cardParams(): LayoutParams {
      val params = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
      params.setMargins(style.px(20f), 0, style.px(20f), 0)
      return params
    }

    private fun fill(card: LinearLayout, rows: List<View>) {
      card.removeAllViews()
      for ((index, row) in rows.withIndex()) {
        if (index > 0) {
          // The separator starts where the text does.
          val separator = View(context)
          separator.setBackgroundColor(style.separator)
          val params = LayoutParams(LayoutParams.MATCH_PARENT, style.hairline)
          params.marginStart = style.px(16f)
          card.addView(separator, params)
        }
        card.addView(row, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
      }
    }

    private fun row(title: String, subtitle: String, onPress: () -> Unit): View {
      val row = LinearLayout(context)
      row.orientation = HORIZONTAL
      row.gravity = Gravity.CENTER_VERTICAL
      row.minimumHeight = style.px(69f)
      row.setPadding(style.px(16f), style.px(10f), style.px(16f), style.px(10f))
      val labels = LinearLayout(context)
      labels.orientation = VERTICAL
      val titleLabel = TextView(context)
      titleLabel.text = title
      style.text(titleLabel, DevStyle.HEADLINE, style.label)
      val subtitleLabel = TextView(context)
      subtitleLabel.text = subtitle
      style.text(subtitleLabel, DevStyle.SUBHEADLINE, style.secondaryLabel)
      for (label in listOf(titleLabel, subtitleLabel)) {
        label.isSingleLine = true
        label.ellipsize = TextUtils.TruncateAt.MIDDLE
      }
      labels.addView(titleLabel)
      val subtitleParams = LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)
      subtitleParams.topMargin = style.px(3f)
      labels.addView(subtitleLabel, subtitleParams)
      row.addView(labels, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
      val chevron = ImageView(context)
      chevron.setImageDrawable(DevIcon.CHEVRON_RIGHT.drawable(style.px(18f), style.tertiaryLabel))
      val chevronParams = LayoutParams(style.px(18f), style.px(18f))
      chevronParams.marginStart = style.px(8f)
      row.addView(chevron, chevronParams)
      row.contentDescription = "$title, $subtitle"
      row.setOnClickListener { onPress() }
      return row
    }
  }
}
