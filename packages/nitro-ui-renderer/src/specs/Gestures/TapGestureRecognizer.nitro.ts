import { Android, iOS } from "nitro-core";
import type { GestureRecognizer, GestureRelation, GestureShouldBegin } from "./GestureRecognizer.nitro";
import type { View } from "../View.nitro";

export * from "#nitro/TapGestureRecognizer";

@Android({
  language: 'kotlin',
  implementation: { className: 'HybridTapGestureRecognizer' },
})
@iOS({
    language: "swift",
    implementation: {
        className: "HybridTapGestureRecognizer",
    },
    allowInheritance: false,
})
export declare class TapGestureRecognizer extends GestureRecognizer {
    public constructor();

    numberOfTapsRequired: number;
    numberOfTouchesRequired: number;

    gestureRecognizerShouldBegin?: GestureShouldBegin<TapGestureRecognizer>;

    /**
     * Whether this gesture and `other` can be recognized at the same time. Gestures are exclusive by default, and
     * a yes from either side lets them run together.
     */
    shouldRecognizeSimultaneouslyWith?: GestureRelation<TapGestureRecognizer>;
    /** Whether this gesture waits for `other` to fail before it begins. */
    shouldRequireFailureOf?: GestureRelation<TapGestureRecognizer>;
    /** Whether `other` waits for this gesture to fail before it begins. */
    shouldBeRequiredToFailBy?: GestureRelation<TapGestureRecognizer>;

    /** Called when a tap is recognized, with the view the recognizer is attached to. */
    onTap?: (recognizer: TapGestureRecognizer, view: View) => void
}
