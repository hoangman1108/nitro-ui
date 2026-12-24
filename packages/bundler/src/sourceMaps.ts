import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { SourceMap, type SourceMapPayload } from 'node:module'
import { relative, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type { BundleError } from 'rolldown'
import { highlightExcerpt } from './excerpt'

type RawMap = Omit<SourceMapPayload, 'file' | 'sourceRoot'> & Partial<Pick<SourceMapPayload, 'file' | 'sourceRoot'>>
type Location = { file: string; code?: string | null; line: number; column: number }

const base64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const maxMaps = 256
const maxEditorLocations = 512

// Bun skips one-field, sourceless segments when finding an entry.
function isUnmapped(mappings: string, line: number, column: number) {
  let start = 0
  for (let i = 0; i < line; i++) {
    const end = mappings.indexOf(';', start)
    if (end === -1) return true
    start = end + 1
  }
  const end = mappings.indexOf(';', start)
  const segments = mappings.slice(start, end === -1 ? undefined : end).split(',')
  let generatedColumn = 0
  let mapped = false
  let exact = false

  for (const segment of segments) {
    if (segment === '') continue
    let value = 0
    let shift = 0
    let index = 0
    let digit: number
    do {
      digit = base64.indexOf(segment[index++]!)
      value += (digit & 31) * 2 ** shift
      shift += 5
    } while (digit >= 32)
    generatedColumn += value % 2 === 0 ? value / 2 : -(value - 1) / 2
    if (generatedColumn > column || (exact === true && generatedColumn === column)) break
    mapped = index < segment.length
    exact = generatedColumn === column
  }
  return mapped === false
}

/** Finds where a file imports a module. The line is one-based and the column zero-based, as in Rolldown's locations. */
function importPosition(source: string, specifier: string) {
  for (const [index, line] of source.split('\n').entries()) {
    for (const match of line.matchAll(/\b(?:from|import|require)\s*\(?\s*(['"])(.*?)\1/g)) {
      if (match[2] === specifier) return { line: index + 1, column: match.index + match[0].length - specifier.length - 2 }
    }
  }
  return undefined
}

export class SourceMaps {
  private maps = new Map<string, SourceMap | Location>()

  private editorLocations = new Map<string, string>()

  constructor(private root: string) {}

  editorFile(id: string) {
    return this.editorLocations.get(id)
  }

  add(code: string, map: RawMap | string) {
    const raw = typeof map === 'string' ? map : JSON.stringify(map)
    const hash = createHash('sha256').update(code).update('\0').update(raw).digest('hex')
    const url = `nitro:///${hash}.js`
    if (this.maps.has(url)) {
      const sourceMap = this.maps.get(url)!
      this.maps.delete(url)
      this.maps.set(url, sourceMap)
    } else {
      const data: RawMap = typeof map === 'string' ? JSON.parse(map) : map
      const payload: SourceMapPayload = { ...data, file: data.file ?? '', sourceRoot: data.sourceRoot ?? '' }
      this.register(new SourceMap(payload), url)
    }
    return `${code}\n//# sourceURL=${url}`
  }

  private register(map: SourceMap | Location, url = `nitro:///${randomUUID()}.js`) {
    this.maps.set(url, map)
    if (this.maps.size > maxMaps) this.maps.delete(this.maps.keys().next().value!)
    return url
  }

  private original(url: string, line: number, column: number): Location | undefined {
    const map = this.maps.get(url)
    if (map == null) return
    if (!(map instanceof SourceMap)) return map
    const position = map.findEntry(line - 1, column - 1)
    if (!('originalSource' in position) || isUnmapped(map.payload.mappings, line - 1, column - 1)) return
    return {
      file: resolve(map.payload.sourceRoot, position.originalSource),
      code: map.payload.sourcesContent[map.payload.sources.indexOf(position.originalSource)],
      line: position.originalLine + 1,
      column: position.originalColumn + 1,
    }
  }

  async buildError(error: BundleError) {
    const diagnostic = error.errors?.find((error) => error.loc?.file != null)
    if (diagnostic?.loc?.file == null) return stripVTControlCharacters(error.message)
    const { file } = diagnostic.loc
    const message = stripVTControlCharacters(diagnostic.message)
    const source = await readFile(file, 'utf8').catch(() => undefined)
    if (source == null) return message
    // Rolldown resolves imports after the React Compiler ran, so its position is in the compiled code.
    const original = diagnostic.code === 'UNRESOLVED_IMPORT' && diagnostic.exporter !== undefined ? importPosition(source, diagnostic.exporter) : undefined
    const { line, column } = original ?? diagnostic.loc
    const url = this.register({ file: resolve(file), code: source, line, column: column + 1 })
    return `${message.split('\n')[0]}\n    at compile (${url}:1:1)`
  }

  async symbolicate(message: string) {
    const locations: { file: string; code: string; line: number; column: number; editorLocation: string }[] = []
    const mapped = message.replace(/(nitro:\/\/\/[^\s)]+\.js):(\d+):(\d+)/g, (frame, url, line, column) => {
      if (Number(line) < 1 || Number(column) < 1) return frame
      const original = this.original(url, Number(line), Number(column))
      if (original == null) return frame
      const file = relative(this.root, original.file)
      const editorFile = `${original.file}:${original.line}:${original.column}`
      const editorLocation = createHash('sha256').update(editorFile).digest('hex')
      this.editorLocations.delete(editorLocation)
      this.editorLocations.set(editorLocation, editorFile)
      if (this.editorLocations.size > maxEditorLocations) this.editorLocations.delete(this.editorLocations.keys().next().value!)
      if (original.code != null) locations.push({ file, code: original.code, line: original.line, column: original.column, editorLocation })
      return `${file}:${original.line}:${original.column}`
    })
    const frames = mapped.split('\n').flatMap((line) => {
      const match = /^\s*at (?:(.*?) \()?(.+?):(\d+):(\d+)\)?$/.exec(line)
      if (match == null) return []
      const [, name, file, row, column] = match
      const location = locations.find((location) => location.file === file && location.line === Number(row) && location.column === Number(column))
      const internal = location == null || file!.startsWith('../') || file!.includes('node_modules/')
      return [{
        name: name ?? '(anonymous)',
        file: file!.includes('/Containers/') ? file!.split('/').pop()! : file!.replace(/^.*node_modules\//, ''),
        line: Number(row), column: Number(column), internal,
        editorLocation: location?.editorLocation ?? null,
      }]
    })
    const location = locations.find(({ file }) => file.startsWith('../') === false && file.includes('node_modules/') === false)
      ?? locations[0]
    if (location == null) return { message: mapped, frames, source: null }

    const excerpt = await highlightExcerpt(location)
    return {
      message: mapped,
      frames,
      source: {
        fileName: location.file,
        line: location.line,
        column: location.column,
        editorLocation: location.editorLocation,
        ...excerpt,
      },
    }
  }
}
