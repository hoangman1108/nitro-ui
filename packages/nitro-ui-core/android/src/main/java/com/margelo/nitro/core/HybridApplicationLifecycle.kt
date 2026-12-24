package com.margelo.nitro.core

import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.ProcessLifecycleOwner

class HybridApplicationLifecycle : HybridApplicationLifecycleSpec(), AutoCloseable {
  init {
    RuntimeResources.register(this)
  }

  // The process lifecycle combines every Activity and ignores the stop and restart of a configuration change.
  private val lifecycle = ProcessLifecycleOwner.get().lifecycle
  private val listeners = mutableMapOf<Int, Callback<(ApplicationState) -> Unit>>()
  private var nextListenerId = 0
  private var lastState = ApplicationState.BACKGROUND
  private var deliveringState: ApplicationState? = null
  private val observer = LifecycleEventObserver { owner, _ ->
    // Registration replays earlier events. The owner already holds its current state.
    val current = owner.lifecycle.currentState
    val next = applicationState(current)
    if (next != lastState) {
      lastState = next
      // An earlier queued timer can add or remove subscriptions before the runtime reattaches.
      val ids = listeners.keys.toList()
      RuntimeResources.whenActive { emit(next, ids) }
    }
  }

  override val state: ApplicationState
    get() = deliveringState ?: applicationState(lifecycle.currentState)

  override fun addOnStateChangedListener(
    listener: Callback<(state: ApplicationState) -> Unit>
  ): ListenerSubscription {
    val id = nextListenerId++
    listeners[id] = listener
    if (listeners.size == 1) startObserving()
    val remove: Callback<() -> Unit> =
      Callback.native {
        listeners.remove(id)
        if (listeners.isEmpty()) stopObserving()
        Unit
      }
    return ListenerSubscription(remove)
  }

  // Observing only while listeners exist keeps apps that never subscribe free of lifecycle work.
  private fun startObserving() {
    lastState = applicationState(lifecycle.currentState)
    lifecycle.addObserver(observer)
  }

  private fun stopObserving() {
    lifecycle.removeObserver(observer)
  }

  private fun emit(state: ApplicationState, ids: List<Int>) {
    // The process may have moved on while the runtime was detached.
    val previous = deliveringState
    deliveringState = state
    try {
      for (id in ids) listeners[id]?.callOnUI(state)
    } finally {
      deliveringState = previous
    }
  }

  override fun close() = dispose()

  override fun dispose() {
    RuntimeResources.unregister(this)
    stopObserving()
    listeners.clear()
    super.dispose()
  }

  companion object : HybridApplicationLifecycleSpec.Companion {
    override fun constructor() = HybridApplicationLifecycle()
  }
}

private fun applicationState(state: Lifecycle.State) =
  when {
    state.isAtLeast(Lifecycle.State.RESUMED) -> ApplicationState.ACTIVE
    state.isAtLeast(Lifecycle.State.STARTED) -> ApplicationState.INACTIVE
    else -> ApplicationState.BACKGROUND
  }
