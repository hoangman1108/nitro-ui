import { createNitroRenderer } from "./NitroRendererHostConfig";
import type { ViewController } from "./specs/ViewController.nitro";
import type { WindowScene } from "./specs/WindowScene.nitro";
import type { ReactRoot } from "./types/ReactRoot";
import { createElement } from "react";
import { RootProviders } from "./RootProviders";

/**
 * Renders a React element into a native view controller.
 * @param scene The scene from Application.registerRoot, available to descendants via useWindowScene.
 * @returns A function that unmounts the element. Pass it to `Window.addOnClosedListener`.
 */
export function renderRoot(
  reactElement: React.ReactElement,
  rootViewController: ViewController,
  scene?: WindowScene,
): () => void {
  const reactRootView: ReactRoot = {
    rootView: rootViewController.view,
  };
  const renderer = createNitroRenderer(reactRootView.rootView);
  const NitroUIRenderer = renderer.reconciler;
  const sizeSubscription = rootViewController.addOnSizeChangedListener(renderer.requestLayout);
  const reactContainer = NitroUIRenderer.createContainer(
    reactRootView,
    1, // tag
    null, //hydrationCallbacks
    false, //isStrictMode
    false, // concurrentUpdatesByDefaultOverride
    "surface-", // identifierPrefix,
    function onUncaughtError(error, info) {
      console.error("NitroUI Renderer Error:", error, info);
      globalThis.reportError(error);
    },
    function onCaughtError(error, info) {
      console.error("NitroUI Renderer Caught Error:", error, info);
    },
    function onRecoverableError(error, info) {
      console.error("NitroUI Renderer Recoverable Error:", error, info);
    },
    function onDefaultTransitionIndicator() {
      console.warn(
        "onDefaultTransitionIndicator() called, no idea what it does",
      );
    },
    null, // transitionCallbacks
  );

  const rootElement = createElement(RootProviders, {
    renderer: renderer,
    viewController: rootViewController,
    scene: scene,
    children: reactElement,
  });
  NitroUIRenderer.updateContainer(rootElement, reactContainer);
  return () => {
    sizeSubscription.remove();
    // The tree is gone when this returns, so a collection that follows releases its native views.
    renderer.flushSync(() => {
      NitroUIRenderer.updateContainer(null, reactContainer);
    });
  };
}
