# NitroUI Material Symbols

Use `nitro-ui-material-symbols` to show [Material Symbols](https://fonts.google.com/icons) in an `Image` or as a tab bar icon, on Android and iOS. Its bundler plugin replaces each `{ materialSymbol }` source with the icon's SVG when the app is built, so the app contains only the icons it uses.

```sh
bun add nitro-ui-material-symbols
```

Add the plugin to `app.json` and the package's types to `tsconfig.json`:

```json
{
  "bundler": {
    "plugins": ["nitro-ui-material-symbols/bundler"]
  }
}
```

```json
{
  "compilerOptions": {
    "types": ["nitro-ui-runtime", "nitro-ui-material-symbols"]
  }
}
```

Write the source as an object literal:

```tsx
import { Image } from 'nitro-ui-renderer'

<Image image={{ materialSymbol: 'favorite', fill: true }} resizeMode="contain" layout={{ width: 24, height: 24 }} style={{ tintColor: '#ff2d55' }} />
```

`fill`, `weight` (100 to 700) and `style` (`'outlined'`, `'rounded'` or `'sharp'`) are optional. Weight 400 is included. For another weight, add its package, for example `@material-symbols/svg-300`.

To update the icons, bump `@material-symbols/svg-400` and run `bun run names` to regenerate the type-checked names.

The icons are Google's Material Symbols, licensed under Apache 2.0 and packaged by [marella/material-symbols](https://github.com/marella/material-symbols).
