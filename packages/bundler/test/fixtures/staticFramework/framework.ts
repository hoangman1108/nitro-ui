import { base } from './frameworkBase'

/** Gets its value when the module is first initialized. */
export const lazy = { value: base + 1 }

/** Reassigned by an assignment, which the bundler repeats on `exports`. */
export let count = 0

export function increment() {
  count += 1
}

/** Reassigned by an update, which the bundler doesn't repeat. The export stays a getter. */
export let ticks = 0

export function tick() {
  ticks++
}

export function greet(name: string) {
  return `Hello ${name}`
}
