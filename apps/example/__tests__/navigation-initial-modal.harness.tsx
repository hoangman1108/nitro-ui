// A stack whose first state already contains a modal route has to present the sheet. UIKit drops a
// presentation from a view that is not in a window yet. See margelo/nitro-ui#1135.
import { useLayoutEffect } from 'react'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { Text, View, useRootContext, type ViewController } from 'nitro-ui-renderer'
import { Platform } from 'nitro-ui-core'
import { NavigationContainer, createStackNavigator, useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'

type Routes = { Home: undefined; Sheet: undefined }
const Stack = createStackNavigator<Routes>()

function Home() {
  return <View layout={{ flex: 1 }}><Text>Home</Text></View>
}

async function expectSheetPresented(initialState: Parameters<typeof NavigationContainer>[0]['initialState']) {
  const controllers: ViewController[] = []
  let close: (() => void) | undefined
  function Sheet() {
    const controller = useRootContext()
    const navigation = useNavigation<StackNavigationProp<Routes>>()
    useLayoutEffect(() => {
      controllers.push(controller)
      close = () => navigation.goBack()
    }, [controller, navigation])
    return <View layout={{ flex: 1 }}><Text>Sheet</Text></View>
  }
  await render(
    <NavigationContainer initialState={initialState}>
      <Stack.Navigator>
        <Stack.Screen name="Home" component={Home} />
        <Stack.Screen name="Sheet" component={Sheet} options={{ presentation: 'modal' }} />
      </Stack.Navigator>
    </NavigationContainer>,
  )
  try {
    // A presented sheet sits below the top of its window. A sheet that was dropped is not in a window,
    // so its frame stays relative to its own ancestor and starts at y = 0.
    await waitFor(() => {
      const frame = controllers.at(-1)?.view.getFrameInWindow()
      expect(frame !== undefined && frame.height > 0 && frame.y > 0).toBe(true)
    }, { timeout: 3000 })
  } finally {
    // Unmounting a stack leaves its open sheet on screen, which would block the next test's sheet.
    const sheet = controllers.at(-1)
    close?.()
    await waitFor(() => expect(sheet?.view.getFrameInWindow().y ?? 0).toBe(0), { timeout: 3000 })
  }
}

// UIKit drops the presentation, so this checks iOS only.
const describeIOS = Platform.select({ ios: describe, android: describe.skip })

describeIOS('initial modal route', () => {
  it('presents the sheet for a deep-linked initial state', async () => {
    await expectSheetPresented({
      index: 1,
      routes: [{ name: 'Home' }, { name: 'Sheet' }],
    })
  })

  it('presents the sheet for a restored state', async () => {
    await expectSheetPresented({
      type: 'stack',
      index: 1,
      routeNames: ['Home', 'Sheet'],
      routes: [
        { name: 'Home', params: undefined },
        { name: 'Sheet', params: undefined },
      ],
    })
  })
})
