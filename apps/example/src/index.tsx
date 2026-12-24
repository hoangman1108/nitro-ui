import {
  Application,
  renderRoot,
  ViewController,
  Window,
} from "nitro-ui-renderer";
import { App } from "./App";

Application.registerRoot((scene) => {
  const viewController = new ViewController();

  viewController.view.setBackgroundColor(0xffffffff);

  const window = new Window(scene, viewController);
  window.showSplashScreen('launch_screen');
  const onReady = () => window.hideSplashScreen();
  const app = <App onReady={onReady} />;
  const unmount = renderRoot(app, viewController, scene);
  window.addOnClosedListener(unmount);

  return window;
});
