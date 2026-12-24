import { Android, iOS } from "nitro-core";
import type { GestureRecognizer, GestureRelation, GestureShouldBegin } from "./GestureRecognizer.nitro";
import type { View } from "../View.nitro";

export * from "#nitro/LongPressGestureRecognizer";

@Android({
  language: 'kotlin',
  implementation: { className: 'HybridLongPressGestureRecognizer' },
})
@iOS({
    language: "swift",
    implementation: {
        className: "HybridLongPressGestureRecognizer",
    },
    allowInheritance: false,
})
export declare class LongPressGestureRecognizer extends GestureRecognizer {
    public constructor();

    /** The minimum press duration in seconds. Defaults to 0.5. */
    minimumPressDuration: number;
    /** The maximum movement in points before recognition fails. Defaults to 10. */
    allowableMovement: number;
    /** The number of full taps required before the final press. Defaults to 0. */
    numberOfTapsRequired: number;
    numberOfTouchesRequired: number;

    gestureRecognizerShouldBegin?: GestureShouldBegin<LongPressGestureRecognizer>;

    /**
     * Whether this gesture and `other` can be recognized at the same time. Gestures are exclusive by default, and
     * a yes from either side lets them run together.
     */
    shouldRecognizeSimultaneouslyWith?: GestureRelation<LongPressGestureRecognizer>;
    /** Whether this gesture waits for `other` to fail before it begins. */
    shouldRequireFailureOf?: GestureRelation<LongPressGestureRecognizer>;
    /** Whether `other` waits for this gesture to fail before it begins. */
    shouldBeRequiredToFailBy?: GestureRelation<LongPressGestureRecognizer>;

    /** Called when the long press begins, changes, ends, or is cancelled, with the attached view. */
    onLongPress?: (recognizer: LongPressGestureRecognizer, view: View) => void;
}
