import { useMemo, useState } from 'react'
import { TapGestureRecognizer, View, useSafeAreaInsets, useViewSize } from 'nitro-ui-renderer'
import { Text } from './Text'

const values = [32, 54, 46, 60, 82, 72, 94]

function BarChart() {
  const { ref, size } = useViewSize()
  return (
    <View ref={ref} layout={{ flex: 1 }}>
      {size !== undefined && values.map((value, index) => {
        const step = size.width / values.length
        const width = step * 0.7
        const left = step * index + (step - width) / 2
        const height = size.height * value / 100
        return (
          <View key={index} layout={{ position: 'absolute', bottom: 0, left: left, width: width, height: height }}
            style={{ background: '#6756d8', cornerRadius: 4 }} />
        )
      })}
    </View>
  )
}

export function ViewSizeScreen() {
  const insets = useSafeAreaInsets()
  const [compact, setCompact] = useState(false)
  const gestures = useMemo(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => setCompact(current => !current)
    return [tap]
  }, [])
  return (
    <View layout={{ flex: 1, paddingTop: insets.top + 20, paddingHorizontal: 20, gap: 16 }}>
      <Text>Tap the chart to resize its container.</Text>
      <View gestureRecognizers={gestures} style={{ background: '#eeebff', cornerRadius: 12 }}
        layout={{ width: compact ? '60%' : '100%', height: compact ? 120 : 200, padding: 12 }}>
        <BarChart />
      </View>
    </View>
  )
}
