# nitro-ui-harness

Runs tests inside your NitroUI app on an iOS simulator, an Android emulator, or a physical device. Tests run in the app's Hermes runtime, so they can call native modules, render real native views, and use everything your app uses.

## Setup

```sh
bun add -d nitro-ui-harness
```

Name test files `*.harness.ts` or `*.harness.tsx`. Use `*.ios.harness.ts` or `*.android.harness.ts` for tests that only apply to one platform.

```tsx
import { describe, expect, fn, it, render, waitFor } from 'nitro-ui-harness'
import { Storage } from './Storage'
import { Counter } from './Counter'

describe('Storage', () => {
  it('round-trips a value through native code', async () => {
    await Storage.set('key', 'value')
    await expect(Storage.get('key')).resolves.toBe('value')
  })
})

it('renders and updates', async () => {
  const onChange = fn()
  await render(<Counter onChange={onChange} />)
  await waitFor(() => expect(onChange).toHaveBeenCalledWith(1))
})
```

## Running

```sh
bun run nitro-ui test --platform ios
bun run nitro-ui test --platform android
```

The command builds the Debug app, installs it, and launches it with the harness server's address. Without `--device`, it uses the booted simulator or the only connected Android device. A simulator passed by name or UDID is booted if needed. Android skips the install when the device already has the same APK.

| Option | Description |
| --- | --- |
| `--platform ios\|android` | Required. |
| `--device <id>` | A simulator UDID or name, a connected iPhone's UDID, or an adb serial. |
| `--skip-build` | Installs the last Debug build instead of building. |
| `-t, --test-name-pattern <regex>` | Runs only tests whose full name matches. |
| `--test-timeout <ms>` | Default timeout for each test and hook. Defaults to 5000. |
| `--launch-timeout <ms>` | How long to wait for the app to connect. Defaults to 120000. |
| `[file patterns...]` | Runs only files whose path matches one of these regular expressions. |

The command exits with status 1 when a test or file fails.

### Test servers

Tests that need a host server, such as a local HTTP server for networking tests, can list it in `app.json`. The command starts each server before the run, waits until its port accepts connections, and stops it afterwards. A server that already listens on the port is reused. On Android, the port is forwarded with `adb reverse`, so tests on every platform reach it at `http://127.0.0.1:<port>`. An iPhone can't reach these servers, so the command stops if `app.json` lists any.

```json
{
  "harness": {
    "servers": [{ "command": ["bun", "test-server/server.ts"], "port": 9876 }]
  }
}
```

The example app's `__tests__` folder uses this for its networking tests.

## How it works

1. The host bundles every matching test file into one script, with the harness runner as its entry.
2. It launches the app with `-NitroUIDevServerURL <url> -NitroUITestRun YES` on iOS, or `--es NitroUIDevServerURL <url> --ez NitroUITestRun true` on Android. The Debug launcher opens that server directly, and because it's a test run, it doesn't remember the server or add its bundle to the saved bundle list.
3. The runner renders an empty root in the app's window and connects back over a WebSocket.
4. The host runs one file at a time. After each file, the app reloads its JavaScript runtime, so files don't share state.
5. If the app disconnects or stops responding, the running test fails (or the file, between tests), the host restarts the app, and the run continues with the next file.

Failure stack traces map back to your source files. Errors thrown from timers, animation frames, and microtasks, and unhandled promise rejections, fail the test that was running.

## API

- `describe`, `describe.only`, `describe.skip`
- `test` / `it`, with `.only`, `.skip`, and `.todo`. The third argument sets a timeout in milliseconds.
- `beforeAll`, `afterAll`, `beforeEach`, `afterEach`
- `expect` with Jest-style matchers, `.not`, `.resolves`, `.rejects`, asymmetric matchers (`expect.any`, `expect.anything`, `expect.objectContaining`, `expect.arrayContaining`, `expect.stringContaining`, `expect.stringMatching`, `expect.closeTo`), `expect.assertions`, and `expect.hasAssertions`.
- `fn` and `spyOn`. Spies are restored after each test.
- `render(element)` renders into the app's window and resolves after React commits. It returns `rerender` and `unmount`. The harness unmounts after each test.
- `waitFor(callback, { timeout, interval })` retries until the callback stops throwing.

Snapshots and module mocking are not supported.
