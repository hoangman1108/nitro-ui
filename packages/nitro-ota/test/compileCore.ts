import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { spawn } from 'bun'

const cppDir = resolve(import.meta.dir, '../cpp')
const storageDir = resolve(import.meta.dir, '../../nitro-ui-runtime/Sources/NitroBundleStorage')
const storageHeaders = join(storageDir, 'include')
const storageSource = join(storageDir, 'BundleStorage.cpp')

export async function compileCore(binaryPath: string, source: string) {
  // The host test links libcrypto directly. Device builds link Quick Crypto's prefixed copy.
  const flags = execFileSync('pkg-config', ['--cflags', '--libs', 'libcrypto'], { encoding: 'utf8' })
  const cryptoFlags = flags.trim().split(/\s+/)
  const compile = spawn([
    'clang++',
    '-std=c++20',
    '-Wall',
    '-Wextra',
    '-Werror',
    `-I${storageHeaders}`,
    storageSource,
    `-I${join(cppDir, 'include')}`,
    join(cppDir, 'OTASha256.cpp'),
    join(cppDir, 'OTAHbcValidator.cpp'),
    join(cppDir, 'OTAPatcher.cpp'),
    join(cppDir, 'OTAStore.cpp'),
    resolve(import.meta.dir, 'cpp', source),
    ...cryptoFlags,
    '-lz',
    '-o',
    binaryPath,
  ], { stdout: 'pipe', stderr: 'pipe' })
  const [compileOut, compileErr, compileStatus] = await Promise.all([
    new Response(compile.stdout).text(),
    new Response(compile.stderr).text(),
    compile.exited,
  ])
  if (compileStatus !== 0) {
    throw new Error(`clang++ failed (${compileStatus}):\n${compileOut}\n${compileErr}`)
  }
}
