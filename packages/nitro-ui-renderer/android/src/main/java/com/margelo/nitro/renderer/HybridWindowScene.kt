package com.margelo.nitro.renderer

import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.core.callOnUI

class HybridWindowScene(override val initialURLs: Array<String> = emptyArray()) :
  HybridWindowSceneSpec(), ActivityAttachment, AutoCloseable {
  val registeredWindows = mutableListOf<HybridWindowSpec>()
  override val windows
    get() = registeredWindows.toTypedArray()

  private val urlListeners = mutableMapOf<Int, Callback<(String) -> Unit>>()
  private val activationListeners = mutableMapOf<Int, Callback<(SceneActivationState) -> Unit>>()
  private var nextListenerId = 0
  private var lifecycle: Lifecycle? = null
  private var currentState = SceneActivationState.UNATTACHED
  private var deliveringState: SceneActivationState? = null

  override val activationState: SceneActivationState
    get() = deliveringState ?: currentState

  private val observer = LifecycleEventObserver { owner, _ ->
    // Adding an observer replays earlier events up to the Activity's current state.
    val state = owner.lifecycle.currentState
    val next = when (state) {
      Lifecycle.State.RESUMED -> SceneActivationState.FOREGROUND_ACTIVE
      Lifecycle.State.STARTED -> SceneActivationState.FOREGROUND_INACTIVE
      Lifecycle.State.CREATED -> SceneActivationState.BACKGROUND
      Lifecycle.State.INITIALIZED, Lifecycle.State.DESTROYED -> SceneActivationState.UNATTACHED
    }
    updateActivationState(next)
  }

  init {
    RuntimeResources.register(this)
    AndroidHost.register(this)
    onActivityAttached(AndroidHost.activity)
  }

  override fun onActivityAttached(activity: FragmentActivity) {
    lifecycle = activity.lifecycle
    activity.lifecycle.addObserver(observer)
  }

  override fun onActivityDetached() {
    lifecycle?.removeObserver(observer)
    lifecycle = null
    updateActivationState(SceneActivationState.UNATTACHED)
  }

  override fun addOnOpenURLListener(listener: Callback<(String) -> Unit>): ListenerSubscription {
    val id = nextListenerId++
    urlListeners[id] = listener
    val remove: Callback<() -> Unit> = Callback.native {
      urlListeners.remove(id)
      Unit
    }
    return ListenerSubscription(remove)
  }

  internal fun receiveURL(url: String) {
    val current = urlListeners.values.toList()
    for (listener in current) listener.callOnUI(url)
  }

  override fun addOnActivationStateChangedListener(
    listener: Callback<(state: SceneActivationState) -> Unit>
  ): ListenerSubscription {
    val id = nextListenerId++
    activationListeners[id] = listener
    val remove: Callback<() -> Unit> = Callback.native {
      activationListeners.remove(id)
      Unit
    }
    return ListenerSubscription(remove)
  }

  private fun updateActivationState(next: SceneActivationState) {
    if (next == currentState) return
    // A timer queued during recreation can run before the resume event is delivered.
    currentState = next
    if (activationListeners.isEmpty()) return
    val ids = activationListeners.keys.toList()
    RuntimeResources.whenActive {
      // Reads inside a queued callback describe that transition, even if the host has moved on.
      val previous = deliveringState
      deliveringState = next
      try {
        for (id in ids) activationListeners[id]?.callOnUI(next)
      } finally {
        deliveringState = previous
      }
    }
  }

  override fun close() = dispose()

  override fun dispose() {
    RuntimeResources.unregister(this)
    AndroidHost.unregister(this)
    lifecycle?.removeObserver(observer)
    lifecycle = null
    urlListeners.clear()
    activationListeners.clear()
    super.dispose()
  }

  companion object : HybridWindowSceneSpec.Companion
}
