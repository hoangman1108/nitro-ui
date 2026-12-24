import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { Linking } from 'nitro-links'
import { TapGestureRecognizer, useWindowScene, View } from 'nitro-ui-renderer'
import { Text } from './Text'

export function LinkingScreen() {
  const scene = useWindowScene()
  const initialURLs = scene.initialURLs
  const [checks, setChecks] = useState<{ canOpenHTTPS: boolean; canOpenUnhandled: boolean }>()
  const [lastURL, setLastURL] = useState<string>()
  const [settingsError, setSettingsError] = useState<string>()
  const settings = useMemo(() => {
    const gesture = new TapGestureRecognizer()
    gesture.onTap = async () => {
      try {
        await Linking.openSettings()
        setSettingsError(undefined)
      } catch (error) {
        const message = String(error)
        setSettingsError(message)
      }
    }
    return gesture
  }, [])

  useLayoutEffect(() => {
    const subscription = scene.addOnOpenURLListener(setLastURL)
    return subscription.remove
  }, [scene])

  useEffect(() => {
    let active = true
    const https = Linking.canOpenURL('https://nitro-ui.com')
    const unhandled = Linking.canOpenURL('nitroui-example-unhandled://items/42')
    void Promise.all([https, unhandled]).then(([canOpenHTTPS, canOpenUnhandled]) => {
      if (active) setChecks({ canOpenHTTPS: canOpenHTTPS, canOpenUnhandled: canOpenUnhandled })
    })
    return () => {
      active = false
    }
  }, [])

  return (
    <View layout={{ flex: 1, justifyContent: 'center', padding: 24 }}>
      <Text fontSize={20}>{`Initial URL: ${initialURLs.length === 0 ? 'none' : initialURLs.join(', ')}`}</Text>
      <Text layout={{ marginTop: 16 }}>{`Last URL event: ${lastURL ?? 'none'}`}</Text>
      <Text layout={{ marginTop: 16 }}>{`Can open https: ${checks?.canOpenHTTPS ?? 'checking'}`}</Text>
      <Text layout={{ marginTop: 16 }}>{`Can open unhandled scheme: ${checks?.canOpenUnhandled ?? 'checking'}`}</Text>
      <Text layout={{ marginTop: 24 }} gestureRecognizers={[settings]}>Open app settings</Text>
      {settingsError === undefined ? null : <Text layout={{ marginTop: 16 }}>{settingsError}</Text>}
    </View>
  )
}
