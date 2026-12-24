package com.margelo.nitro.renderer

import com.margelo.nitro.core.Callback

class HybridViewSizeObserver : HybridViewSizeObserverSpec() {
  companion object : HybridViewSizeObserverSpec.Companion {
    override fun subscribe(view: HybridViewSpec, listener: Callback<(Size) -> Unit>): ListenerSubscription {
      val state = ViewState.of(view)
      return state.observeSize(listener)
    }
  }
}
