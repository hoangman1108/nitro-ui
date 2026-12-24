import { Label } from "../hybrids";
import { registerView } from "../ViewRegistry";
import { viewPropsSetters } from "../ViewPropSetters";
import type { FontAsset } from "../types/FontAsset";
import type { SharedViewProps } from "./View";
import { processColor, type ColorValue } from "../ColorValue";

/** Line limit and iOS renderer of a {@linkcode Text} that can wrap. */
type LabelRendererProps = {
  /**
   * How iOS measures and draws the text. `label` is the default and supports every prop.
   * Android ignores it.
   * @platform iOS
   */
  iosRenderer?: "label";
  /** Maximum number of lines. Zero allows unlimited lines. Defaults to zero. */
  numberOfLines?: number;
};

/** Line limit and iOS renderer of a {@linkcode Text} drawn as a single line. */
type CoreTextRendererProps = {
  /**
   * Draws the text as one line on iOS. It supports every other prop and costs less to measure
   * and draw than `label`, most of all when the text changes often. Android ignores it.
   * @platform iOS
   */
  iosRenderer: "core-text";
  /** This renderer draws a single line, so the line limit must be 1. */
  numberOfLines: 1;
};

/** Content and typography options for {@linkcode Text}. */
export type TextProps = Omit<SharedViewProps, "children"> &
  Partial<Pick<Label,
    "text" | "fontSize" | "fontWeight" |
    "lineHeight" | "textAlign" | "ellipsizeMode"
  >> & {
    /** Text color. Defaults to opaque black. */
    color?: ColorValue;
    children?: string | string[];
    /** Font face imported from a .ttf or .otf file. Omit to use the system font. */
    font?: FontAsset;
  } & (LabelRendererProps | CoreTextRendererProps);

interface TextInteraction {
  /** The `isUserInteractionEnabled` prop, if set. */
  explicit: boolean | undefined;
  hasGestures: boolean;
}

const textInteractions = new WeakMap<Label, TextInteraction>();

// UILabel ignores touches unless user interaction is enabled, so a Text with gestures enables it.
// An explicit isUserInteractionEnabled wins, in whichever order the two props are applied.
function updateInteraction(view: Label, change: Partial<TextInteraction>) {
  const current = textInteractions.get(view) ?? { explicit: undefined, hasGestures: false };
  const next: TextInteraction = { ...current, ...change };
  textInteractions.set(view, next);
  view.isUserInteractionEnabled = next.explicit ?? next.hasGestures;
}

export const Text = registerView(
  "Text",
  (props) => new Label(props.iosRenderer),
  {
    ...viewPropsSetters,
    text: (view, newText) => {
      view.text = newText;
    },
    children: (view, childrenAsText) => {
      let text = childrenAsText;
      if (Array.isArray(text)) {
        text = text.join('');
      }
      view.text = text;
    },
    color(view, value) { view.color = value === undefined ? 0x000000ff : processColor(value); },
    fontSize(view, value) { view.fontSize = value ?? 17; },
    fontWeight(view, value) { view.fontWeight = value ?? "regular"; },
    font(view, value) { view.font = value; },
    textAlign(view, value) { view.textAlign = value; },
    lineHeight(view, value) { view.lineHeight = value; },
    numberOfLines(view, value) { view.numberOfLines = value ?? 0; },
    ellipsizeMode(view, value) { view.ellipsizeMode = value ?? "tail"; },
    iosRenderer(view, value) {
      // The native label picks its renderer when it is created.
      if (__DEV__ && (value ?? "label") !== view.iosRenderer) {
        throw new Error(
          `Text cannot change iosRenderer from "${view.iosRenderer}" to "${value ?? "label"}" after it mounts. ` +
          "Give the Text a different key to create it again with the new renderer.",
        );
      }
    },
    isUserInteractionEnabled(view, value) {
      updateInteraction(view, { explicit: value });
    },
    gestureRecognizers(view, propValue) {
      updateInteraction(view, { hasGestures: propValue != null && propValue.length > 0 });
      // super:
      viewPropsSetters.gestureRecognizers?.(view, propValue)
    },
  },
);
