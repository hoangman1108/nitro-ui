import { Android, iOS } from "nitro-core";
import type { GestureRecognizer, GestureRelation, GestureShouldBegin } from "./GestureRecognizer.nitro";
import type { View } from "../View.nitro";

export * from "#nitro/PanGestureRecognizer";

export type Point = { x: number; y: number };

@Android({
  language: 'kotlin',
  implementation: { className: 'HybridPanGestureRecognizer' },
})
@iOS({
    language: "swift",
    implementation: {
        className: "HybridPanGestureRecognizer",
    },
    allowInheritance: false,
})
export declare class PanGestureRecognizer extends GestureRecognizer {
    public constructor();

    maximumNumberOfTouches: number;
    minimumNumberOfTouches: number;

    /**
     * Interprets the pan gesture in the coordinate system of the specified view.
     */
    translation(inParent: View): Point;

    /**
     * Interprets the velocity of the pan gesture in the coordinate system of the specified view.
     */
    velocity(inParent: View): Point;

    gestureRecognizerShouldBegin?: GestureShouldBegin<PanGestureRecognizer>;

    /**
     * Whether this gesture and `other` can be recognized at the same time. Gestures are exclusive by default, and
     * a yes from either side lets them run together.
     */
    shouldRecognizeSimultaneouslyWith?: GestureRelation<PanGestureRecognizer>;
    /** Whether this gesture waits for `other` to fail before it begins. */
    shouldRequireFailureOf?: GestureRelation<PanGestureRecognizer>;
    /** Whether `other` waits for this gesture to fail before it begins. */
    shouldBeRequiredToFailBy?: GestureRelation<PanGestureRecognizer>;

    /** Called as the pan changes state, with the view the recognizer is attached to. */
    onPan?: (recognizer: PanGestureRecognizer, view: View) => void
}
