import { count, greet, increment, lazy, tick, ticks } from 'nitro-ui-core/fixture'

export function read() {
  return { lazy: lazy, count: count, ticks: ticks, greeting: greet('app') }
}

export { increment, tick }
