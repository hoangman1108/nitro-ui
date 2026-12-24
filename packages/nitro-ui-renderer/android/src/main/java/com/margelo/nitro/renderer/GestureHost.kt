package com.margelo.nitro.renderer

import android.view.MotionEvent

interface GestureHost {
  var observeTouch: ((MotionEvent) -> Unit)?

  /** Set on a host that was the outermost one under a touch. See [TouchArbiter]. */
  var touchArbiter: TouchArbiter?
}

/**
 * Dispatches [event] for a host: the arbiter it owns goes first, then its own gestures, then its children through
 * [dispatch]. A host with gestures takes the whole touch so they see it to the end.
 */
internal inline fun GestureHost.dispatchObserved(event: MotionEvent, dispatch: (MotionEvent) -> Boolean): Boolean {
  val arbiter = touchArbiter
  arbiter?.beforeDispatch(event)
  try {
    val observe = observeTouch
    observe?.invoke(event)
    val handled = dispatch(event)
    return handled || observe != null
  } finally {
    // The first recognizer can create this host's arbiter during ACTION_DOWN.
    touchArbiter?.afterDispatch(event)
  }
}
