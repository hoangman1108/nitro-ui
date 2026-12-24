import { cp, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { prepareNitroCore } from '../packages/nitro-ui-cli/src/prepareNitroCore'
import { packageDirectory } from '../packages/nitro-ui-cli/src/packageDirectory'
import { prepare } from '../packages/nitro-ui-cli/src/prepare'

const nitroCore = resolve(import.meta.dir, '../packages/nitro-core')
const root = resolve(import.meta.dir, '..')
const source = packageDirectory('nitro-core', root)
await prepareNitroCore({ directory: nitroCore, source: source, manifest: undefined })
const assets = resolve(import.meta.dir, '../packages/nitro-ui-cli/native/nitro-core')
await mkdir(assets, { recursive: true })
const manifest = resolve(nitroCore, 'Package.swift')
const destination = resolve(assets, 'Package.swift')
await cp(manifest, destination)
const example = resolve(root, 'apps/example')
await prepare(example, false, undefined)
