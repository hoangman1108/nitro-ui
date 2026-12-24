import { afterEach, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bundle } from '../src/bundle'
import { envDefines, loadPublicEnv, parseEnv, readEnvFiles } from '../src/env'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

async function createApp(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'nitro-env-test-'))
  roots.push(root)
  await writeFile(join(root, 'app.json'), '{}')
  for (const [name, contents] of Object.entries(files)) await writeFile(join(root, name), contents)
  return root
}

test('parses .env files the way Bun loads them', () => {
  const contents = [
    '# comment',
    'export NITRO_PUBLIC_EXPORTED=1',
    "NITRO_PUBLIC_SINGLE='a\\nb $HOME'",
    'NITRO_PUBLIC_DOUBLE="line one\\nline two"',
    'NITRO_PUBLIC_COMMENTED=value # comment',
    'NITRO_PUBLIC_URL="https://example.com/#/home"',
    'NITRO_PUBLIC_EMPTY=',
  ].join('\n')
  expect(Object.fromEntries(parseEnv(contents, '.env'))).toEqual({
    NITRO_PUBLIC_EXPORTED: '1',
    NITRO_PUBLIC_SINGLE: 'a\\nb $HOME',
    NITRO_PUBLIC_DOUBLE: 'line one\nline two',
    NITRO_PUBLIC_COMMENTED: 'value',
    NITRO_PUBLIC_URL: 'https://example.com/#/home',
    NITRO_PUBLIC_EMPTY: '',
  })
})

test('accepts private keys and values that only other tools use', () => {
  // A server's multi-line key and a dotted name, both of which Bun loads without complaint.
  const contents = 'SERVER_KEY="-----BEGIN KEY-----\nabc\n-----END KEY-----"\nspring.datasource.url=jdbc:x\nNITRO_PUBLIC_API_URL=https://api.example.com'
  const env = parseEnv(contents, '.env')
  expect(env.get('SERVER_KEY')).toBe('-----BEGIN KEY-----\nabc\n-----END KEY-----')
  expect(env.get('NITRO_PUBLIC_API_URL')).toBe('https://api.example.com')
})

test('rejects public keys that are not identifiers', () => {
  expect(() => parseEnv('NITRO_PUBLIC_API-URL=1', '/app/.env')).toThrow('/app/.env: "NITRO_PUBLIC_API-URL" is not a valid name.')
})

test('later default files take precedence, and the other mode is left out', async () => {
  const root = await createApp({
    '.env': 'NITRO_PUBLIC_A=env\nNITRO_PUBLIC_B=env\nNITRO_PUBLIC_C=env\nNITRO_PUBLIC_D=env',
    '.env.local': 'NITRO_PUBLIC_B=local\nNITRO_PUBLIC_C=local\nNITRO_PUBLIC_D=local',
    '.env.development': 'NITRO_PUBLIC_C=development\nNITRO_PUBLIC_D=development',
    '.env.development.local': 'NITRO_PUBLIC_D=development.local',
    '.env.production': 'NITRO_PUBLIC_A=production\nNITRO_PUBLIC_E=production',
  })
  expect(Object.fromEntries(readEnvFiles(root, 'development'))).toEqual({
    NITRO_PUBLIC_A: 'env',
    NITRO_PUBLIC_B: 'local',
    NITRO_PUBLIC_C: 'development',
    NITRO_PUBLIC_D: 'development.local',
  })
  expect(Object.fromEntries(readEnvFiles(root, 'production'))).toEqual({
    NITRO_PUBLIC_A: 'production',
    NITRO_PUBLIC_B: 'local',
    NITRO_PUBLIC_C: 'local',
    NITRO_PUBLIC_D: 'local',
    NITRO_PUBLIC_E: 'production',
  })
})

test('an env file replaces the default files in every mode', async () => {
  const root = await createApp({ '.env': 'NITRO_PUBLIC_A=default', 'staging.env': 'NITRO_PUBLIC_B=staging' })
  const envFile = join(root, 'staging.env')
  expect(Object.fromEntries(loadPublicEnv(root, 'development', envFile))).toEqual({ NITRO_PUBLIC_B: 'staging' })
  expect(Object.fromEntries(loadPublicEnv(root, 'production', envFile))).toEqual({ NITRO_PUBLIC_B: 'staging' })
})

test('a missing env file or a directory in its place fails', async () => {
  const root = await createApp({})
  await mkdir(join(root, 'staging.env'))
  expect(() => readEnvFiles(root, 'development', join(root, 'missing.env'))).toThrow('does not exist')
  expect(() => readEnvFiles(root, 'development', join(root, 'staging.env'))).toThrow('does not exist')
})

test('a directory named .env is not read', async () => {
  const root = await createApp({ '.env.local': 'NITRO_PUBLIC_A=local' })
  await mkdir(join(root, '.env'))
  expect(Object.fromEntries(loadPublicEnv(root, 'development'))).toEqual({ NITRO_PUBLIC_A: 'local' })
})

test('only public keys from the files are loaded, never the process environment', async () => {
  const root = await createApp({ '.env': 'SECRET=hidden\nNITRO_PUBLIC_A=file' })
  process.env.NITRO_PUBLIC_FROM_SHELL = 'shell'
  try {
    expect(Object.fromEntries(loadPublicEnv(root, 'production'))).toEqual({ NITRO_PUBLIC_A: 'file' })
  } finally {
    delete process.env.NITRO_PUBLIC_FROM_SHELL
  }
})

test('defines come from the app root above the entry', async () => {
  const root = await createApp({ '.env': 'NITRO_PUBLIC_A="say \\"hi\\""' })
  await mkdir(join(root, 'src'))
  expect(envDefines(join(root, 'src/index.ts'), 'development')).toEqual({ 'process.env.NITRO_PUBLIC_A': JSON.stringify('say \\"hi\\"') })
})

test('the bundle inlines public values for its mode and leaves other keys out', async () => {
  const root = await createApp({
    '.env': 'SECRET=hidden\nNITRO_PUBLIC_API_URL=https://dev.example.com',
    '.env.production': 'NITRO_PUBLIC_API_URL=https://api.example.com',
    'index.ts': 'globalThis.values = [process.env.NITRO_PUBLIC_API_URL, process.env.SECRET, process.env.NITRO_PUBLIC_MISSING]\n',
  })
  const entry = join(root, 'index.ts')
  const code = async (mode: 'development' | 'production') => {
    const result = await bundle(entry, undefined, { mode: mode, reactCompiler: false })
    return result.output.map((output) => output.type === 'chunk' ? output.code : '').join('\n')
  }
  const development = await code('development')
  expect(development).toContain('"https://dev.example.com"')
  expect(development).not.toContain('hidden')
  expect(development).toContain('process.env.SECRET')
  expect(development).toContain('process.env.NITRO_PUBLIC_MISSING')
  const production = await code('production')
  expect(production).toContain('"https://api.example.com"')
  expect(production).not.toContain('dev.example.com')
})

test('writing a public value fails the build', async () => {
  const writes = [
    'process.env.NITRO_PUBLIC_API_URL = "x"',
    'process.env.NITRO_PUBLIC_API_URL ??= "x"',
    'process.env.NITRO_PUBLIC_API_URL += "/v2"',
    'process.env.NITRO_PUBLIC_API_URL++',
    'delete process.env.NITRO_PUBLIC_API_URL',
    'process.env["NITRO_PUBLIC_API_URL"] = "x"',
    '(process.env.NITRO_PUBLIC_API_URL) = "x"',
    'process.env.NITRO_PUBLIC_API_URL! = "x"',
    ';({ url: process.env.NITRO_PUBLIC_API_URL } = { url: "x" })',
    ';[process.env.NITRO_PUBLIC_API_URL = "x"] = []',
    'for (process.env.NITRO_PUBLIC_API_URL of ["x"]) {}',
  ]
  const root = await createApp({ '.env': 'NITRO_PUBLIC_API_URL=https://api.example.com' })
  for (const [index, write] of writes.entries()) {
    const entry = join(root, `write${index}.ts`)
    await writeFile(entry, `${write}\n`)
    await expect(bundle(entry, undefined, { reactCompiler: false }), write).rejects.toThrow("process.env.NITRO_PUBLIC_API_URL can't be assigned or deleted")
  }
})

test('a public key fails the build when written even if no .env file sets it', async () => {
  const root = await createApp({ 'index.ts': 'process.env.NITRO_PUBLIC_LATER = "x"\n' })
  await expect(bundle(join(root, 'index.ts'), undefined, { reactCompiler: false })).rejects.toThrow("process.env.NITRO_PUBLIC_LATER can't be assigned or deleted")
})

test('a local named process and private keys can still be written', async () => {
  const root = await createApp({
    '.env': 'NITRO_PUBLIC_API_URL=https://api.example.com',
    'index.ts': [
      'function withEnv(process: { env: Record<string, string> }) { process.env.NITRO_PUBLIC_API_URL = "param" }',
      'function later() { process.env.NITRO_PUBLIC_API_URL = "hoisted"; var process = { env: {} as Record<string, string> } }',
      'process.env.SECRET = "private"',
      'globalThis.values = [withEnv, later, process.env.NITRO_PUBLIC_API_URL]',
      '',
    ].join('\n'),
  })
  const result = await bundle(join(root, 'index.ts'), undefined, { reactCompiler: false })
  const code = result.output.map((output) => output.type === 'chunk' ? output.code : '').join('\n')
  expect(code).toContain('process.env.NITRO_PUBLIC_API_URL = "param"')
  expect(code).toContain('"https://api.example.com"')
})
