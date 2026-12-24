import { afterEach, expect, spyOn, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { xcconfigEnvSettings } from '../src/env'
import { updateXcodeSettings, writeXcodeSettings, xcodeEnvFile, xcodeSettingsFile } from '../src/xcodeSettings'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

async function createRoot(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'nitro-ui-xcode-settings-'))
  roots.push(root)
  for (const [name, contents] of Object.entries({ 'app.json': '{ "name": "App" }', ...files })) await writeFile(join(root, name), contents)
  return root
}

async function readSettings(root: string) {
  const contents = await readFile(join(root, xcodeSettingsFile), 'utf8')
  return contents.split('\n').filter((line) => line.startsWith('NITRO_PUBLIC_') || line.startsWith('NITRO_ENV_'))
}

/** The build settings Xcode gives build phases, as `prepare` last wrote them. */
async function xcodeEnvironment(root: string) {
  const fingerprint = (await readSettings(root)).find((line) => line.startsWith('NITRO_ENV_FINGERPRINT = '))
  if (fingerprint === undefined) throw new Error('NitroUI.xcconfig has no fingerprint.')
  return { NITRO_ENV_FINGERPRINT: fingerprint.slice('NITRO_ENV_FINGERPRINT = '.length) }
}

test('Release values are the default and Debug gets its own', async () => {
  const root = await createRoot({
    '.env': 'NITRO_PUBLIC_API_URL=https://api.example.com/v1\nSECRET=hidden',
    '.env.development': 'NITRO_PUBLIC_API_URL=http://localhost:3000\nNITRO_PUBLIC_DEBUG_ONLY=1',
    '.env.production': 'NITRO_PUBLIC_RELEASE_ONLY=1',
  })
  expect(xcconfigEnvSettings(root, undefined)).toEqual([
    'NITRO_ENV_FILE = ',
    // `//` starts an xcconfig comment, and Xcode expands the empty `$()` back to nothing.
    'NITRO_PUBLIC_API_URL = https:/$()/api.example.com/v1',
    'NITRO_PUBLIC_RELEASE_ONLY = 1',
    'NITRO_PUBLIC_API_URL[config=Debug] = http:/$()/localhost:3000',
    'NITRO_PUBLIC_DEBUG_ONLY[config=Debug] = 1',
    'NITRO_PUBLIC_RELEASE_ONLY[config=Debug] =',
  ])
})

test('values an xcconfig file cannot hold are left out with a warning', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const root = await createRoot({
      '.env': 'NITRO_PUBLIC_DOLLAR=a$b\nNITRO_PUBLIC_PADDED=" padded "\nNITRO_PUBLIC_LINES="a\\nb"\nNITRO_PUBLIC_PLAIN=ok',
    })
    expect(xcconfigEnvSettings(root, undefined)).toEqual(['NITRO_ENV_FILE = ', 'NITRO_PUBLIC_PLAIN = ok'])
    const warned = warn.mock.calls.map(([message]) => String(message).split(' ')[0])
    expect(warned.sort()).toEqual(['NITRO_PUBLIC_DOLLAR', 'NITRO_PUBLIC_LINES', 'NITRO_PUBLIC_PADDED'])
  } finally {
    warn.mockRestore()
  }
})

test('the selected env file is recorded for builds Xcode starts', async () => {
  const root = await createRoot({ 'ci.env': 'NITRO_PUBLIC_A=1' })
  const envFile = join(root, 'ci.env')
  expect(xcconfigEnvSettings(root, envFile)).toEqual([`NITRO_ENV_FILE = ${envFile}`, 'NITRO_PUBLIC_A = 1'])
  expect(xcodeEnvFile({ NITRO_ENV_FILE: envFile })).toBe(envFile)
  expect(xcodeEnvFile({ NITRO_ENV_FILE: '' })).toBeUndefined()
  expect(xcodeEnvFile({})).toBeUndefined()
})

test('a build phase accepts settings that match the .env files', async () => {
  const root = await createRoot({ '.env': 'NITRO_PUBLIC_A=1' })
  await writeXcodeSettings(root, undefined)
  const before = await readFile(join(root, xcodeSettingsFile), 'utf8')
  await updateXcodeSettings(root, undefined, await xcodeEnvironment(root))
  expect(await readFile(join(root, xcodeSettingsFile), 'utf8')).toBe(before)
})

test('a build phase updates stale settings and fails the build', async () => {
  const root = await createRoot({ '.env': 'NITRO_PUBLIC_A=1\nNITRO_PUBLIC_B=1' })
  await writeXcodeSettings(root, undefined)
  const environment = await xcodeEnvironment(root)
  await writeFile(join(root, '.env'), 'NITRO_PUBLIC_A=2')
  await expect(updateXcodeSettings(root, undefined, environment)).rejects.toThrow('build again')
  expect(await readSettings(root)).toEqual([
    'NITRO_ENV_FILE = ',
    'NITRO_PUBLIC_A = 2',
    `NITRO_ENV_FINGERPRINT = ${(await xcodeEnvironment(root)).NITRO_ENV_FINGERPRINT}`,
  ])
  expect((await xcodeEnvironment(root)).NITRO_ENV_FINGERPRINT).not.toBe(environment.NITRO_ENV_FINGERPRINT)
  // The next build reads the updated settings.
  await updateXcodeSettings(root, undefined, await xcodeEnvironment(root))
})

test('settings updated by a build phase keep the App Group and URL scheme', async () => {
  const root = await createRoot({ 'app.json': '{ "name": "App", "scheme": "myapp", "ios": { "appGroup": "group.com.example.app" } }', '.env': 'NITRO_PUBLIC_A=1' })
  await writeXcodeSettings(root, undefined)
  const environment = await xcodeEnvironment(root)
  await writeFile(join(root, '.env'), 'NITRO_PUBLIC_A=2')
  await expect(updateXcodeSettings(root, undefined, environment)).rejects.toThrow('build again')
  const settings = await readFile(join(root, xcodeSettingsFile), 'utf8')
  expect(settings).toContain('NITRO_APP_GROUP = group.com.example.app\n')
  expect(settings).toContain('NITRO_URL_SCHEME = myapp\n')
  expect(settings).toContain('CODE_SIGN_ENTITLEMENTS = $(NITRO_PROJECT_ROOT)/.nitro/ios/$(TARGET_NAME).entitlements\n')
})

test('targets without NitroUI.xcconfig are left alone', async () => {
  const root = await createRoot({ '.env': 'NITRO_PUBLIC_A=1' })
  await updateXcodeSettings(root, undefined, {})
  expect(existsSync(join(root, xcodeSettingsFile))).toBe(false)
})
