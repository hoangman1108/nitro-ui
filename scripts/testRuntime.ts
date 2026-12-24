import { resolve } from 'node:path'
import { spawn } from 'bun'
import { bundle } from '../packages/bundler/src/bundle'

// Runs the iOS runtime's native tests on a simulator: `bun scripts/testRuntime.ts <simulator UDID>`.
const [device] = process.argv.slice(2)
if (device === undefined) throw new Error('Pass the UDID of an iOS simulator.')

const tests = resolve(import.meta.dir, '../packages/nitro-ui-runtime/tests')
for (const name of ['core', 'networking']) {
  const entry = resolve(tests, name, 'index.ts')
  const output = resolve(tests, 'native/Sources/RuntimeTestSupport/Bundles', `${name}.js`)
  await bundle(entry, output, { platform: 'ios', reactCompiler: false })
}

const xcodebuild = spawn(
  ['xcodebuild', 'test', '-quiet', '-scheme', 'NitroUIRuntimeTests-Package', '-destination', `id=${device}`, '-derivedDataPath', '.build/xcode'],
  { cwd: resolve(tests, 'native'), stdout: 'inherit', stderr: 'inherit' },
)
process.exitCode = await xcodebuild.exited
