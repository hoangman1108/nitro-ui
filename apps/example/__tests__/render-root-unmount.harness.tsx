import { useEffect } from 'react'
import { describe, expect, it, waitFor } from 'nitro-ui-harness'
import { renderRoot, View, ViewController } from 'nitro-ui-renderer'

// A runtime can outlive its window, as when an iOS scene disconnects. The window's closed listener then calls the
// function renderRoot returned, so the app's effects stop instead of leaking.

describe('renderRoot', () => {
  it('unmounts its element when the returned function is called', async () => {
    const events: string[] = []
    function Probe() {
      useEffect(() => {
        events.push('mounted')
        return () => {
          events.push('unmounted')
        }
      }, [])
      return <View />
    }
    const controller = new ViewController()
    const unmount = renderRoot(<Probe />, controller)
    await waitFor(() => expect(events).toEqual(['mounted']))
    unmount()
    await waitFor(() => expect(events).toEqual(['mounted', 'unmounted']))
  })
})
