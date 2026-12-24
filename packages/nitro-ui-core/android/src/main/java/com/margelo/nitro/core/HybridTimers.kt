package com.margelo.nitro.core

import java.lang.ref.WeakReference

class HybridTimers : HybridTimersSpec(), AutoCloseable {
  init {
    RuntimeResources.register(this)
  }

  private val handler = createMainHandler()
  private val timers = mutableMapOf<Double, Runnable>()
  private var nextId = 1.0

  override fun setTimeout(callback: Callback<() -> Unit>, ms: Double) =
    schedule(callback, ms, false)

  override fun setInterval(callback: Callback<() -> Unit>, ms: Double) =
    schedule(callback, ms, true)

  private fun schedule(callback: Callback<() -> Unit>, ms: Double, repeats: Boolean): Double {
    val normalized = if (ms.isFinite() && ms > 0 && ms <= Int.MAX_VALUE) ms.toLong() else 0L
    val delay = if (repeats) maxOf(normalized, 1L) else normalized
    val id = nextId++
    val owner = WeakReference(this)
    val task =
      object : Runnable {
        override fun run() {
          val scheduler = owner.get() ?: return
          if (scheduler.timers[id] !== this) return
          if (repeats) scheduler.handler.postDelayed(this, delay) else scheduler.timers.remove(id)
          callback.callOnUI(source = ErrorSource.TIMER)
        }
      }
    timers[id] = task
    handler.postDelayed(task, delay)
    return id
  }

  override fun clearTimeout(id: Double) {
    val task = timers.remove(id) ?: return
    handler.removeCallbacks(task)
  }

  override fun clearInterval(id: Double) = clearTimeout(id)

  override fun close() = dispose()

  override fun dispose() {
    RuntimeResources.unregister(this)
    for (task in timers.values) handler.removeCallbacks(task)
    timers.clear()
    super.dispose()
  }

  companion object : HybridTimersSpec.Companion {
    override fun constructor() = HybridTimers()
  }
}
