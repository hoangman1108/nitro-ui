package com.margelo.nitro.navigation

import android.view.View
import android.widget.ImageView
import androidx.activity.BackEventCompat
import androidx.activity.OnBackPressedCallback
import androidx.activity.findViewTreeOnBackPressedDispatcherOwner
import androidx.fragment.app.FragmentActivity
import androidx.fragment.app.FragmentContainerView
import androidx.fragment.app.FragmentManager
import androidx.fragment.app.FragmentTransaction
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.transition.ChangeImageTransform
import androidx.transition.ChangeTransform
import androidx.transition.TransitionSet
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import com.margelo.nitro.renderer.*

class HybridNavigationStack
private constructor(
  private val content: FragmentContainerView,
  override val nativeState: ViewState,
) : HybridNavigationStackSpec(), NativeView, ViewOperations by nativeState, ActivityAttachment {
  private var boundFragment: NitroFragment? = null
  // A fragment that is removed and added again has a new Lifecycle, which is the one to follow.
  private var boundLifecycle: Lifecycle? = null
  private var parentController: HybridViewController? = null
  private val screens = mutableListOf<HybridNavigationScreen>()
  private val presentedModals = mutableListOf<ModalSheet>()
  // A sheet sliding away still holds its screen's fragment until it is gone.
  private val closingModals = mutableListOf<ModalSheet>()
  private var displayedScreen: HybridNavigationScreen? = null
  private val listeners = mutableSetOf<Callback<(Double) -> Unit>>()
  private var backGesture: BackGesture? = null
  private val onToolbarBack = View.OnClickListener { popTopScreen() }

  // Back pops down to this many screens. A split in one column has its sidebar under this stack, so there Back pops them all.
  internal var minimumScreens = 1
    set(value) {
      if (field == value) return
      field = value
      updateBack()
    }

  // A split's screens leave when React removes them, so there Back only reports the pop, and a screen can still refuse it.
  internal var popsOnBack = true

  // A split's sidebar leaves Back to the screens opened from it.
  internal var handlesBack = true
    set(value) {
      if (field == value) return
      field = value
      updateBack()
    }

  // A split's sidebar can be under the screens opened from it in one column, hidden beside them, or shown beside them while one of them has the focus.
  // Its screen then waits like one under another screen, so no navigator inside it takes Back.
  internal var isCovered = false
    set(value) {
      if (field == value) return
      field = value
      updateScreens()
    }

  private enum class BackGesturePhase { TRACKING, CANCELLING, COMMITTING }

  private class BackGesture(
    val outgoing: HybridNavigationScreen,
    val incoming: HybridNavigationScreen?,
    var preview: PredictiveBackPreview?,
    var phase: BackGesturePhase = BackGesturePhase.TRACKING,
  )

  private val back =
    object : OnBackPressedCallback(false) {
      override fun handleOnBackStarted(backEvent: BackEventCompat) {
        finishCommittingBackGesture()
        clearBackGesture()
        val outgoing = screens.lastOrNull() ?: return
        val incoming = screens.getOrNull(screens.lastIndex - 1)
        val preview = startBackPreview(outgoing, incoming, backEvent)
        backGesture = BackGesture(outgoing, incoming, preview)
        preview?.track(backEvent)
      }

      override fun handleOnBackProgressed(backEvent: BackEventCompat) {
        val gesture = backGesture ?: return
        if (gesture.phase == BackGesturePhase.TRACKING) {
          gesture.preview?.track(backEvent)
        }
      }

      override fun handleOnBackCancelled() {
        val gesture = backGesture ?: return
        if (gesture.phase != BackGesturePhase.TRACKING) return
        val preview = gesture.preview
        if (preview == null) {
          clearBackGesture()
          return
        }
        gesture.phase = BackGesturePhase.CANCELLING
        preview.cancel { clearBackGesture() }
      }

      override fun handleOnBackPressed() {
        finishCommittingBackGesture()
        val gesture = backGesture
        val handler = screens.lastOrNull()?.onAndroidBackPress
        if (gesture?.phase == BackGesturePhase.TRACKING) {
          if (!gesture.matchesStack()) {
            clearBackGesture()
            return
          }
          val preview = gesture.preview
          if (preview != null && handler == null) {
            gesture.phase = BackGesturePhase.COMMITTING
            updateBackEnabled(cards())
            preview.commit { finishBackGesture(gesture) }
            return
          }
        }
        clearBackGesture()
        when {
          handler != null -> handler.callOnUI()
          isEnabled -> popTopScreen()
          // Finishing the previous pop can leave this callback disabled at the root of its window.
          else -> backDispatcher()?.onBackPressed()
        }
      }
    }

  private fun startBackPreview(
    outgoing: HybridNavigationScreen,
    incoming: HybridNavigationScreen?,
    backEvent: BackEventCompat,
  ): PredictiveBackPreview? {
    if (incoming == null || displayedScreen !== outgoing || !content.isAttachedToWindow) return null
    // A custom back handler can veto the pop, and so can React in a split. Shared elements still use the fragment transition.
    if (!popsOnBack || outgoing.onAndroidBackPress != null || outgoing.sharedElementId != null) return null
    val swipeEdge = when (backEvent.swipeEdge) {
      BackEventCompat.EDGE_LEFT -> AndroidBackSwipeEdge.LEFT
      BackEventCompat.EDGE_RIGHT -> AndroidBackSwipeEdge.RIGHT
      else -> return null // Android can dispatch Back from a button with no swipe edge.
    }
    val transition = outgoing.androidBackTransition ?: return null
    val outgoingView = outgoing.fragment.view as? NavigationStackScreenView ?: return null
    val incomingView = incoming.fragment.view as? NavigationStackScreenView ?: return null
    if (outgoingView.parent !== content || incomingView.parent !== content) return null
    if (!outgoingView.isLaidOut || outgoingView.visibility != View.VISIBLE) return null
    if (outgoingView.animation?.hasEnded() == false) return null
    if (incomingView.visibility != View.GONE) return null
    return PredictiveBackPreview(content, outgoingView, incomingView, backEvent, swipeEdge, transition)
  }

  private fun BackGesture.matchesStack(): Boolean {
    return outgoing === screens.lastOrNull() && incoming === screens.getOrNull(screens.lastIndex - 1)
  }

  private fun clearBackGesture() {
    val gesture = backGesture
    backGesture = null
    gesture?.preview?.restore()
  }

  private fun finishCommittingBackGesture() {
    val gesture = backGesture ?: return
    if (gesture.phase == BackGesturePhase.COMMITTING) finishBackGesture(gesture)
  }

  private fun finishBackGesture(gesture: BackGesture) {
    if (backGesture !== gesture) return
    clearBackGesture()
    if (gesture.matchesStack()) popTopScreen(animated = false)
  }

  private fun popTopScreen(animated: Boolean = true) {
    if (screens.size <= minimumScreens) return
    if (!popsOnBack) {
      notifyPop(1)
      return
    }
    val removed = screens.removeAt(screens.lastIndex)
    removed.onOptionsChanged = null
    removed.nativeState.parentReference = null
    releaseScreenSurface(removed)
    updateScreens(animated)
    notifyPop(1)
  }

  private fun notifyPop(removedCount: Int) {
    val current = listeners.toList()
    for (listener in current) listener.callOnUI(removedCount.toDouble())
  }

  private val lifecycle = LifecycleEventObserver { _, event ->
    when (event) {
      Lifecycle.Event.ON_START -> {
        listenForBack()
        updateScreens()
      }
      Lifecycle.Event.ON_RESUME -> updateScreens()
      Lifecycle.Event.ON_PAUSE -> {
        val gesture = backGesture
        if (gesture?.phase == BackGesturePhase.COMMITTING) finishBackGesture(gesture)
        else clearBackGesture()
        back.isEnabled = false
      }
      else -> Unit
    }
  }

  init {
    AndroidHost.register(this)
    nativeState.bind(this)
    // A split moves a screen to another of its stacks by removing its fragment and adding it again. A stack inside that screen then starts over with it.
    content.addOnAttachStateChangeListener(
      object : View.OnAttachStateChangeListener {
        override fun onViewAttachedToWindow(view: View) {
          val fragment = parentController?.fragment ?: return
          if (fragment.lifecycle === boundLifecycle) return
          // The sheets closed with the fragment's old child manager, so they open again.
          displayedScreen = null
          presentedModals.clear()
          closingModals.clear()
          bindActivity()
        }

        override fun onViewDetachedFromWindow(view: View) = Unit
      }
    )
  }

  override fun attachTo(parent: HybridViewControllerSpec) {
    require(parent is HybridViewController) { "Expected an Android ViewController." }
    check(parentController == null || parentController === parent) {
      "The stack is already attached to another controller."
    }
    if (parentController === parent) return
    parentController = parent
    bindActivity()
  }

  private fun bindActivity() {
    val parent = parentController ?: return
    boundLifecycle?.removeObserver(lifecycle)
    clearBackGesture()
    back.remove()
    boundFragment = parent.fragment
    boundLifecycle = parent.fragment.lifecycle
    parent.fragment.lifecycle.addObserver(lifecycle)
    updateScreens()
  }

  // Back goes to the window the stack is in, and a stack inside a modal is in the sheet's window.
  private fun listenForBack() {
    val fragment = boundFragment!!
    back.remove()
    checkNotNull(backDispatcher()).addCallback(fragment, back)
  }

  private fun backDispatcher() =
    boundFragment?.view?.findViewTreeOnBackPressedDispatcherOwner()?.onBackPressedDispatcher

  override fun onActivityAttached(activity: FragmentActivity) {
    bindActivity()
  }

  override fun onActivityDetached() {
    clearBackGesture()
    boundLifecycle?.removeObserver(lifecycle)
    boundLifecycle = null
    boundFragment = null
    displayedScreen = null
    // The sheets close with the old Activity, so the new one opens them again.
    presentedModals.clear()
    back.remove()
  }

  override fun removeFromParent() {
    val parent = parentController ?: return
    clearBackGesture()
    val manager = if (parent.fragment.isAdded) parent.fragment.childFragmentManager else null
    check(manager?.isStateSaved != true) { "Detach navigation while the Activity is active." }
    for (screen in screens) releaseScreenSurface(screen)
    if (manager != null) {
      // A sheet keeps its screen's fragment in a manager of its own, so the sheets close before the screens leave.
      for (sheet in presentedModals) if (sheet.isAdded) sheet.dismissNow()
      presentedModals.clear()
      val transaction = manager.beginTransaction()
      for (screen in screens) {
        val fragment = screen.fragment
        if (fragment.isAdded) transaction.remove(fragment)
      }
      transaction.commitNow()
    }
    boundLifecycle?.removeObserver(lifecycle)
    boundLifecycle = null
    back.remove()
    boundFragment = null
    parentController = null
    displayedScreen = null
  }

  override fun appendChild(child: HybridViewSpec) {
    require(child is HybridNavigationScreen) {
      "NavigationStack only accepts NavigationScreen children."
    }
    screens.remove(child)
    screens.add(child)
    bindScreen(child)
    updateScreens()
  }

  override fun insertBefore(child: HybridViewSpec, beforeChild: HybridViewSpec) {
    if (child === beforeChild) return
    require(child is HybridNavigationScreen) {
      "NavigationStack only accepts NavigationScreen children."
    }
    require(beforeChild in screens) { "beforeChild does not belong to this stack." }
    screens.remove(child)
    val index = screens.indexOf(beforeChild)
    screens.add(index, child)
    bindScreen(child)
    updateScreens()
  }

  override fun removeChild(child: HybridViewSpec) {
    // Native back can already have removed this screen before React reconciles it.
    if (child !is HybridNavigationScreen)
      error("NavigationStack only accepts NavigationScreen children.")
    val removed = screens.remove(child)
    child.nativeState.parentReference = null
    child.onOptionsChanged = null
    if (removed) {
      releaseScreenSurface(child)
      updateScreens()
    }
  }

  private fun bindScreen(screen: HybridNavigationScreen) {
    screen.nativeState.parentReference = this
    screen.onOptionsChanged = {
      val cards = cards()
      val index = cards.indexOf(screen)
      if (index >= 0) {
        val active = index == cards.lastIndex
        updateScreenHeader(index, screen, active)
        updateBackEnabled(cards)
      }
      presentedModals.firstOrNull { it.screen === screen }?.let { sheet ->
        sheet.updateHeader()
        sheet.updateSheet()
      }
    }
  }

  // A split sets all the screens of a stack at once, so the stack never shows a step on the way there.
  // Without the fade, a screen that leaves is free for another stack as soon as this returns.
  internal fun setScreens(next: List<HybridNavigationScreen>, animated: Boolean) {
    for (screen in screens) {
      if (screen in next) continue
      screen.nativeState.parentReference = null
      screen.onOptionsChanged = null
      releaseScreenSurface(screen)
    }
    screens.clear()
    screens.addAll(next)
    for (screen in screens) bindScreen(screen)
    updateScreens(animated)
  }

  private fun updateBack() {
    val cards = cards()
    updateScreenHeaders(cards)
    updateBackEnabled(cards)
  }

  private fun releaseScreenSurface(screen: HybridNavigationScreen) {
    val fragment = screen.fragment
    (fragment.view as? NavigationStackScreenView)?.clearBackAction()
    fragment.wrapContent = null
  }

  // The first screen is always a card, so a modal always has a screen to cover.
  private fun cards() =
    screens.filter { it === screens.first() || it.presentation == ScreenPresentation.CARD }

  private fun updateScreenHeaders(cards: List<HybridNavigationScreen>) {
    cards.forEachIndexed { index, screen -> updateScreenHeader(index, screen, index == cards.lastIndex) }
  }

  private fun updateScreenHeader(index: Int, screen: HybridNavigationScreen, active: Boolean) {
    val surface = screen.fragment.view as? NavigationStackScreenView ?: return
    val canGoBack = index >= minimumScreens
    val action = if (canGoBack && active) onToolbarBack else null
    val visibilityChanged = surface.updateHeader(
      screen.title, screen.headerTintArgb, screen.headerShown, canGoBack, action,
    )
    val gesture = backGesture
    if (visibilityChanged && gesture?.phase == BackGesturePhase.TRACKING &&
      (gesture.outgoing === screen || gesture.incoming === screen)) {
      gesture.preview?.restore()
      gesture.preview = null
    }
  }

  private fun updateBackEnabled(cards: List<HybridNavigationScreen>) {
    val screen = cards.lastOrNull()
    val resumed = boundFragment?.lifecycle?.currentState == Lifecycle.State.RESUMED
    val gesture = backGesture
    val finishingRootPopWithoutHandler =
      gesture?.phase == BackGesturePhase.COMMITTING &&
        cards.size == 2 && gesture.incoming === cards.first() && cards.first().onAndroidBackPress == null
    // Let the next gesture start with another handler or Android itself while the confirmed pop finishes.
    back.isEnabled = handlesBack && resumed && !finishingRootPopWithoutHandler &&
      (cards.size > minimumScreens || screen?.onAndroidBackPress != null)
    if (gesture?.phase == BackGesturePhase.TRACKING && screen?.onAndroidBackPress != null) {
      gesture.preview?.restore()
      gesture.preview = null
    }
  }

  private fun updateScreens(animated: Boolean = true) {
    val gesture = backGesture
    if (gesture != null && !gesture.matchesStack()) {
      if (gesture.phase == BackGesturePhase.TRACKING) {
        // Keep the original target so a late commit cannot pop a different screen.
        gesture.preview?.restore()
        gesture.preview = null
      } else {
        clearBackGesture()
      }
    }
    val cards = cards()
    updateBackEnabled(cards)
    val parent = parentController ?: return
    if (!parent.fragment.isAdded) return
    val manager = parent.fragment.childFragmentManager
    if (manager.isStateSaved) return
    val expected = cards.map { it.fragment }
    val next = cards.lastOrNull()
    val active = next?.fragment
    val activeState = if (isCovered) Lifecycle.State.STARTED else Lifecycle.State.RESUMED
    val previous = displayedScreen
    val transaction = manager.beginTransaction()
    transaction.setReorderingAllowed(true)
    val sharedTransition =
      if (animated && previous != null && next != null && previous !== next && content.isLaidOut) {
        sharedElementTransition(transaction, previous, next)
      } else {
        null
      }
    if (animated && content.isAttachedToWindow)
      transaction.setCustomAnimations(android.R.anim.fade_in, android.R.anim.fade_out)
    for (fragment in manager.fragments) {
      if (fragment.id == content.id && fragment !in expected) transaction.remove(fragment)
    }
    for (fragment in expected) {
      if (!fragment.isAdded) {
        fragment.wrapContent = ::NavigationStackScreenView
        transaction.add(content.id, fragment)
      }
      if (fragment === active) {
        transaction.show(fragment)
        transaction.setMaxLifecycle(fragment, activeState)
      } else {
        transaction.hide(fragment)
        transaction.setMaxLifecycle(fragment, Lifecycle.State.STARTED)
      }
    }
    transaction.setPrimaryNavigationFragment(active)
    active?.sharedElementEnterTransition = sharedTransition
    try {
      transaction.commitNow()
      displayedScreen = next
      updateScreenHeaders(cards)
    } finally {
      active?.sharedElementEnterTransition = null
    }
    updateModals(manager, animated)
  }

  private fun updateModals(manager: FragmentManager, animated: Boolean) {
    val modals = screens.filter { it !== screens.first() && it.presentation == ScreenPresentation.MODAL }
    // Each sheet is its own window, so closing one leaves the sheets above it open.
    val closing = presentedModals.filter { it.screen !in modals }
    // A split moves its inspector out of a sheet without waiting for the sheet to slide away.
    for (sheet in closing) if (animated) sheet.dismiss() else sheet.dismissNow()
    presentedModals.removeAll(closing)
    closingModals.removeAll { !it.isAdded }
    if (animated) closingModals.addAll(closing)
    val opening = modals.filter { screen -> presentedModals.none { it.screen === screen } }
    for (screen in opening) {
      // A split shows its inspector again in a new sheet, which can only take the screen once the last one has let go of it.
      for (old in closingModals.filter { it.screen === screen }) old.dismissNow()
      closingModals.removeAll { it.screen === screen }
      releaseScreenSurface(screen)
      val sheet = ModalSheet()
      sheet.screen = screen
      sheet.onUserDismiss = { didDismissModal(sheet) }
      sheet.showNow(manager, null)
      presentedModals.add(sheet)
    }
  }

  private fun didDismissModal(sheet: ModalSheet) {
    val index = presentedModals.indexOf(sheet)
    val position = screens.indexOf(sheet.screen)
    while (presentedModals.size > index) presentedModals.removeAt(presentedModals.lastIndex)
    val removed = screens.drop(position)
    for (screen in removed) {
      screen.onOptionsChanged = null
      screen.nativeState.parentReference = null
      releaseScreenSurface(screen)
    }
    while (screens.size > position) screens.removeAt(screens.lastIndex)
    val cards = cards()
    updateBackEnabled(cards)
    updateScreenHeaders(cards)
    notifyPop(removed.size)
  }

  private fun sharedElementTransition(
    transaction: FragmentTransaction,
    previous: HybridNavigationScreen,
    next: HybridNavigationScreen,
  ): TransitionSet? {
    // React owns the back stack, so FragmentManager sees both directions as forward transactions.
    val id = if (previous in screens) next.sharedElementId else previous.sharedElementId
    if (id == null) return null
    val source = previous.findSharedElement(id) ?: return null
    if (source.transitionName == null) return null
    val destination = next.findSharedElement(id) ?: return null
    val destinationName = destination.transitionName ?: return null
    transaction.addSharedElement(source, destinationName)
    val transition = TransitionSet()
    val bounds = SharedElementChangeBounds()
    val transform = ChangeTransform()
    transition.addTransition(bounds)
    transition.addTransition(transform)
    if (source is ImageView && destination is ImageView) {
      val imageTransform = ChangeImageTransform()
      transition.addTransition(imageTransform)
    }
    return transition
  }

  override fun addOnPopListener(listener: Callback<(Double) -> Unit>): ListenerSubscription {
    listeners.add(listener)
    val remove: Callback<() -> Unit> =
      Callback.native {
        listeners.remove(listener)
        Unit
      }
    return ListenerSubscription(remove)
  }

  companion object : HybridNavigationStackSpec.Companion {
    override fun constructor(): HybridNavigationStack {
      val content = FragmentContainerView(AndroidHost.context)
      content.id = View.generateViewId()
      return HybridNavigationStack(content, ViewState(content))
    }
  }
}
