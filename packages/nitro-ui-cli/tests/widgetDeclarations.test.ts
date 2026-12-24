import { afterEach, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findWidgetFiles, readWidgetDeclarations, widgetsSwiftSource } from '../src/widgets'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

async function createRoot() {
  const root = await mkdtemp(join(tmpdir(), 'nitro-ui-widgets-'))
  roots.push(root)
  return root
}

async function readSources(...sources: string[]) {
  const root = await createRoot()
  const files: string[] = []
  for (const [index, source] of sources.entries()) {
    const file = join(root, `Widget${index}.widget.tsx`)
    await Bun.write(file, source)
    files.push(file)
  }
  return await readWidgetDeclarations(files)
}

function widget(kind: string) {
  return `export default defineWidget({ kind: '${kind}', displayName: 'Name', description: 'Text', families: ['small'] })`
}

test('metadata is read without running the widget', async () => {
  const declarations = await readSources(`
import { Missing } from 'not-installed'
throw new Error('must not run')
export default (defineWidget<Missing>({
  kind: 'agenda',
  'displayName': 'Agenda',
  description: 'Your day' as string,
  families: ['small', 'accessoryInline'] satisfies string[],
  background: '#FF0000',
  placeholder: { date: new Date() },
  timeline() { return load() },
  render: (data) => <Text>{data.title}</Text>,
}))
`)
  expect(declarations).toEqual([{ kind: 'agenda', displayName: 'Agenda', description: 'Your day', families: ['small', 'accessoryInline'], background: '#FF0000' }])
})

test.each([
  ['a variable', "const kind = 'a'\nexport default defineWidget({ kind: kind, displayName: 'A', description: 'A', families: ['small'] })", 'write `kind` as a literal'],
  ['a variable inside families', "export default defineWidget({ kind: 'a', displayName: 'A', description: 'A', families: [family] })", 'write `families` as a literal'],
  ['a spread', "export default defineWidget({ ...shared, kind: 'a' })", 'instead of using object spread'],
  ['a computed key', "export default defineWidget({ ['kind']: 'a' })", 'property names as static keys'],
  ['no default export', "export const widget = defineWidget({ kind: 'a' })", 'must use `export default defineWidget({ ... })`'],
  ['an unknown family', "export default defineWidget({ kind: 'a', displayName: 'A', description: 'A', families: ['huge'] })", 'families'],
  ['no families', "export default defineWidget({ kind: 'a', displayName: 'A', description: 'A', families: [] })", 'families'],
  ['a missing name', "export default defineWidget({ kind: 'a', description: 'A', families: ['small'] })", 'displayName'],
  ['a kind with spaces', widget('my widget'), 'kind'],
])('%s is rejected with the file and the reason', async (_, source, message) => {
  const error: unknown = await readSources(source).then(() => undefined, (reason: unknown) => reason)
  expect(String(error)).toContain('Widget0.widget.tsx')
  expect(String(error)).toContain(message)
})

test('two widgets need different kinds and Swift types', async () => {
  await expect(readSources(widget('agenda'), widget('agenda'))).rejects.toThrow('Two widgets use the kind "agenda"')
  await expect(readSources(widget('next-event'), widget('next_event'))).rejects.toThrow('generated Swift type "NextEventWidget"')
})

test('widget files are found in nested folders, in a stable order', async () => {
  const root = await createRoot()
  for (const path of ['b.widget.tsx', 'a/c.widget.tsx', 'helper.tsx']) await Bun.write(join(root, 'widgets', path), '')
  expect(await findWidgetFiles(root, 'widgets')).toEqual([join(root, 'widgets/a/c.widget.tsx'), join(root, 'widgets/b.widget.tsx')])
  expect(await findWidgetFiles(root, 'missing')).toEqual([])
})

test("names can't break out of the generated Swift strings", () => {
  const source = widgetsSwiftSource([{ kind: '2048', displayName: 'Say "hi" \\(name)', description: 'One\nTwo', families: ['small'] }], [])
  expect(source).toContain('public struct Widget2048: Widget {')
  expect(source).toContain(String.raw`displayName: "Say \"hi\" \\(name)"`)
  expect(source).toContain(String.raw`description: "One\nTwo"`)
})
