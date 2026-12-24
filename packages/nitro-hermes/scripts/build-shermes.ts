import { access, cp } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { run } from '../../nitro-ui-cli/src/run'

const upstreamManifest = z.object({ version: z.string() })

export async function buildCompilers(source: string, directory: string, destination: string) {
  const versionPath = join(source, 'npm/hermes-compiler/package.json')
  const file = Bun.file(versionPath)
  const contents: unknown = await file.json()
  const { version } = upstreamManifest.parse(contents)
  const windows = process.platform === 'win32'
  // On Windows the default Visual Studio generator finds MSVC without a developer prompt,
  // and the static C runtime keeps the executables free of the Visual C++ Redistributable.
  // MSBuild already builds projects in parallel, so Hermes' per-file /MP would multiply the compiler processes.
  // Only Visual Studio generators take a platform, and the compiler package is for x64.
  const platform = windows && process.env.CMAKE_GENERATOR === undefined ? ['-A', 'x64'] : []
  const hostFlags = windows
    ? [...platform, '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded', '-DHERMES_MSVC_MP=OFF', '-DHERMES_ENABLE_INTL=OFF']
    : process.platform === 'linux'
      ? ['-G', 'Ninja', '-DHERMES_STATIC_LINK=ON', '-DHERMES_ENABLE_INTL=OFF']
      // Without a deployment target the compilers only run on the build machine's macOS version or newer.
      : ['-G', 'Ninja', '-DHERMES_APPLE_TARGET_PLATFORM=macosx', '-DCMAKE_OSX_DEPLOYMENT_TARGET=13.0', '-DHERMES_ENABLE_INTL=ON']

  // TODO: Remove this patch once the pin includes https://github.com/meta/hermes/pull/2411
  // for the -base-bytecode crash in https://github.com/meta/hermes/issues/2410.
  const patch = join(import.meta.dir, 'hermes-2411.cmake')
  await run([
    'cmake', '-S', source, '-B', directory,
    `-DCMAKE_PROJECT_Hermes_INCLUDE:FILEPATH=${patch}`,
    '-DCMAKE_BUILD_TYPE=Release', ...hostFlags,
    '-DHERMES_ENABLE_TEST_SUITE=OFF',
    '-DHERMES_ALLOW_BOOST_CONTEXT=0', '-DHERMES_ENABLE_DEBUGGER=OFF',
    '-DHERMES_SLOW_DEBUG=OFF', `-DHERMES_RELEASE_VERSION=${version}`,
  ], source)
  // Build shermes for generated FFI bindings and hermesc for release bytecode.
  await run(['cmake', '--build', directory, '--config', 'Release', '--target', 'shermes', 'hermesc', '--parallel', process.env.CMAKE_BUILD_PARALLEL_LEVEL ?? '8'], source)
  // Multi-config generators, such as Visual Studio, put each configuration in its own directory.
  const suffix = windows ? '.exe' : ''
  const configurationOutput = join(directory, 'bin', 'Release')
  const multiConfig = await access(join(configurationOutput, `shermes${suffix}`)).then(() => true, () => false)
  const output = multiConfig ? configurationOutput : join(directory, 'bin')
  for (const name of ['shermes', 'hermesc']) {
    const binary = join(output, `${name}${suffix}`)
    const target = join(destination, `${name}${suffix}`)
    await cp(binary, target)
  }
}
