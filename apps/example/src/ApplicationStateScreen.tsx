import { useLayoutEffect, useState } from 'react'
import { Application, type ApplicationState, type SceneActivationState, useWindowScene, View } from 'nitro-ui-renderer'
import { Text } from './Text'

export function ApplicationStateScreen() {
  const scene = useWindowScene()
  const [state, setState] = useState<ApplicationState>(() => Application.state)
  const [activation, setActivation] = useState<SceneActivationState>(() => scene.activationState)
  const [changes, setChanges] = useState<string[]>([])

  useLayoutEffect(() => {
    function record(change: string) {
      setChanges((previous) => {
        const recent = previous.slice(-5)
        return [...recent, change]
      })
    }

    const appSubscription = Application.addOnStateChangedListener((next) => {
      setState(next)
      record(`App: ${next}`)
    })
    const sceneSubscription = scene.addOnActivationStateChangedListener((next) => {
      setActivation(next)
      record(`Scene: ${next}`)
    })
    setState(Application.state)
    setActivation(scene.activationState)
    return () => {
      appSubscription.remove()
      sceneSubscription.remove()
    }
  }, [scene])

  return (
    <View layout={{ flex: 1, justifyContent: 'center', padding: 24 }}>
      <Text fontSize={20}>{`Application.state: '${state}'`}</Text>
      <Text fontSize={18}>{`scene.activationState: '${activation}'`}</Text>
      <Text fontSize={15} layout={{ marginTop: 12 }}>{changes.join('\n') || 'No changes yet'}</Text>
      <Text fontSize={14} color="gray" layout={{ marginTop: 12 }}>
        Open the app switcher or leave the app and come back.
      </Text>
    </View>
  )
}
