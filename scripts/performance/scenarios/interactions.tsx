import { createRef, useState } from 'react'
import { expect, render, waitFor } from 'nitro-ui-harness'
import { GestureRecognizerState, List, ListDataSource, PanGestureRecognizer, ScrollView, ScrollViewContent, Text, TextInput, View, type ListItem, type ListRenderers, type ScrollViewRef, type TextInputRef, type ViewDefinitionMap } from 'nitro-ui-renderer'
import type { DriveInteraction } from './interactionTypes'

function EditingScreen(props: { changed: (text: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <View layout={{ flex: 1 }}>
      <TextInput
        defaultValue=""
        onBeforeTextChange={(edit) => edit.proposedText.toUpperCase()}
        onTextChanged={(change) => {
          setValue(change.text)
          props.changed(change.text)
        }}
      />
      <Text>{value}</Text>
    </View>
  )
}

export async function prepareTextInput(drive: DriveInteraction) {
  let lastText = ''
  let edits = 0
  function changed(text: string) {
    lastText = text
    edits++
  }
  const screen = <EditingScreen changed={changed} />
  await render(screen)
  return {
    run: () => drive('text-input'),
    verify: () => {
      const expected = 'SPHINXOFBLACKQUARTZJUDGEMYVOW'
      expect(lastText).toBe(expected)
      expect(edits).toBe(expected.length)
    },
  }
}

type MessageRows = { message: { title: string } }

export async function prepareSelfSizingInput(drive: DriveInteraction) {
  const messages: ListItem<MessageRows>[] = Array.from({ length: 64 }, (_, index) => ({
    type: 'message',
    key: String(index),
    height: 48,
    data: { title: `Message ${index}` },
  }))
  const firstMessage = createRef<ViewDefinitionMap['Text']['view']>()
  const renderers: ListRenderers<MessageRows> = {
    message: ({ item, index }) => (
      <Text ref={index === 0 ? firstMessage : undefined}>{item.data.title}</Text>
    ),
  }
  const source = new ListDataSource<MessageRows>({
    isContentEqualByType: {
      message: (previous, next) => previous.data.title === next.data.title,
    },
  })
  source.replaceData(messages)
  const input = createRef<TextInputRef>()
  // No state changes on an edit, so only the input's own layout request can resize it.
  const screen = (
    <View layout={{ flex: 1 }}>
      <View layout={{ flexDirection: 'row' }}>
        <TextInput ref={input} defaultValue="" layout={{ flexShrink: 1, padding: 8 }} />
      </View>
      <List dataSource={source} renderers={renderers} layout={{ flex: 1 }} />
    </View>
  )
  await render(screen)
  const editor = await waitFor(() => {
    const row = firstMessage.current
    if (row === null || row.parent === undefined) throw new Error('Did not mount the first list row')
    const view = input.current
    if (view === null) throw new Error('Did not mount the TextInput')
    return view
  })
  const emptyWidth = editor.getFrame().width
  return {
    run: () => drive('self-sizing-input'),
    verify: () => {
      expect(editor.text).toBe('sphinxofblackquartzjudgemyvow')
      const width = editor.getFrame().width
      expect(width).toBeGreaterThan(emptyWidth)
    },
  }
}

export async function prepareScroll(drive: DriveInteraction) {
  const rows = Array.from({ length: 96 }, (_, index) => (
    <View key={index} layout={{ height: 48, flexShrink: 0 }}>
      <Text>{`Scroll row ${index}`}</Text>
    </View>
  ))
  const screen = (
    <ScrollView>
      <ScrollViewContent>{rows}</ScrollViewContent>
    </ScrollView>
  )
  await render(screen)
  return {
    run: () => drive('scroll'),
    // The native driver verifies the actual view's offset after the drag.
    verify: () => {},
  }
}

/** A sideways drag on a pan that covers the content of a vertical scroll view. The pan takes every move. */
export async function preparePanInScroll(drive: DriveInteraction) {
  const pan = new PanGestureRecognizer()
  const states: GestureRecognizerState[] = []
  let translation = 0
  pan.onPan = (recognizer, view) => {
    states.push(recognizer.state)
    translation = recognizer.translation(view).x
  }
  const rows = Array.from({ length: 96 }, (_, index) => (
    <View key={index} layout={{ height: 48, flexShrink: 0 }}>
      <Text>{`Pan row ${index}`}</Text>
    </View>
  ))
  const screen = (
    <ScrollView>
      <ScrollViewContent>
        <View gestureRecognizers={[pan]}>{rows}</View>
      </ScrollViewContent>
    </ScrollView>
  )
  await render(screen)
  return {
    run: () => drive('pan-in-scroll'),
    // The native driver checks that the scroll view kept its offset.
    verify: () => {
      expect(states[0]).toBe(GestureRecognizerState.Began)
      expect(states.at(-1)).toBe(GestureRecognizerState.Ended)
      expect(states.length).toBeGreaterThan(24)
      expect(translation).toBeLessThan(-100)
    },
  }
}

/** An upward drag on a pan that covers the content of a vertical scroll view and recognizes with scrolling. */
export async function preparePanWithScroll(drive: DriveInteraction) {
  const scrollView = createRef<ScrollViewRef>()
  const pan = new PanGestureRecognizer()
  const states: GestureRecognizerState[] = []
  let relations = 0
  let translation = 0
  pan.shouldRecognizeSimultaneouslyWith = (_, other) => {
    relations++
    return other === scrollView.current?.panGestureRecognizer
  }
  pan.onPan = (recognizer, view) => {
    states.push(recognizer.state)
    translation = recognizer.translation(view).y
  }
  const rows = Array.from({ length: 96 }, (_, index) => (
    <View key={index} layout={{ height: 48, flexShrink: 0 }}>
      <Text>{`Pan row ${index}`}</Text>
    </View>
  ))
  const screen = (
    <ScrollView ref={scrollView}>
      <ScrollViewContent>
        <View gestureRecognizers={[pan]}>{rows}</View>
      </ScrollViewContent>
    </ScrollView>
  )
  await render(screen)
  return {
    run: () => drive('pan-with-scroll'),
    // The native driver checks that the scroll view moved with the drag.
    verify: () => {
      expect(relations).toBeGreaterThan(0)
      expect(states[0]).toBe(GestureRecognizerState.Began)
      expect(states.at(-1)).toBe(GestureRecognizerState.Ended)
      expect(states.length).toBeGreaterThan(24)
      expect(translation).toBeLessThan(-100)
    },
  }
}
