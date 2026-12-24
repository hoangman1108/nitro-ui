import { expect, test } from 'bun:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { spawn } from 'bun'
import { compilerFlags, createBsdiffPatch, sha256Hex } from 'nitro-ui-bundler/release'
import { compileCore } from './compileCore'

test('C++ OTA core passes NIST SHA-256, rollback/GC, and TS->C++ patch interop', async () => {
  const workDir = await mkdtemp(join(tmpdir(), 'nitro-ota-cxx-test-'))
  try {
    const binaryPath = join(workDir, 'ota_core_tests')
    await compileCore(binaryPath, 'OTACoreTests.cpp')

    // Compile two real Hermes .hbc files with hermesc -base-bytecode and generate a NOTAPAT1 (zlib) patch.
    const { hermescPath } = await import('nitro-hermes')
    const baseJs = join(workDir, 'r0.js')
    const nextJs = join(workDir, 'r1.js')
    const baseHbc = join(workDir, 'r0.hbc')
    const nextHbc = join(workDir, 'r1.hbc')
    await writeFile(baseJs, 'function hello(x) { return "base_v0_" + x; }\nhello(1);\n')
    await writeFile(nextJs, 'function hello(x) { return "ota_v1_" + x; }\nfunction extra() { return 42; }\nhello(extra());\n')

    expect(await spawn([hermescPath, ...compilerFlags, '-emit-binary', '-out', baseHbc, baseJs]).exited).toBe(0)
    expect(await spawn([hermescPath, ...compilerFlags, '-emit-binary', `-base-bytecode=${baseHbc}`, '-out', nextHbc, nextJs]).exited).toBe(0)

    const baseBytes = await readFile(baseHbc)
    const nextBytes = await readFile(nextHbc)
    const patchBytes = createBsdiffPatch(baseBytes, nextBytes)
    const gzipBytes = gzipSync(nextBytes, { level: 9 })
    const patchPath = join(workDir, 'r0_r1.notapat1')
    const gzipPath = join(workDir, 'r1.hbc.gz')
    await writeFile(patchPath, patchBytes)
    await writeFile(gzipPath, gzipBytes)

    const run = spawn([
      binaryPath,
      workDir,
      baseHbc,
      patchPath,
      sha256Hex(nextBytes),
      gzipPath,
    ], { stdout: 'pipe', stderr: 'pipe' })
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(run.stdout).text(),
      new Response(run.stderr).text(),
      run.exited,
    ])
    if (exitCode !== 0) {
      throw new Error(`OTACoreTests failed (${exitCode}):\n${stdout}\n${stderr}`)
    }
    expect(stdout).toContain('[PASS] Cross-language TS NOTAPAT1 patch -> C++ streaming patcher + HBC validation')
    expect(stdout).toContain('[PASS] Cross-language TS gzip -> C++ streaming decompressor')
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}, 60_000)
