# nitro-ota

Ship Hermes bytecode, images and fonts to compatible NitroUI Release builds on iOS and Android. The Callstack driver checks signed catalogs. The native store verifies downloaded bytes, applies patches and tracks launch attempts until the app confirms startup.

Install `nitro-ota` at the same version as your NitroUI packages. For Callstack, run these commands from the app directory.

```sh
bun add nitro-ota
npx @callstack/cli login
npx @callstack/cli ota init
bunx nitro-ui prepare
```

Rebuild the native app with `ota.enabled` set to `true` in `app.json`. The app needs the public values in `callstack.json`. Keep your CLI credential out of the bundle.

## Local tests

From this package, run `bun run typecheck` and `bun test`. The host tests need the pinned Hermes compilers, a C++20 compiler, pkg-config, OpenSSL 3 and zlib. The driver uses Quick Crypto for Ed25519 verification and rollout hashing. Run `bun run nitro-ui test --platform android __tests__/otaCrypto.harness.ts` from `apps/example` to exercise those calls on a device.
