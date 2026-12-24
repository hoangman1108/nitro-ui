# NitroUI Navigation spike

Uses React Navigation Core and Routers with native stacks backed by UIKit's
`UINavigationController` and AndroidX Fragments.

- `NavigationContainer` is the core's `BaseNavigationContainer`.
- `createStackNavigator` supports the dynamic `Navigator` / `Screen` API and titles.
- JS push/back actions update the native stack. Completed native back actions pop
  the router; cancelled gestures leave its state unchanged.
- Stack and screen host components stay in the normal React tree. The native stack
  presents its ordered screen children through the platform's navigation APIs.
- UIKit positions screen roots during transitions. Their layout nodes fill the stack
  and lay out the screen contents. Each screen provides its controller's safe area.

The native implementations, Nitro specs, generated bindings, and Swift package
belong to this package. The renderer exposes generic host registration and
controller construction; it has no navigation dependency.

## Shared elements

Wrap the source and destination views in `<SharedElement id={imageId}>` and set
the detail screen's `sharedElementId` option to the same ID. Each marker takes
one native child. Use a stable ID unique to each image within its screen so the
back transition can find the corresponding thumbnail.

In the example app, open **Images** and tap a bundled image. The detail route
passes the selected image's ID to the screen options and uses that ID around
the larger image. Both views receive the same loaded image so the pixels stay
available while the native transition runs.

iOS 18+ uses UIKit's interactive zoom transition. Android uses Fragment
shared element transitions for the image bounds and transform.

## Tabs

`createBottomTabNavigator` emits `tabPress` when the user selects a tab in the native bar, including the tab that is already selected. It fires after the native bar has switched, so it cannot be prevented. Switching tabs from code, such as with `navigation.jumpTo()`, doesn't emit it.

## Android system Back

A stack screen can set `onAndroidBackPress` to handle system Back while it is focused, including at the root of a stack. The keyboard and native dialogs receive Back first. Clearing the option restores the normal stack action. In the example app, edit the multiline message on **Text Input**, dismiss the keyboard, then press Back to discard the edit. The next Back returns to the previous screen.

## Split view

`createSplitNavigator` shows its first route as a sidebar and the routes opened from it beside it when the window is wide enough, such as an iPad, an open iPhone Duo or an unfolded Android foldable. On a narrow window every route is on one stack. The router is a stack with one extra action: `navigation.showDetail` closes the screens above the sidebar and pushes one, or keeps the one already open for the same id. Folding or resizing rearranges the same routes, so screens keep their state.

A screen can also have an inspector, a panel about it that it sets with the `inspector` option and shows with `useSplitView().showInspector()`. The inspector takes a column at the trailing edge when there is room, and opens as a sheet when there is not.

On iOS a `UISplitViewController` holds one navigation controller per column, and one it shows when the columns don't fit. The host moves the screens between them as UIKit collapses and expands. The inspector is UIKit's inspector column on iOS 26 and later, and a sheet before that.

On Android the host is a row of three of the stack navigator's own hosts: one for the sidebar, one for the screens opened from it, and one for the inspector. They are side by side from 600 dp of width, in a window at least 480 dp tall. Narrower than that, the host shows the second stack while it has screens and the sidebar's otherwise, so a screen never changes stack when the device folds. Only the inspector does: it is in the third stack as a column, and a sheet of the sidebar's stack where no column fits. The host changes its stacks once per React commit, so replacing a screen is one transition.

In the example app, open the **Split** tab on an iPad, an iPhone Duo simulator or a foldable Android emulator, select a note, then fold or resize the window.
