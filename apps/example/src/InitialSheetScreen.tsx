import { MMKV } from 'nitro-mmkv'
import { View } from 'nitro-ui-renderer'
import { Text } from './Text'

const storage = new MMKV({ id: 'initial-sheet-example' })
const key = 'restore-on-next-launch'

export function restoreSheetOnNextLaunch() {
  storage.set(key, true)
}

export function consumeInitialSheet() {
  const restore = storage.getBoolean(key) ?? false
  storage.remove(key)
  return restore
}

export function InitialSheetScreen() {
  return (
    <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 16 }}>
      <Text fontSize={24}>Restored sheet visible</Text>
      <Text>This sheet was already in the first navigation state.</Text>
      <Text>Swipe down to dismiss it.</Text>
    </View>
  )
}
