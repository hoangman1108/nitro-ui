import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { run } from '../packages/nitro-ui-cli/src/run'
import { buildCompilers } from '../packages/nitro-hermes/scripts/build-shermes'
import { archiveIntegrity, publishedIntegrity } from './releaseRegistry'

const root = resolve(import.meta.dir, '../packages/nitro-hermes')
const source = join(root, 'hermes')
const hosts = ['darwin-arm64', 'darwin-x64', 'linux-x64', 'win32-x64'] as const
const suffix = process.platform === 'win32' ? '.exe' : ''
const compilers = ['shermes', 'hermesc'].map(name => `${name}${suffix}`)
// Windows runs npm through its npm.cmd shim.
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const manifestSchema = z.object({ name: z.string(), private: z.literal(true) }).passthrough()

/** The SDK release number does not affect host compiler compatibility. */
export async function compilerVersion() {
  const pin = execFileSync('git', ['rev-parse', 'HEAD:packages/nitro-hermes/hermes'], { cwd: root, encoding: 'utf8' })
  const revision = pin.trim()
  const recipe = createHash('sha256')
  const inputs = [
    'scripts/build-shermes.ts',
    'scripts/hermes-2411.cmake',
    'scripts/hermes-2411.patch',
    ...hosts.map(host => `compilers/${host}/package.json`),
  ]
  for (const input of inputs) {
    const path = join(root, input)
    // Windows checkouts may convert line endings, which must not change the version.
    const text = await readFile(path, 'utf8')
    recipe.update(text.replaceAll('\r\n', '\n'))
  }
  const digest = recipe.digest('hex')
  return `0.0.0-g${revision}.b${digest.slice(0, 16)}`
}

async function prepare(version: string, name: string, bin: string, temporary: string, published: string | undefined) {
  const marker = join(bin, 'version')
  // Stage both binaries before marking the workspace as ready.
  const staged = join(temporary, 'bin')
  await mkdir(staged)
  if (published === undefined) {
    const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' })
    const checkout = revision.trim()
    if (version.startsWith(`0.0.0-g${checkout}.`) === false) throw new Error('Initialize the pinned Hermes submodule before building the host compilers.')
    const changes = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: source, encoding: 'utf8' })
    if (changes !== '') throw new Error('Commit Hermes source changes and update the submodule pin before building versioned host compilers.')
    const build = join(root, '.build/hermes-cmake')
    await buildCompilers(source, build, staged)
  } else {
    const filename = `${name}-${version}.tgz`
    const response = await fetch(`https://registry.npmjs.org/${name}/-/${filename}`)
    if (response.ok === false) throw new Error(`Could not download ${filename}: HTTP ${response.status}.`)
    const archive = join(temporary, filename)
    await Bun.write(archive, response)
    const integrity = await archiveIntegrity(archive)
    if (integrity !== published) throw new Error(`Invalid npm archive for ${name}@${version}.`)
    // Relative paths, because GNU tar on Windows reads `C:` in a path as a remote host.
    const members = compilers.map(compiler => `package/bin/${compiler}`)
    await run(['tar', '-xzf', filename, '--strip-components=2', '-C', 'bin', ...members], temporary)
  }
  await mkdir(bin, { recursive: true })
  await rm(marker, { force: true })
  for (const compiler of compilers) {
    const from = join(staged, compiler)
    const to = join(bin, compiler)
    await copyFile(from, to)
    await chmod(to, 0o755)
  }
  await writeFile(marker, version)
}

export async function hostCompilers(version: string, mode: 'prepare' | 'stage' | 'publish', packDirectory?: string) {
  const host = `${process.platform}-${process.arch}`
  if (host !== 'darwin-arm64' && host !== 'darwin-x64' && host !== 'linux-x64' && host !== 'win32-x64') throw new Error(`Unsupported Hermes compiler host: ${host}`)
  if (mode === 'stage' && host === 'darwin-arm64') throw new Error('Stage the Intel Mac, Linux and Windows compilers from their x64 CI runners.')
  if (mode === 'publish' && host !== 'darwin-arm64') throw new Error('Publish the Apple Silicon Mac compilers from an Apple Silicon Mac.')
  const directory = join(root, 'compilers', host)
  const bin = join(directory, 'bin')
  const markerPath = join(bin, 'version')
  const marker = Bun.file(markerPath)
  const stamped = await marker.exists()
  const previous = stamped ? await marker.text() : undefined
  const shermes = join(bin, `shermes${suffix}`)
  const hermesc = join(bin, `hermesc${suffix}`)
  const shermesFile = Bun.file(shermes)
  const hermescFile = Bun.file(hermesc)
  const ready = previous === version && await shermesFile.exists() && await hermescFile.exists()
  if (ready && mode === 'prepare' && packDirectory === undefined) return
  const manifestPath = join(directory, 'package.json')
  const manifestFile = Bun.file(manifestPath)
  const contents: unknown = await manifestFile.json()
  const { private: privateWorkspace, ...manifest } = manifestSchema.parse(contents)
  const name = manifest.name
  const published = await publishedIntegrity(name, version)
  if (mode !== 'prepare' && published !== undefined) {
    console.log(`Already published ${name}@${version}`)
    return
  }
  const prefix = join(tmpdir(), 'nitro-hermes-')
  const temporary = await mkdtemp(prefix)
  try {
    if (ready === false) await prepare(version, name, bin, temporary, published)
    if (mode === 'prepare' && packDirectory === undefined) return
    const pkg = join(temporary, 'package')
    const packagedBin = join(pkg, 'bin')
    await mkdir(packagedBin, { recursive: true })
    for (const compiler of compilers) {
      const from = join(bin, compiler)
      const to = join(packagedBin, compiler)
      await copyFile(from, to)
    }
    const license = join(source, 'LICENSE')
    const packagedLicense = join(pkg, 'LICENSE')
    await copyFile(license, packagedLicense)
    const packagePath = join(pkg, 'package.json')
    const serialized = JSON.stringify({ ...manifest, version: version }, undefined, 2)
    await writeFile(packagePath, serialized)
    if (packDirectory !== undefined) {
      await mkdir(packDirectory, { recursive: true })
      await run([npm, 'pack', '--pack-destination', packDirectory, '--ignore-scripts'], pkg)
    }
    const flags = ['--tag', 'latest', '--access', 'public', '--registry=https://registry.npmjs.org', '--ignore-scripts']
    if (mode === 'publish') await run([npm, 'publish', ...flags], pkg)
    if (mode === 'stage') {
      // CI stages through npm trusted publishing, which can't list staged versions to skip one already waiting.
      try {
        await run([npm, 'stage', 'publish', ...flags], pkg)
      } catch (error) {
        const approved = await publishedIntegrity(name, version)
        if (approved !== undefined) return
        throw new Error(`Could not stage ${name}@${version}. If it is already staged, approve it in npm's Staged Packages tab.`, { cause: error })
      }
      console.log(`Approve ${name}@${version} with 2FA in npm's Staged Packages tab before releasing the SDK.`)
    }
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { publish: { type: 'boolean', default: false }, stage: { type: 'boolean', default: false }, pack: { type: 'string' } } })
  const version = await compilerVersion()
  const destination = values.pack === undefined ? undefined : resolve(values.pack)
  if (values.stage && values.publish) throw new Error('Choose either --stage or --publish.')
  if (values.stage) await hostCompilers(version, 'stage')
  else if (values.publish) await hostCompilers(version, 'publish')
  else await hostCompilers(version, 'prepare', destination)
}
