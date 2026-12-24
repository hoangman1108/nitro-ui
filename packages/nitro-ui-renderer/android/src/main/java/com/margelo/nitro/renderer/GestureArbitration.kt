package com.margelo.nitro.renderer

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.ErrorSource
import com.margelo.nitro.core.UncaughtErrorReporter
import com.margelo.nitro.core.callSync

/** The `UIGestureRecognizerDelegate` relations a gesture answers for itself. */
enum class GestureRelation {
  RECOGNIZE_SIMULTANEOUSLY,
  REQUIRE_FAILURE_OF,
  BE_REQUIRED_TO_FAIL_BY,
}

/** What the [TouchArbiter] decides when a gesture is ready to leave [GestureRecognizerState.POSSIBLE]. */
enum class GestureDecision {
  BEGIN,

  /** A gesture it requires to fail is still possible. It stays possible, and the arbiter retries it later. */
  WAIT,
  FAIL,
}

/** A gesture that the [TouchArbiter] of a touch relates to the other gestures in it, as UIKit does. */
interface ArbitratedGesture {
  val recognizer: HybridGestureRecognizerSpec

  /** The arbiter of the touch the gesture takes part in. */
  var arbiter: TouchArbiter?

  /** The gesture's own answer for [relation] with [other]. False when it has no callback for it. */
  fun relates(relation: GestureRelation, other: HybridGestureRecognizerSpec): Boolean = false

  /** Whether recognizing this gesture fails [other] when the two cannot run together. */
  fun canPrevent(other: ArbitratedGesture): Boolean = true

  /** Another gesture recognized, and this one, still possible, fails. */
  fun prevent()

  /** A gesture this one waited for failed. Recognizes it now if it is still waiting. */
  fun retry() {}
}

internal val GestureRecognizerState.isActive: Boolean
  get() = this == GestureRecognizerState.BEGAN || this == GestureRecognizerState.CHANGED

internal val GestureRecognizerState.isInProgress: Boolean
  get() = this == GestureRecognizerState.POSSIBLE || isActive

/** Decides whether the gesture may leave [GestureRecognizerState.POSSIBLE] now. */
internal fun ArbitratedGesture.arbitrate(): GestureDecision = arbiter?.decide(this) ?: GestureDecision.BEGIN

/** Calls a relation callback of [this], reporting a thrown error as a no. */
internal fun <G : HybridGestureRecognizerSpec> G.relate(
  callback: Callback<(G, HybridGestureRecognizerSpec) -> Boolean>?,
  other: HybridGestureRecognizerSpec,
): Boolean {
  if (callback == null) return false
  return try {
    callback.callSync(this, other)
  } catch (error: Throwable) {
    UncaughtErrorReporter.report(ErrorSource.UI_CALLBACK, error)
    false
  }
}

/** A relation callback, as `GestureRelation<T>` in the spec. */
typealias GestureRelationCallback<G> = Callback<(G, HybridGestureRecognizerSpec) -> Boolean>
