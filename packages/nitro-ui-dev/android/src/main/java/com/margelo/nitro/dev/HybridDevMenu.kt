package com.margelo.nitro.dev

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget

// Nitro calls these synchronous methods on the runtime's main thread.
class HybridDevMenu : HybridDevMenuSpec() {
  companion object : HybridDevMenuSpec.Companion {
    override fun setOnSwitchServer(onSwitchServer: Callback<() -> Unit>?) {
      DevMenu.onSwitchServer = onSwitchServer?.let { callback -> { callback.callAndForget() } }
      if (onSwitchServer == null) DevMenu.hide() else PerformanceMonitor.restore()
    }

    override fun setConnected(isConnected: Boolean) {
      DevMenu.isConnected = isConnected
    }

    override fun toggle() {
      DevMenu.toggle()
    }

    override fun hide() {
      DevMenu.hide()
    }
  }
}
