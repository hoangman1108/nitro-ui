import { Platform } from 'nitro-ui-core'
import type { SymbolSource } from 'nitro-ui-renderer/symbols'
import { Column, DateText, defineWidget, Icon, Link, Row, Spacer, Text, Widgets, type WidgetFamily } from 'nitro-ui-widgets'

interface Event {
  title: string
  start: Date
  icon: SymbolSource
}

interface Agenda {
  /** The focus the app stored with `Widgets.setData`. */
  focus: string | null
  next: Event | null
  later: Event[]
}

// The app stores `{ focus }` in the App Group. Check its shape, since any app version may have written it.
function storedFocus(): string | null {
  const data = Widgets.getData('agenda')
  if (typeof data === 'object' && data !== null && 'focus' in data && typeof data.focus === 'string') return data.focus
  return null
}

function minutesFromNow(minutes: number): Date {
  return new Date(Date.now() + minutes * 60_000)
}

// The example has no shared storage yet, so the timeline invents a day.
function upcomingEvents(): Event[] {
  return [
    { title: 'Standup', start: minutesFromNow(12), icon: Platform.select({ ios: { sfSymbol: 'person.3.fill' }, android: { materialSymbol: 'groups' } }) },
    { title: 'Design review', start: minutesFromNow(55), icon: Platform.select({ ios: { sfSymbol: 'paintpalette.fill' }, android: { materialSymbol: 'palette' } }) },
    { title: 'Lunch walk', start: minutesFromNow(120), icon: Platform.select({ ios: { sfSymbol: 'figure.walk' }, android: { materialSymbol: 'directions_walk' } }) },
    { title: 'Ship widgets', start: minutesFromNow(200), icon: Platform.select({ ios: { sfSymbol: 'shippingbox.fill' }, android: { materialSymbol: 'package_2' } }) },
  ]
}

function laterLimit(family: WidgetFamily, focus: string | null): number {
  if (family === 'small') return 1
  // The focus takes the space of one event.
  return focus === null ? 3 : 2
}

function EventRow(props: { event: Event }) {
  return (
    <Link url={`/events/${encodeURIComponent(props.event.title)}`}>
      <Row spacing={6}>
        <Icon image={props.event.icon} size={12} color="secondary" width={16} />
        <Text variant="caption" maxLines={1}>
          {props.event.title}
        </Text>
        <Spacer />
        <DateText date={props.event.start} format="time" monospaced size={11} color="secondary" />
      </Row>
    </Link>
  )
}

export default defineWidget<Agenda>({
  kind: 'agenda',
  displayName: 'Agenda',
  description: 'Your next events, rendered by NitroUI.',
  families: ['small', 'medium'],
  placeholder: {
    next: { title: 'Next event', start: minutesFromNow(15), icon: Platform.select({ ios: { sfSymbol: 'calendar' }, android: { materialSymbol: 'calendar_today' } }) },
    focus: null,
    later: [],
  },
  timeline() {
    const events = upcomingEvents()
    const focus = storedFocus()
    // One entry per event start, so the widget advances without waking the app.
    const entries = [new Date(), ...events.map((event) => event.start)].map((date) => {
      const remaining = events.filter((event) => event.start > date)
      const next = remaining[0] ?? null
      // Tapping the widget opens the next event. With `scheme` in app.json, a path is enough.
      let url: string | undefined
      if (next !== null) {
        url = `/events/${encodeURIComponent(next.title)}`
      }
      return { date: date, data: { focus: focus, next: next, later: remaining.slice(1) }, url: url }
    })
    return { entries: entries, refresh: 'atEnd' }
  },
  render(agenda, context) {
    if (agenda.next === null) {
      return (
        <Column spacing={4}>
          <Icon image={Platform.select({ ios: { sfSymbol: 'checkmark.circle.fill' }, android: { materialSymbol: 'check_circle' } })} size={28} color="green" />
          <Text variant="headline">All done</Text>
        </Column>
      )
    }
    return (
      <Column alignment="start" justify="top" spacing={6} fillWidth fillHeight>
        <Row spacing={4}>
          <Icon image={agenda.next.icon} size={12} color="accent" />
          <Text variant="caption" weight="semibold" color="accent">
            NEXT
          </Text>
        </Row>
        <Text variant="headline" maxLines={2}>
          {agenda.next.title}
        </Text>
        {agenda.focus !== null && (
          <Text variant="caption" color="secondary" maxLines={1}>
            Focus: {agenda.focus}
          </Text>
        )}
        <DateText date={agenda.next.start} format="relative" variant="subheadline" color="secondary" />
        <Spacer />
        {agenda.later.slice(0, laterLimit(context.family, agenda.focus)).map((event) => (
          <EventRow event={event} />
        ))}
      </Column>
    )
  },
})
