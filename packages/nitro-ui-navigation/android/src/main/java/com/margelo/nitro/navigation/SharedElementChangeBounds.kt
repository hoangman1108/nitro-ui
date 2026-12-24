package com.margelo.nitro.navigation

import android.animation.Animator
import android.animation.AnimatorSet
import android.view.View
import android.view.ViewGroup
import androidx.transition.ChangeBounds
import androidx.transition.TransitionValues
import com.margelo.nitro.renderer.NitroViewGroup

internal class SharedElementChangeBounds : ChangeBounds() {
  override fun getTransitionProperties(): Array<String> = super.getTransitionProperties() + CHILDREN

  override fun captureStartValues(transitionValues: TransitionValues) {
    super.captureStartValues(transitionValues)
    captureChildren(transitionValues) { super.captureStartValues(it) }
  }

  override fun captureEndValues(transitionValues: TransitionValues) {
    super.captureEndValues(transitionValues)
    captureChildren(transitionValues) { super.captureEndValues(it) }
  }

  // Fragment supplies the shared element as the target. Capture its Nitro layout children
  // here so they can move with the target without assigning extra transition names.
  private fun captureChildren(values: TransitionValues, capture: (TransitionValues) -> Unit) {
    val parent = values.view as? NitroViewGroup ?: return
    if (parent.childCount == 0) return
    values.values[CHILDREN] = List(parent.childCount) { index ->
      val child = parent.getChildAt(index)
      if (child.visibility != View.VISIBLE) {
        null
      } else {
        TransitionValues(child).also {
          capture(it)
          captureChildren(it, capture)
        }
      }
    }
  }

  override fun createAnimator(
    sceneRoot: ViewGroup,
    startValues: TransitionValues?,
    endValues: TransitionValues?,
  ): Animator? {
    if (startValues == null || endValues == null) return null
    val animators = mutableListOf<Animator>()
    addBoundsAnimators(sceneRoot, startValues, endValues, animators)
    return when (animators.size) {
      0 -> null
      1 -> animators.first()
      else -> AnimatorSet().apply { playTogether(animators) }
    }
  }

  private fun addBoundsAnimators(
    sceneRoot: ViewGroup,
    start: TransitionValues,
    end: TransitionValues,
    animators: MutableList<Animator>,
  ) {
    super.createAnimator(sceneRoot, start, end)?.let(animators::add)
    val startChildren = start.values[CHILDREN] as? List<*> ?: return
    val endChildren = end.values[CHILDREN] as? List<*> ?: return
    for ((startChild, endChild) in startChildren.zip(endChildren)) {
      if (startChild is TransitionValues && endChild is TransitionValues &&
        startChild.view.javaClass == endChild.view.javaClass
      ) {
        addBoundsAnimators(sceneRoot, startChild, endChild, animators)
      }
    }
  }

  private companion object {
    const val CHILDREN = "nitroui:sharedElementChangeBounds:children"
  }
}
