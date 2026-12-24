package com.margelo.nitro.navigation

import android.content.res.ColorStateList
import android.graphics.drawable.ColorDrawable
import android.content.Context
import android.view.ContextThemeWrapper
import android.view.Menu
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.fragment.app.FragmentActivity
import androidx.fragment.app.FragmentContainerView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.google.android.material.bottomnavigation.BottomNavigationView
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import com.margelo.nitro.renderer.*

class HybridNavigationTabs
private constructor(
  private val container: LinearLayout,
  private val content: FragmentContainerView,
  private var bar: BottomNavigationView,
  override val nativeState: ViewState,
) : HybridNavigationTabsSpec(), NativeView, ViewOperations by nativeState, ActivityAttachment {
  private var originalIconTint = checkNotNull(bar.itemIconTintList)
  private var originalTextTint = checkNotNull(bar.itemTextColor)
  private var originalBackground = bar.background
  private var originalBackgroundTint = bar.backgroundTintList
  private var originalIndicator = bar.itemActiveIndicatorColor

  override var tabBarActiveTintColor: Double? = null
    set(value) {
      field = value
      updateColors()
    }

  override var tabBarInactiveTintColor: Double? = null
    set(value) {
      field = value
      updateColors()
    }

  override var tabBarBackgroundColor: Double? = null
    set(value) {
      field = value
      updateColors()
    }

  override var tabBarActiveIndicatorColor: Double? = null
    set(value) {
      field = value
      updateColors()
    }

  private fun updateColors() {
    val active = tabBarActiveTintColor?.let { ViewState.colorToArgb(it) }
    val inactive = tabBarInactiveTintColor?.let { ViewState.colorToArgb(it) }
    fun tint(original: ColorStateList): ColorStateList {
      if (active == null && inactive == null) return original
      val disabled = intArrayOf(-android.R.attr.state_enabled)
      val checked = intArrayOf(android.R.attr.state_enabled, android.R.attr.state_checked)
      val normal = intArrayOf(android.R.attr.state_enabled, -android.R.attr.state_checked)
      fun color(state: IntArray) = original.getColorForState(state, original.defaultColor)
      return ColorStateList(arrayOf(disabled, checked, normal), intArrayOf(color(disabled), active ?: color(checked), inactive ?: color(normal)))
    }
    bar.itemIconTintList = tint(originalIconTint)
    bar.itemTextColor = tint(originalTextTint)
    val background = tabBarBackgroundColor?.let { ViewState.colorToArgb(it) }
    if (background == null) {
      bar.background = originalBackground
      bar.backgroundTintList = originalBackgroundTint
    } else {
      bar.background = ColorDrawable(background)
      bar.backgroundTintList = null
    }
    bar.itemActiveIndicatorColor = tabBarActiveIndicatorColor?.let { ColorStateList.valueOf(ViewState.colorToArgb(it)) } ?: originalIndicator
  }

  private var boundFragment: NitroFragment? = null
  // A fragment that is removed and added again has a new Lifecycle, which is the one to follow.
  private var boundLifecycle: Lifecycle? = null
  private var parentController: HybridViewController? = null
  private val screens = mutableListOf<HybridNavigationScreen>()
  private val listeners = mutableSetOf<Callback<(Double) -> Unit>>()
  private var selected = 0
  // Selecting a menu item from code calls the bar's listener like a tap does.
  private var selectingFromCode = false
  private val lifecycle = LifecycleEventObserver { _, event ->
    if (event == Lifecycle.Event.ON_START || event == Lifecycle.Event.ON_RESUME) updateScreens()
  }

  override var selectedIndex: Double
    get() = selected.toDouble()
    set(value) {
      val index = value.toInt()
      if (index == selected) return
      selected = index
      updateBarSelection()
      updateScreens()
    }

  init {
    AndroidHost.register(this)
    nativeState.bind(this)
    listenToBar()
    // A split moves a screen to another of its stacks by removing its fragment and adding it again. Tabs inside that screen then start over with it.
    container.addOnAttachStateChangeListener(
      object : View.OnAttachStateChangeListener {
        override fun onViewAttachedToWindow(view: View) {
          val fragment = parentController?.fragment ?: return
          if (fragment.lifecycle !== boundLifecycle) bindFragment()
        }

        override fun onViewDetachedFromWindow(view: View) = Unit
      }
    )
  }

  private fun listenToBar() {
    bar.setOnItemSelectedListener { item ->
      if (!selectingFromCode) {
        selected = item.itemId
        updateScreens()
        val current = listeners.toList()
        for (listener in current) listener.callOnUI(item.itemId.toDouble())
      }
      true
    }
  }

  override fun attachTo(parent: HybridViewControllerSpec) {
    require(parent is HybridViewController) { "Expected an Android ViewController." }
    check(parentController == null || parentController === parent) {
      "The tabs are already attached to another controller."
    }
    if (parentController === parent) return
    parentController = parent
    bindFragment()
  }

  private fun bindFragment() {
    val parent = parentController ?: return
    boundLifecycle?.removeObserver(lifecycle)
    boundFragment = parent.fragment
    boundLifecycle = parent.fragment.lifecycle
    parent.fragment.lifecycle.addObserver(lifecycle)
    updateScreens()
  }

  // Switching dark mode recreates the Activity but keeps these tabs, so the bar is built again from the new theme.
  override fun onActivityAttached(activity: FragmentActivity) {
    val replacement = makeBar(AndroidHost.context)
    container.removeView(bar)
    container.addView(replacement, bar.layoutParams)
    bar = replacement
    originalIconTint = checkNotNull(bar.itemIconTintList)
    originalTextTint = checkNotNull(bar.itemTextColor)
    originalBackground = bar.background
    originalBackgroundTint = bar.backgroundTintList
    originalIndicator = bar.itemActiveIndicatorColor
    updateColors()
    listenToBar()
    updateMenu()
    bindFragment()
  }

  override fun onActivityDetached() {
    boundLifecycle?.removeObserver(lifecycle)
    boundLifecycle = null
    boundFragment = null
  }

  override fun removeFromParent() {
    val parent = parentController ?: return
    if (parent.fragment.isAdded) {
      val manager = parent.fragment.childFragmentManager
      check(!manager.isStateSaved) { "Detach navigation while the Activity is active." }
      val transaction = manager.beginTransaction()
      for (screen in screens) {
        val fragment = screen.fragment
        if (fragment.isAdded) transaction.remove(fragment)
      }
      transaction.commitNow()
    }
    boundLifecycle?.removeObserver(lifecycle)
    boundLifecycle = null
    parentController = null
  }

  override fun appendChild(child: HybridViewSpec) {
    require(child is HybridNavigationScreen) {
      "NavigationTabs only accepts NavigationScreen children."
    }
    screens.remove(child)
    screens.add(child)
    child.nativeState.parentReference = this
    child.onOptionsChanged = ::updateMenu
    child.onTabBarItemChanged = ::updateMenu
    updateMenu()
    updateScreens()
  }

  override fun insertBefore(child: HybridViewSpec, beforeChild: HybridViewSpec) {
    if (child === beforeChild) return
    require(child is HybridNavigationScreen) {
      "NavigationTabs only accepts NavigationScreen children."
    }
    require(beforeChild in screens) { "beforeChild does not belong to these tabs." }
    screens.remove(child)
    val index = screens.indexOf(beforeChild)
    screens.add(index, child)
    child.nativeState.parentReference = this
    child.onOptionsChanged = ::updateMenu
    child.onTabBarItemChanged = ::updateMenu
    updateMenu()
    updateScreens()
  }

  override fun removeChild(child: HybridViewSpec) {
    require(child is HybridNavigationScreen) {
      "NavigationTabs only accepts NavigationScreen children."
    }
    screens.remove(child)
    child.nativeState.parentReference = null
    child.onOptionsChanged = null
    child.onTabBarItemChanged = null
    updateMenu()
    updateScreens()
  }

  override fun addOnTabSelectedListener(listener: Callback<(Double) -> Unit>): ListenerSubscription {
    listeners.add(listener)
    val remove: Callback<() -> Unit> =
      Callback.native {
        listeners.remove(listener)
        Unit
      }
    return ListenerSubscription(remove)
  }

  private fun updateMenu() {
    val menu = bar.menu
    // Adding or removing an item inflates every item view again, so keep the existing items
    // (item IDs are tab indices) and only update their title, icon and badge.
    for (index in menu.size() - 1 downTo screens.size) menu.removeItem(index)
    for ((index, screen) in screens.withIndex()) {
      val title = screen.title ?: ""
      val item = menu.findItem(index) ?: menu.add(Menu.NONE, index, index, title)
      if (item.title != title) item.title = title
      if (item.icon !== screen.tabBarIconDrawable) item.icon = screen.tabBarIconDrawable
      updateBadge(index, screen.tabBarBadge)
    }
    updateBarSelection()
  }

  private fun updateBadge(itemId: Int, badge: String?) {
    if (badge == null) bar.removeBadge(itemId)
    else bar.getOrCreateBadge(itemId).text = badge
  }

  private fun updateBarSelection() {
    selectingFromCode = true
    bar.selectedItemId = selected
    selectingFromCode = false
  }

  private fun updateScreens() {
    val parent = parentController ?: return
    if (!parent.fragment.isAdded) return
    val manager = parent.fragment.childFragmentManager
    if (manager.isStateSaved) return
    val expected = screens.map { it.fragment }
    // React removes a selected tab before it updates the selected index.
    val active = screens.getOrNull(selected)?.fragment
    val transaction = manager.beginTransaction()
    transaction.setReorderingAllowed(true)
    for (fragment in manager.fragments) {
      if (fragment.id == content.id && fragment !in expected) transaction.remove(fragment)
    }
    for (fragment in expected) {
      if (!fragment.isAdded) transaction.add(content.id, fragment)
      if (fragment === active) {
        transaction.show(fragment)
        transaction.setMaxLifecycle(fragment, Lifecycle.State.RESUMED)
      } else {
        transaction.hide(fragment)
        transaction.setMaxLifecycle(fragment, Lifecycle.State.STARTED)
      }
    }
    transaction.setPrimaryNavigationFragment(active)
    transaction.commitNow()
  }

  companion object : HybridNavigationTabsSpec.Companion {
    override fun constructor(): HybridNavigationTabs {
      val context = AndroidHost.context
      val root = LinearLayout(context)
      root.orientation = LinearLayout.VERTICAL
      val content = FragmentContainerView(context)
      content.id = View.generateViewId()
      val contentLayout = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
      root.addView(content, contentLayout)
      val bar = makeBar(context)
      val barLayout =
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
      root.addView(bar, barLayout)
      val state = ViewState(root)
      return HybridNavigationTabs(root, content, bar, state)
    }

    private fun makeBar(context: Context): BottomNavigationView {
      val theme = com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar
      val bar = BottomNavigationView(ContextThemeWrapper(context, theme))
      padForSystemBars(bar)
      return bar
    }

    // Material pads the bar with the system window insets. They include the keyboard while the window
    // resizes for it, which lifts the bar above the keyboard. The bar stays at the bottom instead, under the keyboard.
    private fun padForSystemBars(bar: View) {
      val left = bar.paddingLeft
      val top = bar.paddingTop
      val right = bar.paddingRight
      val bottom = bar.paddingBottom
      ViewCompat.setOnApplyWindowInsetsListener(bar) { view, insets ->
        val types = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
        val bars = insets.getInsets(types)
        view.setPadding(left + bars.left, top, right + bars.right, bottom + bars.bottom)
        insets
      }
    }
  }
}
