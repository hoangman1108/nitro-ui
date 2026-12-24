import { Application as CoreApplication, type ApplicationState } from 'nitro-ui-core'
import { Application as NativeApplication } from './specs/Application.nitro'

/** The renderer and core share one application lifecycle, even before a window is created. */
export class Application extends NativeApplication {
  static get state(): ApplicationState {
    return CoreApplication.state
  }

  static readonly addOnStateChangedListener = CoreApplication.addOnStateChangedListener
}
