/** @jsxImportSource nitro-ui-swiftui */
import { expect, test } from 'bun:test'
import { flattenTree, HStack, Image, Spacer, Text, VStack, type JSXElement } from 'nitro-ui-swiftui'

/** The tree's nodes in native order, with stacks as their axis and child indices. */
function outline(element: JSXElement) {
  const { nodes, root } = flattenTree(element)
  const summary = nodes.map((node) => {
    if ('axis' in node) return `${node.axis}(${node.children.join(',')})`
    if ('text' in node) return node.text
    if ('systemName' in node) return node.systemName
    if ('date' in node) return node.dateStyle
    return 'spacer'
  })
  return { nodes: summary, root: root }
}

// HybridSwiftUITree rejects a stack that refers to a node after it.
test('children come before their stack and keep their order', () => {
  expect(outline(
    <VStack>
      <HStack>
        <Image systemName="calendar" />
        <Text>Standup</Text>
      </HStack>
      <Spacer />
      <Text date={new Date(0)} dateStyle="relative" />
    </VStack>,
  )).toEqual({ nodes: ['calendar', 'Standup', 'horizontal(0,1)', 'spacer', 'relative', 'vertical(2,3,4)'], root: 5 })
})

test('empty children render nothing, and arrays and fragments add no view', () => {
  const titles = ['A', 'B']
  const hidden: boolean = false
  expect(outline(
    <VStack>
      {null}
      {undefined}
      {hidden && <Text>Hidden</Text>}
      {titles.map((title) => <Text key={title}>{title}</Text>)}
      <>
        <Text>C</Text>
        <Text>D</Text>
      </>
    </VStack>,
  )).toEqual({ nodes: ['A', 'B', 'C', 'D', 'vertical(0,1,2,3)'], root: 4 })
})

test('a fragment at the root becomes a vertical stack', () => {
  expect(outline(<><Text>A</Text><Text>B</Text></>)).toEqual({ nodes: ['A', 'B', 'vertical(0,1)'], root: 2 })
})

test('text joins strings and numbers', () => {
  const count = 3
  expect(outline(<Text>{count} events{null}</Text>)).toEqual({ nodes: ['3 events'], root: 0 })
})
