import { Application } from "../hybrids";
import { registerView } from "../ViewRegistry";
import { viewPropsSetters, type ViewProps as ViewPropsFromViewPropSetters } from "../ViewPropSetters";
import type { PropsWithChildren } from "react";
import type { View as ViewSpec } from "../specs/View.nitro";
import type { BoxShadowOptions, LinearGradientOptions } from "../specs/ContainerView.nitro";
import { applyStyleProps, containerStylePropSetters } from "../StylePropSetters";
import type { ColorValue } from "../ColorValue";

export { type ViewSpec }
export type { ContainerView as ViewRef } from "../specs/ContainerView.nitro";

export type TranslationStyleProps = {
  translateX?: number;
  translateY?: number;
  translateZ?: number;
};

export type ScaleStyleProps = {
  scale?: number;
  scaleX?: number;
  scaleY?: number;
};

export type RotationStyleProps = {
  /** Clockwise rotation around the view's center, in degrees. Layout keeps the unrotated frame. */
  rotate?: number;
};

/** A linear gradient used as a {@linkcode View} background. */
export type LinearGradientBackground = Omit<LinearGradientOptions, "colors"> & {
  /** Identifies a linear gradient. */
  type: "linear-gradient";
  /** At least two colors. */
  colors: ColorValue[];
};

export type SharedStyleProps<Background = ColorValue> =
  Partial<Pick<ViewSpec, "opacity" | "cornerRadius" | "maskedCorners" | "cornerCurve">> &
  TranslationStyleProps &
  ScaleStyleProps &
  RotationStyleProps & {
    borderColor?: ColorValue;
    /** A background fill. Omit to clear the fill. */
    background?: Background;
  };

export type SharedViewProps = PropsWithChildren<ViewPropsFromViewPropSetters>;

/** A shadow cast by the rounded border box, in logical units. */
export type BoxShadow = Pick<BoxShadowOptions, "offsetX" | "offsetY"> &
  Partial<Pick<BoxShadowOptions, "blurRadius" | "spreadDistance" | "inset">> & {
    color: ColorValue;
  };

export type StyleProps<Background = ColorValue | LinearGradientBackground> = SharedStyleProps<Background> & {
  /** Shadows ordered front to back. Requires Android API 31 or later. */
  boxShadow?: readonly BoxShadow[];
  /** Use the previous renderer for outset box shadows on this view on Android. Omit to use shared shadow masks. */
  androidBoxShadowRenderer?: 'renderEffect';
};

export type ViewProps<Background = ColorValue | LinearGradientBackground> =
  Omit<SharedViewProps, "style"> & { style?: StyleProps<Background> };

export const View = registerView(
  "View",
  () => Application.createView(),
  {
    ...viewPropsSetters,
    style: (view, style, previousStyle) => {
      applyStyleProps(view, style, previousStyle, containerStylePropSetters);
    },
  },
);
