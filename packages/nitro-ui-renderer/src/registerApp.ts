import 'nitro-ui-runtime'
import { createElement, type ComponentType } from 'react'
import { Application, ViewController, Window } from './hybrids'
import { renderRoot } from './renderRoot'

/**
 * Registers the component rendered in each application window.
 * Installs the runtime globals and owns the default native window setup.
 * @param App The application's root React component.
 * @see {@linkcode renderRoot} for applications that create their own native windows.
 * @example
 * registerApp(App)
 */
export function registerApp(App: ComponentType): void {
  Application.registerRoot((scene) => {
    const controller = new ViewController()
    controller.view.setBackgroundColor(0xffffffff)
    const element = createElement(App)
    const unmount = renderRoot(element, controller, scene)
    const window = new Window(scene, controller)
    // The runtime can outlive its window, and the next window renders the app again.
    window.addOnClosedListener(unmount)
    return window
  })
}
