package com.margelo.nitro.renderer

import android.view.MotionEvent
import android.view.View
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.ErrorSource
import com.margelo.nitro.core.UncaughtErrorReporter
import com.margelo.nitro.core.callSync

interface AndroidGesture : ArbitratedGesture {
  fun onTouch(host: ViewState, event: MotionEvent)

  fun cancel(view: HybridViewSpec)

  fun onClick(view: HybridViewSpec): Boolean = false

  fun onLongClick(view: HybridViewSpec): Boolean = false
}

internal fun <G : HybridGestureRecognizerSpec> G.shouldBegin(
  view: HybridViewSpec,
  predicate: Callback<(G, HybridViewSpec) -> Boolean>?,
): Boolean {
  val accepted = try {
    predicate?.callSync(this, view) ?: true
  } catch (error: Throwable) {
    UncaughtErrorReporter.report(ErrorSource.UI_CALLBACK, error)
    false
  }
  return accepted && isEnabled && state == GestureRecognizerState.POSSIBLE
}

class GestureDispatcher(private val host: ViewState, recognizers: Array<HybridGestureRecognizerSpec>) :
  View.OnTouchListener, View.OnAttachStateChangeListener {
  internal val view = host.view

  /** The arbiter of the touch these gestures are part of. */
  private var arbiter: TouchArbiter? = null
  private val handlers: List<AndroidGesture> =
    recognizers.map { recognizer ->
      require(recognizer !is HybridScrollPanGestureRecognizer) {
        "A scroll view's panGestureRecognizer cannot be attached to a view."
      }
      require(recognizer is AndroidGesture) { "Unsupported Android gesture recognizer." }
      recognizer
    }

  internal val gestures: List<ArbitratedGesture> get() = handlers

  init {
    if (view is GestureHost) view.observeTouch = { event -> onDispatched(event) }
    else view.setOnTouchListener(this)
    val clickable =
      handlers.any {
        it is HybridTapGestureRecognizer ||
          it is HybridLongPressGestureRecognizer && it.minimumPressDuration == 0.0
      }
    if (clickable) view.setOnClickListener { for (handler in handlers) handler.onClick(host.owner) }
    val longClickable = handlers.any { it is HybridLongPressGestureRecognizer }
    if (longClickable)
      view.setOnLongClickListener {
        var handled = false
        for (handler in handlers) handled = handler.onLongClick(host.owner) || handled
        handled
      }
    view.addOnAttachStateChangeListener(this)
  }

  override fun onTouch(v: View, event: MotionEvent): Boolean {
    if (!v.isEnabled) return false
    onDispatched(event)
    return true
  }

  /** An event reached the view through normal dispatch. */
  private fun onDispatched(event: MotionEvent) {
    val current = arbiter
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        current?.leave(this)
        val next = TouchArbiter.of(view)
        arbiter = next
        next?.join(this)
        // The arbiter hands the touch's ACTION_DOWN to its gestures after dispatching it. A pointer that Android splits
        // to this view during another action arrives as ACTION_DOWN too.
        if (next == null || !next.dispatchingDown) receive(event)
      }
      MotionEvent.ACTION_MOVE -> if (!delivered(current, event)) receive(event)
      MotionEvent.ACTION_UP -> {
        if (!delivered(current, event)) receive(event)
        leaveTouch()
      }
      MotionEvent.ACTION_CANCEL ->
        when {
          delivered(current, event) -> leaveTouch()
          // A scroll view took the drag, and gestures that recognize simultaneously with it keep the touch.
          current != null && current.keepsTouch(this) -> Unit
          // Another ancestor took the touch.
          else -> {
            receive(event)
            leaveTouch()
          }
        }
      else -> receive(event)
    }
  }

  private fun delivered(current: TouchArbiter?, event: MotionEvent) =
    current != null && current.delivered(this, event.actionMasked)

  /** Hands [event], in the view's coordinates, to the gestures. */
  internal fun receive(event: MotionEvent) {
    if (!view.isEnabled) return
    for (handler in handlers) handler.onTouch(host, event)
  }

  private fun leaveTouch() {
    arbiter?.leave(this)
    arbiter = null
  }

  private fun cancelGestures() {
    // Drop the whole view before retrying dependents. Otherwise cancelling a double tap can fire a
    // pending single tap on the same view as it unmounts.
    val current = handlers.firstNotNullOfOrNull { it.arbiter }
    for (handler in handlers) handler.arbiter?.remove(handler)
    for (handler in handlers) handler.cancel(host.owner)
    current?.retryPending()
  }

  override fun onViewAttachedToWindow(v: View) {}

  override fun onViewDetachedFromWindow(v: View) {
    leaveTouch()
    cancelGestures()
  }

  fun detach() {
    leaveTouch()
    cancelGestures()
    if (view is GestureHost) view.observeTouch = null else view.setOnTouchListener(null)
    view.setOnClickListener(null)
    view.setOnLongClickListener(null)
    view.isClickable = false
    view.isLongClickable = false
    view.removeOnAttachStateChangeListener(this)
  }
}
