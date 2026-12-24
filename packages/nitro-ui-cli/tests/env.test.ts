import { afterEach, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { envTypesFile, writeEnvTypes } from '../src/env'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

async function createRoot(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'nitro-ui-env-types-'))
  roots.push(root)
  for (const [name, contents] of Object.entries(files)) await writeFile(join(root, name), contents)
  return root
}

async function properties(root: string) {
  const contents = await readFile(join(root, envTypesFile), 'utf8')
  return contents.split('\n').filter((line) => line.startsWith('    readonly ')).map((line) => line.trim())
}

test('keys every build sets are required, the others optional', async () => {
  const root = await createRoot({
    '.env': 'NITRO_PUBLIC_SHARED=1\nSECRET=hidden',
    '.env.development': 'NITRO_PUBLIC_BOTH=dev\nNITRO_PUBLIC_DEBUG_ONLY=1',
    '.env.production': 'NITRO_PUBLIC_BOTH=prod',
  })
  await writeEnvTypes(root)
  expect(await properties(root)).toEqual([
    'readonly NITRO_PUBLIC_BOTH: string',
    'readonly NITRO_PUBLIC_DEBUG_ONLY?: string',
    'readonly NITRO_PUBLIC_SHARED: string',
  ])
})

test('a key is optional when another env file leaves it out', async () => {
  const root = await createRoot({ '.env': 'NITRO_PUBLIC_A=1\nNITRO_PUBLIC_B=1', '.env.staging': 'NITRO_PUBLIC_A=2' })
  await writeEnvTypes(root)
  expect(await properties(root)).toEqual(['readonly NITRO_PUBLIC_A: string', 'readonly NITRO_PUBLIC_B?: string'])
})

test('.local files do not change the types, so the file is the same on every machine', async () => {
  const files = { '.env': 'NITRO_PUBLIC_A=1', '.env.production': 'NITRO_PUBLIC_B=1' }
  const withoutLocal = await createRoot(files)
  const withLocal = await createRoot({ ...files, '.env.local': 'NITRO_PUBLIC_LOCAL=1', '.env.development.local': 'NITRO_PUBLIC_B=1' })
  await writeEnvTypes(withoutLocal)
  await writeEnvTypes(withLocal)
  const expected = await readFile(join(withoutLocal, envTypesFile), 'utf8')
  expect(await readFile(join(withLocal, envTypesFile), 'utf8')).toBe(expected)
  expect(await properties(withLocal)).toEqual(['readonly NITRO_PUBLIC_A: string', 'readonly NITRO_PUBLIC_B?: string'])
})

test('apps without public keys get no file', async () => {
  const root = await createRoot({ '.env': 'SECRET=hidden' })
  await writeEnvTypes(root)
  expect(existsSync(join(root, envTypesFile))).toBe(false)
})

test('removing the last public key empties an existing file', async () => {
  const root = await createRoot({ '.env': 'NITRO_PUBLIC_A=1' })
  await writeEnvTypes(root)
  await writeFile(join(root, '.env'), 'SECRET=hidden')
  await writeEnvTypes(root)
  expect(await properties(root)).toEqual([])
})

test('a directory named .env is skipped', async () => {
  const root = await createRoot({ '.env.production': 'NITRO_PUBLIC_A=1' })
  await mkdir(join(root, '.env'))
  await writeEnvTypes(root)
  expect(await properties(root)).toEqual(['readonly NITRO_PUBLIC_A?: string'])
})

/** Runs `nitro-ui env` the way the Gradle plugin does: as its own process, in the app root. */
async function printedEnv(root: string, args: string[], environment: Record<string, string> = {}) {
  const cli = join(import.meta.dir, '../src/cli.ts')
  const command = Bun.spawn([process.execPath, cli, 'env', '--root', root, ...args], {
    cwd: root,
    env: { ...process.env, ...environment },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, stderr, code] = await Promise.all([new Response(command.stdout).text(), new Response(command.stderr).text(), command.exited])
  expect(stderr).toBe('')
  expect(code).toBe(0)
  const values: unknown = JSON.parse(stdout)
  return values
}

test('nitro-ui env prints the public values of each mode as JSON', async () => {
  const root = await createRoot({
    '.env': 'NITRO_PUBLIC_SHARED=shared\nSECRET=hidden',
    '.env.development': 'NITRO_PUBLIC_API_URL=https://dev.example.com',
    '.env.production': 'NITRO_PUBLIC_API_URL=https://api.example.com',
  })
  expect(await printedEnv(root, [])).toEqual({ NITRO_PUBLIC_SHARED: 'shared', NITRO_PUBLIC_API_URL: 'https://dev.example.com' })
  expect(await printedEnv(root, ['--release'])).toEqual({ NITRO_PUBLIC_SHARED: 'shared', NITRO_PUBLIC_API_URL: 'https://api.example.com' })
})

test('nitro-ui env leaves out values Bun or the shell put in its environment', async () => {
  // Bun loads .env.development from the working directory on its own, which must not leak into Release values.
  const root = await createRoot({ '.env.development': 'NITRO_PUBLIC_DEBUG_ONLY=1' })
  expect(await printedEnv(root, ['--release'], { NITRO_PUBLIC_FROM_SHELL: 'shell' })).toEqual({})
})

test('nitro-ui env reads --env-file relative to the root', async () => {
  const root = await createRoot({ '.env': 'NITRO_PUBLIC_A=default', 'staging.env': 'NITRO_PUBLIC_A=staging' })
  expect(await printedEnv(root, ['--release', '--env-file', 'staging.env'])).toEqual({ NITRO_PUBLIC_A: 'staging' })
})
