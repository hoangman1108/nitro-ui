import { createRef, startTransition, use, useEffect, useState, type RefObject } from 'react'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { Text, View, type ViewDefinitionMap } from 'nitro-ui-renderer'

// NitroUI builds make React keep one React Compiler memo cache per component instead of copying it before every
// render (the bundler's shareMemoCache plugin, React's `enableNoCloningMemoCache`). A render React discards then
// leaves the values it memoized in the cache of the mounted component. This checks on native views that a later
// render with the mounted props still shows the mounted values.

type TextRef = ViewDefinitionMap['Text']['view']

interface Controls {
  showValue(value: string): void
  setTick(tick: number): void
}

const computed: string[] = []

function describeValue(value: string) {
  computed.push(value)
  return { title: `Value ${value}` }
}

// The React Compiler memoizes `describeValue(value)` on `value`.
function Label({ value, tick, label }: { value: string; tick: number; label: RefObject<TextRef | null> }) {
  const description = describeValue(value)
  return <Title description={description} tick={tick} label={label} />
}

function Title({ description, tick, label }: { description: { title: string }; tick: number; label: RefObject<TextRef | null> }) {
  return <Text ref={label} numberOfLines={1} iosRenderer="core-text">{`${description.title} #${tick}`}</Text>
}

function Gate({ gate }: { gate: Promise<void> | undefined }) {
  if (gate !== undefined) use(gate)
  return null
}

function Screen({ controls, gate, label }: { controls: Controls; gate: Promise<void>; label: RefObject<TextRef | null> }) {
  const [value, setValue] = useState('one')
  const [tick, setTick] = useState(0)
  useEffect(() => {
    controls.showValue = setValue
    controls.setTick = setTick
  }, [controls])
  return (
    <View>
      <Label value={value} tick={tick} label={label} />
      {/* Only the new value waits for data, so the transition suspends after `Label` rendered with it. */}
      <Gate gate={value === 'one' ? undefined : gate} />
    </View>
  )
}

describe('React Compiler memo cache', () => {
  it('shows the mounted values after a transition that suspended wrote to the cache', async () => {
    const label = createRef<TextRef>()
    const controls: Controls = { showValue() {}, setTick() {} }
    let open = () => {}
    const gate = new Promise<void>((resolve) => {
      open = resolve
    })
    computed.length = 0
    await render(<Screen controls={controls} gate={gate} label={label} />)
    await waitFor(() => expect(label.current?.text).toBe('Value one #0'))
    expect(computed).toEqual(['one'])

    startTransition(() => {
      controls.showValue('two')
    })
    // The transition rendered `Label` with the new value and is now waiting for the gate.
    await waitFor(() => expect(computed).toEqual(['one', 'two']))
    expect(label.current?.text).toBe('Value one #0')

    // An urgent update renders `Label` with the mounted value while the cache holds the transition's.
    controls.setTick(1)
    await waitFor(() => expect(label.current?.text).toBe('Value one #1'))
    // It computed "one" again, which a copied cache would still hold. React then started the transition over.
    await waitFor(() => expect(computed).toEqual(['one', 'two', 'one', 'two']))
    expect(label.current?.text).toBe('Value one #1')

    open()
    await waitFor(() => expect(label.current?.text).toBe('Value two #1'))
    // The finished transition reused what its last attempt memoized.
    expect(computed).toEqual(['one', 'two', 'one', 'two'])
  })
})
