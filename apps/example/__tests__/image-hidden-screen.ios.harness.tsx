// A screen that is covered or on another tab leaves the window and can return in the next frame.
// An image view used to drop its bitmap there and ask its loader again on return, so it drew empty
// until the image had loaded a second time. See margelo/nitro-ui#1390.
import { useLayoutEffect, useState } from 'react'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { Image, View } from 'nitro-ui-renderer'
import { ImageFactory, ImageLoader } from 'nitro-ui-renderer/hybrids'
import { NavigationContainer, createBottomTabNavigator, useNavigation, type TabNavigationProp } from 'nitro-ui-navigation'

type Routes = { Photo: undefined; Other: undefined }
const Tab = createBottomTabNavigator<Routes>()

// Long enough for a tab switch to finish and for a dropped image to be requested again.
const transitionTime = 1000

function wait(milliseconds: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds)
  })
}

/** A loader that does not cache, so every request from a view reaches `load` and is counted. */
function createCountingLoader() {
  const size = 8
  const image = ImageFactory.loadFromRawPixelData({
    buffer: new Uint8Array(size * size * 4).fill(255).buffer,
    width: size,
    height: size,
    pixelFormat: 'BGRA',
  })
  const counter = { requests: 0 }
  const loader = new ImageLoader(async () => {
    counter.requests++
    return image
  }, { allowCaching: false })
  return { counter: counter, loader: loader, image: image }
}

function createScreens() {
  const photo = createCountingLoader()
  // The other screen's image is requested once that screen is in the window.
  const other = createCountingLoader()
  function Photo() {
    return (
      <View layout={{ flex: 1 }}>
        <Image image={photo.loader} layout={{ width: 64, height: 64 }} />
      </View>
    )
  }
  function Other() {
    return (
      <View layout={{ flex: 1 }}>
        <Image image={other.loader} layout={{ width: 64, height: 64 }} />
      </View>
    )
  }
  return { photo: photo.counter, other: other.counter, Photo: Photo, Other: Other }
}

async function expectShown(counter: { requests: number }) {
  await waitFor(() => expect(counter.requests).toBe(1), { timeout: 3000 })
}

describe('Image on a screen that is hidden and shown again', () => {
  it('keeps its image across a tab switch', async () => {
    const screens = createScreens()
    let navigation: TabNavigationProp<Routes> | undefined
    function Navigation() {
      const current = useNavigation<TabNavigationProp<Routes>>()
      useLayoutEffect(() => {
        navigation = current
      }, [current])
      return <screens.Photo />
    }
    await render(
      <NavigationContainer>
        <Tab.Navigator>
          <Tab.Screen name="Photo" component={Navigation} />
          <Tab.Screen name="Other" component={screens.Other} />
        </Tab.Navigator>
      </NavigationContainer>,
    )
    await expectShown(screens.photo)

    navigation?.jumpTo('Other')
    await expectShown(screens.other)
    await wait(transitionTime)
    navigation?.jumpTo('Photo')
    await wait(transitionTime)

    expect(screens.photo.requests).toBe(1)
  }, 10000)

  it('asks a loader it was given while hidden', async () => {
    const photo = createCountingLoader()
    const other = createCountingLoader()
    let navigation: TabNavigationProp<Routes> | undefined
    let showLoader: (() => void) | undefined
    function Photo() {
      const current = useNavigation<TabNavigationProp<Routes>>()
      const [usesLoader, setUsesLoader] = useState(false)
      useLayoutEffect(() => {
        navigation = current
        showLoader = () => setUsesLoader(true)
      }, [current])
      return (
        <View layout={{ flex: 1 }}>
          <Image image={usesLoader ? photo.loader : photo.image} layout={{ width: 64, height: 64 }} />
        </View>
      )
    }
    function Other() {
      return (
        <View layout={{ flex: 1 }}>
          <Image image={other.loader} layout={{ width: 64, height: 64 }} />
        </View>
      )
    }
    await render(
      <NavigationContainer>
        <Tab.Navigator>
          <Tab.Screen name="Photo" component={Photo} />
          <Tab.Screen name="Other" component={Other} />
        </Tab.Navigator>
      </NavigationContainer>,
    )

    navigation?.jumpTo('Other')
    await expectShown(other.counter)
    await wait(transitionTime)
    showLoader?.()
    await wait(transitionTime)
    // A hidden view does not load.
    expect(photo.counter.requests).toBe(0)
    navigation?.jumpTo('Photo')

    await expectShown(photo.counter)
  }, 10000)
})
