import { useMemo, useState } from 'react'
import { GestureRecognizerState, LongPressGestureRecognizer, ScrollView, ScrollViewContent, View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { Text } from './Text'
import { isTouchInside } from './isTouchInside'

type OffsetCase = 'origin' | 'margin' | 'padding'

function CaseButton({ title, select }: { title: string; select: () => void }) {
  const press = useMemo(() => {
    const gesture = new LongPressGestureRecognizer()
    gesture.minimumPressDuration = 0
    gesture.onLongPress = (recognizer, view) => {
      if (recognizer.state !== GestureRecognizerState.Ended) return
      if (isTouchInside(recognizer, view)) select()
    }
    return gesture
  }, [select])
  return (
    <Text gestureRecognizers={[press]} layout={{ flex: 1, padding: 8 }}
      style={{ background: '#dddddd' }} fontSize={12} color="black">{title}</Text>
  )
}

/** Each case should reveal the entire final row after scrolling to the end. */
export function ScrollContentOffsetScreen() {
  const [offsetCase, setOffsetCase] = useState<OffsetCase>('origin')
  const insets = useSafeAreaInsets()
  return (
    <View layout={{ flex: 1, paddingTop: insets.top, paddingHorizontal: 16, gap: 12 }}>
      <Text fontSize={20}>Scroll content offsets</Text>
      <Text fontSize={14}>Scroll to the bottom. The entire pink END row should remain visible after release.</Text>
      <View layout={{ flexDirection: 'row', gap: 4 }}>
        <CaseButton title="No offset" select={() => setOffsetCase('origin')} />
        <CaseButton title="Content margin" select={() => setOffsetCase('margin')} />
        <CaseButton title="Scroll padding" select={() => setOffsetCase('padding')} />
      </View>
      <Text>{`Case: ${offsetCase}`}</Text>
      <ScrollView key={offsetCase} contentInsetAdjustmentBehavior="never"
        layout={{ flex: 0, flexShrink: 0, width: 280, height: 320, paddingTop: offsetCase === 'padding' ? 128 : 0 }}
        style={{ background: '#cceeff' }}>
        <ScrollViewContent layout={{ width: 280, height: 1280, flexShrink: 0, marginTop: offsetCase === 'margin' ? 128 : 0 }}>
          <View layout={{ height: 1200, flexShrink: 0 }} style={{ background: '#eeeeee' }}>
            <Text color="black">Start of content</Text>
          </View>
          <View layout={{ height: 80, flexShrink: 0, justifyContent: 'center' }} style={{ background: '#ff88bb' }}>
            <Text color="black" fontSize={24}>END OF CONTENT</Text>
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
