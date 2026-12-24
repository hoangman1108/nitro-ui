import { Android, iOS, type HybridObject } from "nitro-core";
import type { View } from "../View.nitro";
import type { Point } from "./PanGestureRecognizer.nitro";

export * from "#nitro/GestureRecognizer";

/** Called synchronously before recognition. Return false to fail this attempt. */
export type GestureShouldBegin<T extends GestureRecognizer> = (recognizer: T, view: View) => boolean;

/**
 * Called synchronously with another gesture that touches the same view hierarchy, such as an ancestor's gesture or
 * a scroll view's `panGestureRecognizer`. Matches the `UIGestureRecognizerDelegate` method of the
 * same name. Compare `other` with `===`.
 */
export type GestureRelation<T extends GestureRecognizer> = (recognizer: T, other: GestureRecognizer) => boolean;

// https://developer.apple.com/documentation/uikit/uigesturerecognizer/state-swift.property
export enum GestureRecognizerState {
    Possible,
    Began,
    Changed,
    Ended,
    Cancelled,
    Failed,
}

/**
 * A gesture that can be attached to a {@linkcode View}.
 *
 * Detaching preserves its callback so the gesture can be reattached. Call the
 * inherited `dispose()` when permanently finished with a gesture to detach it
 * and release its callback. Disposed gestures cannot be used again.
 *
 * @example
 * ```ts
 * const gesture = new TapGestureRecognizer();
 * gesture.onTap = onTap;
 * view.setGestureRecognizers([gesture]);
 * // Once this gesture is permanently finished:
 * gesture.dispose();
 * ```
 *
 * @see {@linkcode View.setGestureRecognizers}
 */
@Android({
  language: 'kotlin',
  allowMultipleImplementations: true,
  allowInheritance: true,
})
@iOS({
    language: "swift",
    allowInheritance: true,
    allowMultipleImplementations: true,
    protocolConformances: [{ protocol: "HybridGestureRecognizer" }],
})
export declare class GestureRecognizer extends HybridObject {
    readonly numberOfTouches: number;
    isEnabled: boolean;

    readonly state: GestureRecognizerState

    /**
     * Returns where the touch is in the coordinate system of the given view.
     * With several touches, this is their centroid.
     */
    location(inView: View): Point;
}
