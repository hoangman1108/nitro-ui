import { ImageView, type DropShadowOptions } from "../../specs/Image/ImageView.nitro";
import type { View as NativeView } from "../../specs/View.nitro";
import type { PropertiesOf } from "../../types/PropertiesOf";
import { viewPropsSetters } from "../../ViewPropSetters";
import { registerView } from "../../ViewRegistry";
import type { SharedStyleProps, SharedViewProps } from "../View";
import type { ColorValue } from "../../ColorValue";
import { applyStyleProps, imageStylePropSetters } from "../../StylePropSetters";
import { isSameSymbol, loadSymbolImage, throwUnbundledMaterialSymbol, type SymbolSource } from "./SymbolSource";

export type {
  MaterialSymbolName,
  MaterialSymbolNames,
  MaterialSymbolSource,
  MaterialSymbolStyle,
  MaterialSymbolWeight,
  SFSymbolSource,
  SymbolScale,
  SymbolSource,
  SymbolWeight,
} from "./SymbolSource";
export { loadSymbolImage, throwUnbundledMaterialSymbol } from "./SymbolSource";

/** A shadow cast by the painted alpha, in logical units. */
export type DropShadow = Pick<DropShadowOptions, "offsetX" | "offsetY"> & {
  standardDeviation?: number;
  color: ColorValue;
};

export type ImageFilterStyle = {
  /** Each filter acts on the result of the previous filter. Requires Android API 31 or later. */
  filter?: readonly { dropShadow: DropShadow }[];
};

export type ImageStyleProps = SharedStyleProps & ImageFilterStyle & {
  /** Paints every visible pixel of the image in this color and keeps its alpha, for example to color an icon. */
  tintColor?: ColorValue;
};

type NativeImageProps = PropertiesOf<ImageView, NativeView>;

export type ImageProps = Omit<SharedViewProps, "children" | "style"> &
  Omit<NativeImageProps, "image"> & {
    style?: ImageStyleProps;
    /**
     * The image to show: a native image, an `ImageLoader`, or a system symbol such as `{ sfSymbol: 'star.fill' }`.
     * Symbols with the same name and options share one native image.
     */
    image?: NativeImageProps["image"] | SymbolSource;
  };

export const Image = registerView("Image", () => new ImageView(), {
  ...viewPropsSetters,
  style(view, style, previousStyle) {
    applyStyleProps(view, style, previousStyle, imageStylePropSetters);
  },
  image(view, propValue, previousPropValue) {
    if (propValue === undefined || !isSymbolSource(propValue)) {
      view.image = propValue;
      return;
    }
    // A new object for the same symbol, for example an inline literal, keeps the image.
    if (previousPropValue !== undefined && isSymbolSource(previousPropValue) && isSameSymbol(propValue, previousPropValue)) {
      return;
    }
    if ('materialSymbol' in propValue) {
      throwUnbundledMaterialSymbol(propValue);
    }
    view.image = loadSymbolImage(propValue);
  },
  recyclingKey(view, propValue) {
    view.recyclingKey = propValue;
  },
  decodeSize(view, propValue) {
    view.decodeSize = propValue;
  },
  androidEnableHardwareBitmap(view, propValue) {
    view.androidEnableHardwareBitmap = propValue;
  },
  resizeMode(view, propValue) {
    view.resizeMode = propValue;
  },
});

function isSymbolSource(source: NonNullable<ImageProps["image"]>): source is SymbolSource {
  return "sfSymbol" in source || "materialSymbol" in source;
}
