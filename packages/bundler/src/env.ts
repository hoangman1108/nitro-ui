import { readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseEnv as parseDotenv } from 'node:util'

/** The build an environment is loaded for. Debug builds use `development`, Release builds `production`. */
export type EnvMode = 'development' | 'production'

/** Only keys with this prefix reach the app. Everything the app ships, JavaScript or native, can be extracted from it. */
export const publicEnvPrefix = 'NITRO_PUBLIC_'

const keyPattern = /^[A-Za-z_][A-Za-z0-9_]*$/

/**
 * Loads the app's public environment, the `NITRO_PUBLIC_*` keys of its `.env` files. By default it reads `.env`,
 * `.env.local`, `.env.<mode>` and `.env.<mode>.local` in `root`, with later files taking precedence. An `envFile`
 * replaces those defaults with that one file, for every mode.
 *
 * Values never come from the process environment. Bun loads the working directory's `.env` files into it on its own and
 * Xcode exports build settings into it, so a value there may belong to another mode or another env file.
 */
export function loadPublicEnv(root: string | undefined, mode: EnvMode, envFile?: string): Map<string, string> {
  const publicEnv = new Map<string, string>()
  for (const [key, value] of readEnvFiles(root, mode, envFile)) {
    if (key.startsWith(publicEnvPrefix)) publicEnv.set(key, value)
  }
  return publicEnv
}

/** Reads every key from the `.env` files {@linkcode loadPublicEnv} uses. */
export function readEnvFiles(root: string | undefined, mode: EnvMode, envFile?: string): Map<string, string> {
  let paths: string[]
  if (envFile !== undefined) {
    if (isFile(envFile) === false) throw new Error(`The env file ${envFile} does not exist.`)
    paths = [envFile]
  } else if (root !== undefined) {
    const names = ['.env', '.env.local', `.env.${mode}`, `.env.${mode}.local`]
    // A directory such as a Python virtualenv named `.env` is not an env file.
    paths = names.map((name) => join(root, name)).filter((path) => isFile(path))
  } else {
    paths = []
  }
  const env = new Map<string, string>()
  for (const path of paths) {
    const contents = readFileSync(path, 'utf8')
    for (const [key, value] of parseEnv(contents, path)) env.set(key, value)
  }
  return env
}

function isFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() === true
}

/** Finds the app root, the nearest directory above `entry` with an `app.json`. */
export function findAppRoot(entry: string): string | undefined {
  let directory = dirname(entry)
  while (true) {
    if (isFile(join(directory, 'app.json'))) return directory
    const parent = dirname(directory)
    if (parent === directory) return undefined
    directory = parent
  }
}

/** Compile-time replacements for `process.env.<KEY>` reads in the app's JavaScript. */
export function envDefines(entry: string, mode: EnvMode, envFile?: string): Record<string, string> {
  const root = findAppRoot(entry)
  if (root === undefined && envFile === undefined) return {}
  const defines: Record<string, string> = {}
  for (const [key, value] of loadPublicEnv(root, mode, envFile)) defines[`process.env.${key}`] = JSON.stringify(value)
  return defines
}

/**
 * Parses a `.env` file the way Bun loads one into `process.env`, so a file that works for the app's other Bun tools
 * works here too. Values are not expanded. Public keys become identifiers in generated code and build settings, so
 * their names may only contain letters, digits and `_`. Other keys never leave this process and are not checked.
 */
export function parseEnv(contents: string, path: string): Map<string, string> {
  const env = new Map<string, string>()
  for (const [key, value] of Object.entries(parseDotenv(contents))) {
    if (value === undefined) continue
    if (key.startsWith(publicEnvPrefix) && keyPattern.test(key) === false) {
      throw new Error(`${path}: ${JSON.stringify(key)} is not a valid name. Public keys may only contain letters, digits and _.`)
    }
    env.set(key, value)
  }
  return env
}
