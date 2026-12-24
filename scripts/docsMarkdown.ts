import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import { z } from 'zod'

// The meta.json keys this converter implements. A strict object makes any other key fail the release.
const metaSchema = z.strictObject({
  title: z.string().optional(),
  pages: z.array(z.string()),
  pagesIndex: z.string().optional(),
  defaultOpen: z.boolean().optional(),
})
const frontmatterSchema = z.object({ title: z.string(), description: z.string() })
const siteUrl = 'https://nitro-ui.com'
const frontmatterPattern = /^---\n([\s\S]*?)\n---\n/
const separatorPattern = /^---(.+)---$/
const fenceOpeningPattern = /^ {0,3}(`{3,}|~{3,})/
const fenceClosingPattern = /^ {0,3}(`{3,}|~{3,})[ \t]*$/
const figureImportPattern = /^import \{ (\w+) \} from '@\/components\/figures\/[\w/-]+'$/
const figurePattern = /^<(\w+) \/>$/
// The converter requires these exact imports before the corresponding tags.
// Tags occupy their own lines and accept one double-quoted prop. The values
// exclude ampersands to keep unconverted MDX entities out of the Markdown.
const calloutComponent = {
  importLine: "import { Callout } from 'fumadocs-ui/components/callout'",
  openPattern: /^<Callout title="([^"&]+)">$/,
  close: '</Callout>',
}
const copyPromptComponent = {
  importLine: "import { CopyPrompt } from '@/components/copy-prompt'",
  pattern: /^<CopyPrompt prompt="([^"&]+)" \/>$/,
}
const anchorPattern = /<a id="[\w-]+" href="([^"]+)">([^<]*)<\/a>/g
const spanPattern = /<span id="[\w-]+">([^<]*)<\/span>/g
const linkPattern = /\]\(([^)]*)\)/g

type Meta = z.output<typeof metaSchema>
type NavigationItem = { type: 'separator', title: string } | { type: 'page', file: string }
type Content = { pages: Set<string>, folders: Set<string>, metas: Map<string, Meta> }

export type DocsPage = { title: string, description: string, path: string }
export type DocsSection = { title: string, pages: DocsPage[] }

/**
 * Writes the fumadocs content in `contentDirectory` as Markdown to `destination`, one file per page at its site path,
 * and returns the pages grouped by the sidebar sections of the root `meta.json`. Throws on navigation or MDX that
 * the conversion does not handle.
 */
export async function writeDocsMarkdown(contentDirectory: string, destination: string): Promise<DocsSection[]> {
  const content = await readContent(contentDirectory)
  const outputPaths = new Map<string, string>()
  const pathsBySlug = new Map<string, string>()
  for (const file of content.pages) {
    const segments = file.slice(0, -'.mdx'.length).split('/').filter((segment) => /^\(.+\)$/.test(segment) === false)
    if (segments.at(-1) === 'index') segments.pop()
    const slug = segments.join('/')
    if (pathsBySlug.has(slug)) throw new Error(`${file} has the same URL as another page.`)
    const path = slug === '' ? 'index.md' : `${slug}.md`
    pathsBySlug.set(slug, path)
    outputPaths.set(file, path)
  }
  const navigation = folderItems(content, '')
  const sections: DocsSection[] = []
  const reached = new Set<string>()
  for (const item of navigation) {
    if (item.type === 'separator') {
      sections.push({ title: item.title, pages: [] })
      continue
    }
    if (reached.has(item.file)) throw new Error(`${item.file} appears more than once in the meta.json navigation.`)
    reached.add(item.file)
    const section = sections.at(-1)
    if (section === undefined) throw new Error(`${item.file} comes before the first separator in meta.json.`)
    const path = outputPaths.get(item.file)
    if (path === undefined) throw new Error(`${item.file} has no output path.`)
    const source = await Bun.file(join(contentDirectory, item.file)).text()
    const frontmatter = frontmatterPattern.exec(source)
    if (frontmatter === null) throw new Error(`${item.file} has no frontmatter.`)
    const data: unknown = Bun.YAML.parse(frontmatter[1] ?? '')
    const { title, description } = parse(frontmatterSchema, data, item.file)
    const bodyStart = frontmatter[0].split('\n').length
    const bodySource = source.slice(frontmatter[0].length)
    const body = convertBody(item.file, bodyStart, bodySource, path, pathsBySlug)
    const outputPath = join(destination, path)
    await mkdir(dirname(outputPath), { recursive: true })
    await writeFile(outputPath, `# ${title}\n\n${description}\n\n${body}\n`)
    section.pages.push({ title: title, description: description, path: path })
  }
  for (const file of content.pages) {
    if (reached.has(file) === false) throw new Error(`${file} is not reachable from the meta.json navigation.`)
  }
  return sections
}

async function readContent(directory: string): Promise<Content> {
  const glob = new Bun.Glob('**/*')
  const files = await Array.fromAsync(glob.scan({ cwd: directory }))
  const pages = new Set<string>()
  const folders = new Set<string>()
  const metas = new Map<string, Meta>()
  for (const globPath of files) {
    const file = globPath.replaceAll('\\', '/')
    const name = posix.basename(file)
    const folder = parentOf(file)
    if (name === 'meta.json') {
      const contents: unknown = await Bun.file(join(directory, file)).json()
      const meta = parse(metaSchema, contents, file)
      metas.set(folder, meta)
    } else if (name.endsWith('.mdx')) {
      pages.add(file)
    } else {
      throw new Error(`${file} is neither an MDX page nor a meta.json file.`)
    }
    let ancestor = folder
    while (ancestor !== '') {
      folders.add(ancestor)
      ancestor = parentOf(ancestor)
    }
  }
  return { pages: pages, folders: folders, metas: metas }
}

// Flattens a folder the way fumadocs orders its sidebar: the folder's index page first unless meta.json lists it,
// then the listed entries. Without meta.json, the other pages and then the subfolders follow by name.
function folderItems(content: Content, folder: string): NavigationItem[] {
  const meta = content.metas.get(folder)
  const metaFile = childPath(folder, 'meta.json')
  const location = folder === '' ? 'the content root' : folder
  const indexName = meta?.pagesIndex ?? (folder === '' ? undefined : 'index')
  let index: string | undefined
  if (indexName !== undefined) {
    const indexFile = childPath(folder, `${indexName}.mdx`)
    if (content.pages.has(indexFile)) {
      index = indexFile
    } else if (meta?.pagesIndex !== undefined) {
      throw new Error(`${metaFile} sets pagesIndex to "${meta.pagesIndex}", which is not a page in ${location}.`)
    }
  }
  if (meta === undefined) {
    const pages = Array.from(content.pages).filter((page) => parentOf(page) === folder && page !== index).sort(compare)
    const folders = Array.from(content.folders).filter((path) => parentOf(path) === folder).sort(compare)
    const indexItems = index === undefined ? [] : [index]
    const pageItems = [...indexItems, ...pages].map((file): NavigationItem => ({ type: 'page', file: file }))
    const folderItemLists = folders.map((path) => folderItems(content, path))
    return pageItems.concat(...folderItemLists)
  }
  const items: NavigationItem[] = []
  for (const entry of meta.pages) {
    const separator = separatorPattern.exec(entry)?.[1]
    if (separator !== undefined) {
      if (folder !== '') throw new Error(`${metaFile} has a separator. Only the root meta.json can have separators.`)
      items.push({ type: 'separator', title: separator })
      continue
    }
    if (entry === '...' || entry === 'z...a' || entry.startsWith('!') || entry.startsWith('[')) {
      throw new Error(`${metaFile} uses "${entry}", which the docs converter does not support.`)
    }
    const extract = entry.startsWith('...')
    const name = extract ? entry.slice('...'.length) : entry
    const path = childPath(folder, name)
    const page = `${path}.mdx`
    if (content.folders.has(path)) {
      items.push(...folderItems(content, path))
    } else if (extract === false && content.pages.has(page)) {
      items.push({ type: 'page', file: page })
    } else {
      throw new Error(`${metaFile} lists "${entry}", which is not a page or folder in ${location}.`)
    }
  }
  const indexListed = items.some((item) => item.type === 'page' && item.file === index)
  if (index === undefined || indexListed) return items
  return [{ type: 'page', file: index }, ...items]
}

function convertBody(file: string, firstLine: number, body: string, path: string, pathsBySlug: Map<string, string>): string {
  const lines: string[] = []
  const figures = new Set<string>()
  const componentImports = new Set<string>()
  let callout: string[] | undefined
  let fence: string | undefined
  for (const [index, line] of body.split('\n').entries()) {
    const location = `${file}:${firstLine + index}`
    const output = callout ?? lines
    if (fence !== undefined) {
      output.push(line)
      const closing = fenceClosingPattern.exec(line)?.[1]
      if (closing !== undefined && closing.startsWith(fence)) fence = undefined
      continue
    }
    const opening = fenceOpeningPattern.exec(line)?.[1]
    if (opening !== undefined) {
      fence = opening
      output.push(line)
      continue
    }
    // Figures are interactive site components with no Markdown equivalent.
    const figureImport = figureImportPattern.exec(line)?.[1]
    if (figureImport !== undefined) {
      figures.add(figureImport)
      continue
    }
    const figure = figurePattern.exec(line)?.[1]
    if (figure !== undefined && figures.has(figure)) continue
    if (line === calloutComponent.importLine || line === copyPromptComponent.importLine) {
      componentImports.add(line)
      continue
    }
    const title = calloutComponent.openPattern.exec(line)?.[1]
    if (title !== undefined && componentImports.has(calloutComponent.importLine) && callout === undefined) {
      const heading = convertLine(location, title, path, pathsBySlug)
      callout = [`**${heading}**`, '']
      continue
    }
    if (line === calloutComponent.close && callout !== undefined) {
      if (callout.at(-1) === '') callout.pop()
      for (const quoteLine of callout) {
        const quoted = quoteLine === '' ? '>' : `> ${quoteLine}`
        lines.push(quoted)
      }
      lines.push('')
      callout = undefined
      continue
    }
    const prompt = copyPromptComponent.pattern.exec(line)?.[1]
    if (prompt !== undefined && componentImports.has(copyPromptComponent.importLine)) {
      output.push('```text', prompt, '```')
      continue
    }
    if (/^(import|export)\b/.test(line)) throw new Error(`${location}: unsupported MDX statement: ${line}`)
    const previous = output.at(-1)
    if (line.trim() === '' && (previous === undefined || previous.trim() === '')) continue
    const converted = convertLine(location, line, path, pathsBySlug)
    output.push(converted)
  }
  if (fence !== undefined) throw new Error(`${file} has an unclosed code fence.`)
  if (callout !== undefined) throw new Error(`${file} has an unclosed Callout.`)
  while (lines.at(-1)?.trim() === '') lines.pop()
  return lines.join('\n')
}

// Converts the text outside inline code spans and leaves the spans unchanged.
function convertLine(location: string, line: string, path: string, pathsBySlug: Map<string, string>): string {
  const parts: string[] = []
  let position = 0
  let openingIndex = 0
  let delimiter: string | undefined
  for (const run of line.matchAll(/`+/g)) {
    if (delimiter === undefined) {
      const text = line.slice(position, run.index)
      parts.push(convertText(location, text, path, pathsBySlug))
      delimiter = run[0]
      openingIndex = run.index
      continue
    }
    if (run[0] !== delimiter) continue
    position = run.index + run[0].length
    parts.push(line.slice(openingIndex, position))
    delimiter = undefined
  }
  if (delimiter !== undefined) throw new Error(`${location}: unmatched backtick: ${line}`)
  const text = line.slice(position)
  parts.push(convertText(location, text, path, pathsBySlug))
  return parts.join('')
}

function convertText(location: string, text: string, path: string, pathsBySlug: Map<string, string>): string {
  // Anchors and spans with an id keep old fragment links working on the site. Markdown keeps only their text and link.
  const markdown = text
    .replace(anchorPattern, (_, href: string, label: string) => `[${label}](${href})`)
    .replace(spanPattern, (_, label: string) => label)
  if (/[<{}]/.test(markdown)) throw new Error(`${location}: unsupported MDX syntax: ${text}`)
  return markdown.replace(linkPattern, (_, destination: string) => {
    const resolved = resolveLink(location, destination, path, pathsBySlug)
    return `](${resolved})`
  })
}

function resolveLink(location: string, destination: string, path: string, pathsBySlug: Map<string, string>): string {
  if (destination === '' || /\s/.test(destination)) throw new Error(`${location}: unsupported link destination "${destination}".`)
  if (destination.startsWith('#') || /^[a-z][a-z\d+.-]*:/i.test(destination)) return destination
  if (destination === '/docs' || destination.startsWith('/docs/') || destination.startsWith('/docs#')) {
    const hash = destination.indexOf('#')
    const pathname = hash === -1 ? destination : destination.slice(0, hash)
    const fragment = hash === -1 ? '' : destination.slice(hash)
    const slug = pathname.slice('/docs/'.length)
    const target = pathsBySlug.get(slug)
    if (target === undefined) throw new Error(`${location}: ${destination} does not match a docs page.`)
    const relativePath = posix.relative(posix.dirname(path), target)
    return `${relativePath}${fragment}`
  }
  if (destination.startsWith('/') && destination.startsWith('//') === false) return `${siteUrl}${destination}`
  throw new Error(`${location}: unsupported relative link "${destination}". Use a /docs path or an absolute URL.`)
}

function parse<Schema extends z.ZodType>(schema: Schema, value: unknown, file: string): z.output<Schema> {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  throw new Error(`${file}: ${z.prettifyError(result.error)}`)
}

function parentOf(path: string): string {
  const parent = posix.dirname(path)
  return parent === '.' ? '' : parent
}

function childPath(folder: string, name: string): string {
  return folder === '' ? name : `${folder}/${name}`
}

function compare(left: string, right: string): number {
  return left.localeCompare(right)
}
