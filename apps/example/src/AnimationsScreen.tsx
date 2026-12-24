import { useCallback, useMemo, useRef, useState } from 'react'
import {
  AnimationCurve,
  GestureRecognizerState,
  LongPressGestureRecognizer,
  PanGestureRecognizer,
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  View,
  type GestureRelation,
  type ScrollViewRef,
  type ViewRef,
} from 'nitro-ui-renderer'
import { Text } from './Text'

function waitForTap(target: TapGestureRecognizer): GestureRelation<TapGestureRecognizer> {
  return (_, other) => other === target
}

type Mode = 'timing' | 'spring'
type Property = 'opacity' | 'scale' | 'translation' | 'rotation' | 'background' | 'cornerRadius' | 'borderColor'
type Changed = Record<Property, boolean>

const orange = 0xffa500ff
const blue = 0x007affff
const properties: readonly { property: Property; label: string }[] = [
  { property: 'opacity', label: 'Opacity' },
  { property: 'scale', label: 'Scale' },
  { property: 'translation', label: 'Translate' },
  { property: 'rotation', label: 'Rotate' },
  { property: 'background', label: 'Background' },
  { property: 'cornerRadius', label: 'Corner radius' },
  { property: 'borderColor', label: 'Border color' },
]
const all = properties.map(({ property }) => property)
const unchanged: Changed = {
  opacity: false,
  scale: false,
  translation: false,
  rotation: false,
  background: false,
  cornerRadius: false,
  borderColor: false,
}

function apply(view: ViewRef, property: Property, changed: boolean) {
  switch (property) {
    case 'opacity':
      view.opacity = changed ? 0.2 : 1
      return
    case 'scale': {
      const scale = changed ? 1.4 : 1
      view.setScale(scale, scale, scale)
      return
    }
    case 'translation':
      view.setTranslation(changed ? 80 : 0, 0, 0)
      return
    case 'rotation':
      view.setRotation(changed ? 135 : 0)
      return
    case 'background':
      view.setBackgroundColor(changed ? blue : orange)
      return
    case 'cornerRadius':
      view.cornerRadius = changed ? 50 : 0
      return
    case 'borderColor':
      view.setBorderColor(changed ? 0xff3b30ff : 0xffffffff)
      return
  }
}

function Button({ label, selected = false, onTap }: { label: string; selected?: boolean; onTap: () => void }) {
  const gestures = useMemo(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = onTap
    return [tap]
  }, [onTap])
  return (
    <Text
      layout={{ paddingHorizontal: 12, paddingVertical: 8 }}
      style={{ background: selected ? 'rgba(0, 122, 255, 0.35)' : 'rgba(120, 120, 128, 0.16)', cornerRadius: 8 }}
      gestureRecognizers={gestures}
    >
      {label}
    </Text>
  )
}

/** Animates each property the native view supports, one button per property. */
export function AnimationsScreen() {
  const box = useRef<ViewRef>(null)
  const scrollView = useRef<ScrollViewRef>(null)
  const [dragged, setDragged] = useState('Drag the strip up or down. It follows the drag while the page scrolls.')
  const changed = useRef<Changed>({ ...unchanged })
  const [mode, setMode] = useState<Mode>('timing')
  const [measured, setMeasured] = useState('Tap Measure to read the box frame in the window.')

  const animate = useCallback((targets: readonly Property[], next: (property: Property) => boolean) => {
    const view = box.current
    if (view === null) return
    const changes = () => {
      for (const property of targets) {
        const value = next(property)
        changed.current[property] = value
        apply(view, property, value)
      }
    }
    const animator = mode === 'timing'
      ? view.animate(0.6, AnimationCurve.EaseInOut, changes)
      : view.animateSpring(0.8, 0.5, changes)
    animator.startAnimation()
  }, [mode])

  const boxGestures = useMemo(() => {
    const swipe = new PanGestureRecognizer()
    swipe.gestureRecognizerShouldBegin = (recognizer, view) => {
      const { x, y } = recognizer.translation(view)
      return Math.abs(x) > Math.abs(y)
    }
    swipe.onPan = (recognizer, view) => {
      if (recognizer.state !== GestureRecognizerState.Ended) return
      const { x } = recognizer.translation(view)
      animate(['translation'], () => x > 0)
    }
    const reset = new TapGestureRecognizer()
    reset.numberOfTapsRequired = 2
    reset.onTap = () => animate(all, () => false)
    // Without this, the first tap of a double tap would also scale the box.
    const scale = new TapGestureRecognizer()
    scale.shouldRequireFailureOf = waitForTap(reset)
    scale.onTap = () => animate(['scale'], (property) => !changed.current[property])
    return [swipe, scale, reset]
  }, [animate])

  const strip = useMemo(() => {
    const pan = new PanGestureRecognizer()
    // Gestures are exclusive by default, so the page would not scroll during the drag without this.
    pan.shouldRecognizeSimultaneouslyWith = (_, other) => other === scrollView.current?.panGestureRecognizer
    pan.onPan = (recognizer, view) => {
      const y = Math.round(recognizer.translation(view).y)
      setDragged(recognizer.state === GestureRecognizerState.Changed ? `Dragging ${y} pt` : `Last drag: ${y} pt`)
    }
    return [pan]
  }, [])

  const [touch, setTouch] = useState('Hold the stage, then drag to see the touch position in the stage and the box.')
  const hold = useMemo(() => {
    const press = new LongPressGestureRecognizer()
    press.onLongPress = (recognizer, view) => {
      const boxView = box.current
      if (boxView === null) return
      const stage = recognizer.location(view)
      const inBox = recognizer.location(boxView)
      const stageX = Math.round(stage.x)
      const stageY = Math.round(stage.y)
      const boxX = Math.round(inBox.x)
      const boxY = Math.round(inBox.y)
      setTouch(`Stage (${stageX}, ${stageY}) · Box (${boxX}, ${boxY})`)
    }
    return [press]
  }, [])

  const measure = useCallback(() => {
    const view = box.current
    if (view === null) return
    const frame = view.getFrameInWindow()
    const [x, y, width, height] = [frame.x, frame.y, frame.width, frame.height].map(Math.round)
    setMeasured(`In window: x ${x}, y ${y}, ${width} × ${height}`)
  }, [])

  return (
    <ScrollView ref={scrollView} layout={{ flex: 1 }}>
      <ScrollViewContent layout={{ padding: 20, gap: 16 }}>
        <View layout={{ height: 260, alignItems: 'center', justifyContent: 'center' }} gestureRecognizers={hold}>
          <View
            ref={box}
            gestureRecognizers={boxGestures}
            layout={{ width: 100, height: 100, borderWidth: 4 }}
            style={{ background: orange, borderColor: 0xffffffff }}
          />
        </View>
        <Text>Swipe the box left or right to translate it. Tap it to scale it, or double-tap it to reset it.</Text>
        <Text fontSize={13} color="gray">{touch}</Text>
        <View layout={{ flexDirection: 'row', gap: 8 }}>
          <Button label="Timing" selected={mode === 'timing'} onTap={() => setMode('timing')} />
          <Button label="Spring" selected={mode === 'spring'} onTap={() => setMode('spring')} />
        </View>
        <Text fontSize={13} color="gray">
          {mode === 'timing' ? 'animate(0.6, EaseInOut, changes)' : 'animateSpring(0.8, 0.5, changes)'}
        </Text>
        <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {properties.map(({ property, label }) => (
            <Button key={property} label={label} onTap={() => animate([property], (p) => !changed.current[p])} />
          ))}
        </View>
        <View layout={{ flexDirection: 'row', gap: 8 }}>
          <Button label="All" onTap={() => animate(all, () => true)} />
          <Button label="Reset" onTap={() => animate(all, () => false)} />
          <Button label="Measure" onTap={measure} />
        </View>
        <Text fontSize={13} color="gray">{measured}</Text>
        <View
          gestureRecognizers={strip}
          layout={{ height: 64, justifyContent: 'center', paddingHorizontal: 12 }}
          style={{ background: 'rgba(0, 122, 255, 0.16)', cornerRadius: 8 }}
        >
          <Text>{dragged}</Text>
        </View>
        <View layout={{ height: 400 }} />
      </ScrollViewContent>
    </ScrollView>
  )
}
