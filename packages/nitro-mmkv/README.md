# NitroUI MMKV

Use `nitro-mmkv` to persist settings and cached data across app launches. The module uses MMKV on iOS and 64-bit Android.

Install the package as an app dependency.

```sh
bun add nitro-mmkv
```

Rebuild the native app after installation. The starter runs `nitro-ui prepare`
during installation to discover the module from `package.json`.
On iOS, the generated `NitroUIApp` Swift package links the module and adds it to
`.installed`, which the starter project's `AppDelegate` passes to the runtime.

On Android, `NitroActivity` initializes MMKV before the JavaScript bundle runs.
If you host the runtime outside `NitroActivity`, call
`StorageModule.initialize(applicationContext)` before evaluating JavaScript.

Open the default store with `new MMKV()` or pass a stable ID for a separate
store. Reopening the same ID reads the same data.

```ts
import { MMKV } from 'nitro-mmkv'

const storage = new MMKV()
const cache = new MMKV({ id: 'response-cache' })

storage.set('theme', 'dark')
storage.set('launchCount', 1)
storage.set('onboardingComplete', false)
cache.set('response', JSON.stringify({ status: 'ready' }))

const theme = storage.getString('theme')
const launchCount = storage.getNumber('launchCount')
const onboardingComplete = storage.getBoolean('onboardingComplete')
const keys = storage.getAllKeys()
const wasRemoved = cache.remove('response')
```

`set` accepts strings, numbers, booleans, and `ArrayBuffer` values. Read a key
with the getter for the type you stored. A missing key returns `undefined`.
Use `contains` to check for a key, `clearAll` to empty a store, and `trim` to
reclaim unused space. `length` is the key count and `byteSize` is the number of
bytes in use.

On iOS, pass `appGroup` to share a store with the app's extensions, such as
widgets. The store lives in the App Group's container and is opened in MMKV's
multi-process mode. Set `ios.appGroup` in app.json so `nitro-ui prepare` adds
the group to the app and its widget extension, and read it from
`Widgets.appGroup` in nitro-ui-widgets. Android ignores `appGroup`, because
widgets there run in the app's process.

```ts
import { MMKV } from 'nitro-mmkv'
import { Widgets } from 'nitro-ui-widgets'

const shared = new MMKV({ id: 'widgets', appGroup: Widgets.appGroup })
```

The default store ID is `mmkv.default`. Calls are synchronous, so keep values
small. Data is unencrypted and scoped to the app.
