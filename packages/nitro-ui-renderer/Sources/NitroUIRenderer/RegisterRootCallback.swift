//
//  RegisterRootCallback.swift
//  NitroUIRenderer
//
//  Created by Marc Rousavy on 18.09.26.
//

internal import NitroModules
public import UIKit

// TODO: Do we want to put this into something like AppDelegate or SceneDelegate instead? Like "ReactHost" or whatever?
public struct RegisterRootCallback {
  // TODO: This is kinda ugly because we pull in that callback later in `SceneDelegate`, statically...
  private static var onSceneCreated: (any Callback<any HybridWindowSceneSpec, any HybridWindowSpec>)? = nil

  public static var isRegistered: Bool { onSceneCreated != nil }

  public static func clear() {
    Self.onSceneCreated = nil
  }

  internal static func registerRoot(onSceneCreated: any Callback<any HybridWindowSceneSpec, any HybridWindowSpec>) throws {
    Self.onSceneCreated = onSceneCreated
  }
  
  public static func onSceneCreated(_ scene: HybridWindowScene) throws -> UIWindow {
    guard let onSceneCreated = Self.onSceneCreated else {
      throw RuntimeError("No `onSceneCreated` listener was installed - was `registerRoot(..)` called?")
    }
    let hybridWindow = try onSceneCreated.callSync(scene)
    return hybridWindow.window
  }

  /// Tells JavaScript that the window of a disconnected scene is gone, so its React root unmounts.
  public static func onSceneDisconnected(_ window: UIWindow) {
    let window = window as? SplashScreenWindow
    window?.close()
  }

  @MainActor
  public static func detachWindow(_ window: UIWindow) {
    if let splash = window as? SplashScreenWindow {
      splash.close()
      splash.hideSplashScreen()
    }
    if let root = window.rootViewController, root.presentedViewController != nil {
      root.dismiss(animated: false)
    }
    window.isHidden = true
    window.rootViewController = nil
  }
}
