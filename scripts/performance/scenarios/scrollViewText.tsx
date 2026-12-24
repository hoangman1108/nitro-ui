import { createRef } from 'react'
import { expect, render } from 'nitro-ui-harness'
import { ScrollView, ScrollViewContent, Text, type ViewDefinitionMap } from 'nitro-ui-renderer'

type TextRef = ViewDefinitionMap['Text']['view']

const sentence = 'The quick brown fox jumps over the lazy dog. '
const wordsPerSentence = sentence.trim().split(' ').length
const sentences = 64
const paragraph = sentence.repeat(sentences)

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => { resolve() })
  })
}

/**
 * Mounts a scroll view around four paragraphs of 2,880 characters each. The scroll view gets its frame before
 * the text below it, so this covers the first layout of content that does not have its own frame yet.
 */
export async function prepareScrollViewTextMount() {
  const tree = await render(null)
  const labels = Array.from({ length: 4 }, () => createRef<TextRef>())
  const fixture = (
    <ScrollView>
      <ScrollViewContent>
        {labels.map((label, index) => (
          <Text key={index} ref={label}>{paragraph}</Text>
        ))}
      </ScrollViewContent>
    </ScrollView>
  )
  await nextFrame()

  return {
    async run() {
      await tree.rerender(fixture)
      await nextFrame()
      await nextFrame()
    },
    verify() {
      for (const ref of labels) {
        const label = ref.current
        if (label === null || label.parent === undefined) throw new Error('Did not mount a paragraph')
        expect(label.text).toBe(paragraph)
        expect(label.getFrame().width).toBeGreaterThan(0)
        // The paragraph wraps at words. A layout without a width would hold one character on each line.
        expect(label.lineCount).toBeGreaterThan(1)
        expect(label.lineCount).toBeLessThanOrEqual(sentences * wordsPerSentence)
      }
    },
  }
}
