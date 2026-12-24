/** @jsxImportSource nitro-ui-widgets */
import { expect, mock, spyOn, test } from 'bun:test'
import { Column, DateText, defineWidget, Text, type Timeline, type WidgetContext } from 'nitro-ui-widgets'
import { savedEntries, saveTimeline } from '../src/savedTimeline'
import { Widgets } from '../src/specs/WidgetProvider.nitro'

mock.module('nitro-ui-core', () => ({ Platform: { OS: 'ios' } }))

const context: WidgetContext = { family: 'small', size: { width: 158, height: 158 }, isPreview: false }
const date = new Date(1_800_000_000_000)

function widget(kind: string, timeline: () => Timeline<string> | Promise<Timeline<string>>) {
  return defineWidget<string>({
    kind: kind,
    displayName: 'Name',
    description: 'Text',
    families: ['small'],
    placeholder: 'Placeholder',
    timeline: timeline,
    render: (title) => (
      <Column fillWidth fillHeight>
        <Text maxLines={1}>{title}</Text>
        <DateText date={date} format="relative" />
      </Column>
    ),
  })
}

function withURL(url: string | undefined) {
  return widget('link', () => ({ entries: [{ date: date, data: 'Event', url: url }], refresh: 'never' })).timeline(context)
}

test('each entry is rendered with its date and URL', async () => {
  const later = new Date(date.getTime() + 60_000)
  const { entries } = await widget('entries', async () => ({
    entries: [{ date: date, data: 'First', url: 'myapp://events/1' }, { date: later, data: 'Second' }],
    refresh: 'atEnd',
  })).timeline(context)
  expect(entries.map((entry) => ({ date: entry.date, url: entry.url, first: entry.view.nodes[0] }))).toEqual([
    { date: date.getTime(), url: 'myapp://events/1', first: expect.objectContaining({ text: 'First' }) },
    { date: later.getTime(), url: undefined, first: expect.objectContaining({ text: 'Second' }) },
  ])
})

test('refresh becomes the reload policy', async () => {
  const entries = [{ date: date, data: 'Event' }]
  expect(await widget('policy', () => ({ entries: entries, refresh: 'never' })).timeline(context)).toMatchObject({ reloadPolicy: 'never' })
  expect(await widget('policy', () => ({ entries: entries, refresh: date })).timeline(context)).toMatchObject({ reloadPolicy: 'after', reloadDate: date.getTime() })
})

test.each(['myapp://events/42', 'https://example.com/a?b=c', 'my-app+dev:path'])('%s is accepted as an entry URL', async (url) => {
  const { entries } = await withURL(url)
  expect(entries[0]?.url).toBe(url)
})

test.each(['/events/42', 'events/42', '', '//example.com', '1app://events'])('"%s" is rejected as an entry URL, naming the widget', async (url) => {
  await expect(withURL(url)).rejects.toThrow(`The link timeline has the entry URL "${url}", which has no scheme.`)
})

test('a saved timeline comes back unchanged, including views that fill the space', async () => {
  const timeline = await widget('saved', () => ({ entries: [{ date: date, data: 'Infinity', url: 'myapp://events/1' }, { date: date, data: 'No URL' }], refresh: 'never' })).timeline(context)
  expect(timeline.entries[0]?.view.nodes.at(-1)).toMatchObject({ modifiers: { frame: { maxWidth: Infinity, maxHeight: Infinity } } })
  saveTimeline('saved', context, timeline)
  expect(savedEntries('saved', context)).toEqual(timeline.entries)
})

test('timelines are saved for each kind and family, and never from the gallery', async () => {
  const timeline = await widget('kept', () => ({ entries: [{ date: date, data: 'Good' }], refresh: 'never' })).timeline(context)
  const empty = { ...timeline, entries: [] }
  saveTimeline('kept', { ...context, isPreview: true }, timeline)
  expect(savedEntries('kept', context)).toEqual([])
  saveTimeline('kept', context, timeline)
  saveTimeline('kept', context, empty)
  expect(savedEntries('kept', context)).toHaveLength(1)
  expect(savedEntries('kept', { ...context, family: 'large' })).toEqual([])
  expect(savedEntries('other', context)).toEqual([])
})

test('a timeline that cannot be saved still reaches the widget', async () => {
  const timeline = await widget('full', () => ({ entries: [{ date: date, data: 'Good' }], refresh: 'never' })).timeline(context)
  const save = spyOn(Widgets, 'saveTimeline').mockImplementation(() => {
    throw new Error('The disk is full')
  })
  const log = spyOn(console, 'error').mockImplementation(() => {})
  try {
    expect(() => saveTimeline('full', context, timeline)).not.toThrow()
    expect(log).toHaveBeenCalledTimes(1)
  } finally {
    save.mockRestore()
    log.mockRestore()
  }
})

test('a saved timeline with another format is rejected', () => {
  Widgets.saveTimeline('old', 'small', '[{"date":1,"nodes":"none","root":0}]')
  expect(() => savedEntries('old', context)).toThrow('The saved old timeline is not valid.')
})
