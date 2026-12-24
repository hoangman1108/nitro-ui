import type { ListenerSubscription } from './ListenerSubscription'
import { ApplicationLifecycle, type ApplicationState } from './specs/ApplicationLifecycle.nitro'

let lifecycle: ApplicationLifecycle | undefined

function getLifecycle(): ApplicationLifecycle {
  if (lifecycle === undefined) lifecycle = new ApplicationLifecycle()
  return lifecycle
}

/** The application lifecycle shared by all windows in this runtime. */
export const Application = {
  /** The state of the most active scene on iOS or the process lifecycle on Android. */
  get state(): ApplicationState {
    const current = getLifecycle()
    return current.state
  },

  /**
   * Reports changes after subscription. Returning from the background passes through
   * `inactive` before `active`. Android delays background events across Activity recreation.
   * Call the subscription's `remove()` when observation is no longer needed.
   */
  addOnStateChangedListener(listener: (state: ApplicationState) => void): ListenerSubscription {
    const current = getLifecycle()
    return current.addOnStateChangedListener(listener)
  },
}
