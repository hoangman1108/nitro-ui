import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeDocsMarkdown } from './docsMarkdown'

test('the packaged migration guide preserves its callout and copyable prompt', async () => {
  const docs = join(import.meta.dir, '../docs/content/docs')
  const prefix = join(tmpdir(), 'nitro-ui-docs-')
  const destination = await mkdtemp(prefix)
  try {
    await writeDocsMarkdown(docs, destination)
    const path = join(destination, 'migrate-from-react-native.md')
    const file = Bun.file(path)
    const markdown = await file.text()
    expect(markdown).toContain('> **Use the migration skill**\n>\n> NitroUI ships a [migration skill]')
    expect(markdown).toContain('> ```text\n> Help me migrate this React Native or Expo app to NitroUI.')
    expect(markdown).toContain('verifying it against the original app.\n> ```\n\nStart with one screen')
  } finally {
    await rm(destination, { recursive: true, force: true })
  }
})

test('unsupported callout props fail conversion with the file and line', async () => {
  const prefix = join(tmpdir(), 'nitro-ui-docs-')
  const root = await mkdtemp(prefix)
  try {
    const docs = join(root, 'docs')
    const destination = join(root, 'output')
    const meta = join(docs, 'meta.json')
    const page = join(docs, 'guide.mdx')
    await mkdir(docs)
    await writeFile(meta, '{"pages":["---Guides---","guide"]}')
    await writeFile(page, `---
title: Guide
description: Guide text
---
import { Callout } from 'fumadocs-ui/components/callout'
<Callout type="warning" title="Read this first">
Callout text.
</Callout>
`)
    const conversion = writeDocsMarkdown(docs, destination)
    await expect(conversion).rejects.toThrow('guide.mdx:6: unsupported MDX syntax: <Callout type="warning"')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
