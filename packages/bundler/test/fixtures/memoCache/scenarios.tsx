import { startTransition, use, useEffect, useState } from 'react'
import { createTextRoot, settle } from './textRenderer'

/** What a scenario observed after each of its steps. */
export interface Step {
  name: string
  /** The computations a compiled component ran during the step. */
  computed: string[]
  /** The text React had committed after the step. */
  text: string
}

let computed: string[] = []

function record(steps: Step[], name: string, text: string) {
  steps.push({ name: name, computed: computed, text: text })
  computed = []
}

function expensive(value: string) {
  computed.push(value)
  return [value]
}

interface Deferred {
  promise: Promise<string>
  resolve(value: string): void
}

function deferred(): Deferred {
  let resolve: (value: string) => void = () => {}
  const promise = new Promise<string>((done) => {
    resolve = done
  })
  return { promise: promise, resolve: resolve }
}

/** A promise React reads without suspending. */
function resolved(value: string): Promise<string> {
  return Object.assign(Promise.resolve(value), { status: 'fulfilled', value: value })
}

interface Controls {
  setInput(value: string): void
}

function Input({ controls }: { controls: Controls }) {
  'use no memo'
  const [input, setInput] = useState('')
  useEffect(() => {
    controls.setInput = setInput
  }, [controls])
  return input
}

function Join({ parts, tail }: { parts: string[]; tail: string }) {
  'use no memo'
  return `${parts.join('')}${tail}`
}

// The React Compiler memoizes `expensive(a)` on `a`.
function Data({ chunkA, chunkB }: { chunkA: Promise<string>; chunkB: Promise<string> }) {
  const a = use(chunkA)
  const processed = expensive(a)
  const b = use(chunkB)
  return <Join parts={processed} tail={b} />
}

function Stream({ controls, chunkA, chunkB }: { controls: Controls; chunkA: Promise<string>; chunkB: Promise<string> }) {
  'use no memo'
  return (
    <>
      <Input controls={controls} />
      <Data chunkA={chunkA} chunkB={chunkB} />
    </>
  )
}

/**
 * A transition waits for data that arrives in two chunks, and an urgent update of another component interrupts it
 * in between. Follows the `enableNoCloningMemoCache` test in React's `useMemoCache-test.js`.
 */
export async function interruptedStream() {
  const steps: Step[] = []
  const root = createTextRoot()
  const controls: Controls = { setInput() {} }
  root.render(<Stream controls={controls} chunkA={resolved('A1')} chunkB={resolved('B1')} />)
  await settle()
  record(steps, 'mount', root.text())

  const chunkA = deferred()
  const chunkB = deferred()
  startTransition(() => {
    root.render(<Stream controls={controls} chunkA={chunkA.promise} chunkB={chunkB.promise} />)
  })
  await settle()
  record(steps, 'transition starts', root.text())

  chunkA.resolve('A2')
  await settle()
  record(steps, 'first chunk arrives', root.text())

  controls.setInput('hi ')
  await settle()
  record(steps, 'urgent update of another component', root.text())

  chunkB.resolve('B2')
  await settle()
  record(steps, 'second chunk arrives', root.text())
  return steps
}

interface TickControls {
  setTick(value: number): void
}

// The React Compiler memoizes `expensive(value)` on `value`.
function Label({ value, tick }: { value: string; tick: number }) {
  const label = expensive(value)
  return <Join parts={label} tail={`#${tick} `} />
}

function Gate({ gate }: { gate: Promise<string> }) {
  'use no memo'
  return use(gate)
}

function Screen({ controls, value, gate }: { controls: TickControls; value: string; gate: Promise<string> }) {
  'use no memo'
  const [tick, setTick] = useState(0)
  useEffect(() => {
    controls.setTick = setTick
  }, [controls])
  return (
    <>
      <Label value={value} tick={tick} />
      <Gate gate={gate} />
    </>
  )
}

/**
 * A transition renders a component with new props and then waits for data. An urgent update renders the same
 * component with the props it had before, so it finds the transition's values in a shared cache.
 */
export async function interruptedByOwnUpdate() {
  const steps: Step[] = []
  const root = createTextRoot()
  const controls: TickControls = { setTick() {} }
  root.render(<Screen controls={controls} value="one" gate={resolved('open')} />)
  await settle()
  record(steps, 'mount', root.text())

  const gate = deferred()
  startTransition(() => {
    root.render(<Screen controls={controls} value="two" gate={gate.promise} />)
  })
  await settle()
  record(steps, 'transition starts', root.text())

  controls.setTick(1)
  await settle()
  record(steps, 'urgent update of the same component', root.text())

  gate.resolve('open')
  await settle()
  record(steps, 'data arrives', root.text())
  return steps
}
