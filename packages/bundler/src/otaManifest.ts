import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { BundlePlatform } from './inlinePlatform'
import type { NativeAsset } from './NativeAsset'

export interface EmbeddedAssetVariant {
  sha256: string
  size: number
}

export type EmbeddedAssetEntry =
  | {
      kind: 'bitmap'
      name: string
      format: 'png' | 'jpg' | 'webp'
      variants: Partial<Record<'1' | '2' | '3', EmbeddedAssetVariant>>
    }
  | {
      kind: 'vector'
      name: string
      sha256: string
      size: number
    }
  | {
      kind: 'font'
      name: string
      format: 'ttf' | 'otf'
      sha256: string
      size: number
    }

export interface EmbeddedManifest {
  schemaVersion: 1
  platform: BundlePlatform
  frameworkId: string
  frameworkSpecifiers: string[]
  hbcVersion: number
  launchAsset: {
    sha256: string
    size: number
  }
  assets: EmbeddedAssetEntry[]
}

export function sha256Hex(data: Uint8Array | string): string {
  const hash = createHash('sha256')
  hash.update(data)
  return hash.digest('hex')
}

function compareCodePoints(left: string, right: string): number {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

export function toEmbeddedAssetEntries(assets: ReadonlyArray<NativeAsset>): EmbeddedAssetEntry[] {
  const sorted = [...assets].sort((left, right) => compareCodePoints(left.name, right.name))
  return sorted.map((asset): EmbeddedAssetEntry => {
    if (asset.kind === 'bitmap') {
      const variants: Partial<Record<'1' | '2' | '3', EmbeddedAssetVariant>> = {}
      const orderedVariants = [...asset.variants].sort((left, right) => left.scale - right.scale)
      for (const variant of orderedVariants) {
        let key: '1' | '2' | '3'
        if (variant.scale === 1) {
          key = '1'
        } else if (variant.scale === 2) {
          key = '2'
        } else {
          key = '3'
        }
        variants[key] = { sha256: sha256Hex(variant.data), size: variant.data.byteLength }
      }
      return { kind: 'bitmap', name: asset.name, format: asset.format, variants: variants }
    }
    if (asset.kind === 'vector') {
      return { kind: 'vector', name: asset.name, sha256: sha256Hex(asset.data), size: asset.data.byteLength }
    }
    return { kind: 'font', name: asset.name, format: asset.format, sha256: sha256Hex(asset.data), size: asset.data.byteLength }
  })
}

export function buildEmbeddedManifest(params: {
  platform: BundlePlatform
  frameworkId: string
  frameworkSpecifiers: ReadonlyArray<string>
  hbcVersion: number
  bytecode: Uint8Array
  assets: ReadonlyArray<NativeAsset>
}): EmbeddedManifest {
  return {
    schemaVersion: 1,
    platform: params.platform,
    frameworkId: params.frameworkId,
    frameworkSpecifiers: [...params.frameworkSpecifiers].sort(),
    hbcVersion: params.hbcVersion,
    launchAsset: {
      sha256: sha256Hex(params.bytecode),
      size: params.bytecode.byteLength,
    },
    assets: toEmbeddedAssetEntries(params.assets),
  }
}

/**
 * Enforces Decision 2A: OTA releases may reuse unchanged embedded SVGs, but adding or modifying an
 * `.svg` asset requires a native store build because SVGs are compiled at native build time.
 */
export function validateOTAAssetsAgainstEmbedded(
  otaAssets: ReadonlyArray<NativeAsset>,
  embedded: Pick<EmbeddedManifest, 'assets'>,
): void {
  const embeddedVectors = new Map<string, string>()
  for (const asset of embedded.assets) {
    if (asset.kind === 'vector') {
      embeddedVectors.set(asset.name, asset.sha256)
    }
  }
  const unsupported: string[] = []
  for (const asset of otaAssets) {
    if (asset.kind !== 'vector') continue
    const digest = sha256Hex(asset.data)
    if (embeddedVectors.get(asset.name) !== digest) {
      unsupported.push(asset.name)
    }
  }
  if (unsupported.length > 0) {
    const names = unsupported.sort().join(', ')
    throw new Error(
      `OTA updates cannot add or modify SVG assets (${names}). SVGs are compiled at native build time; ship a new native binary.`,
    )
  }
}

/** Reads the exact Hermes HBC bytecode format version from the pinned nitro-hermes checkout. */
export async function readHermesBytecodeVersion(nitroHermesDirectory: string): Promise<number> {
  const headerPath = join(nitroHermesDirectory, 'hermes/include/hermes/BCGen/HBC/BytecodeVersion.h')
  const contents = await readFile(headerPath, 'utf8')
  const match = /BYTECODE_VERSION\s*=\s*(\d+)/.exec(contents)
  if (match === null || match[1] === undefined) {
    throw new Error(`Could not read BYTECODE_VERSION from ${headerPath}.`)
  }
  return Number.parseInt(match[1], 10)
}
