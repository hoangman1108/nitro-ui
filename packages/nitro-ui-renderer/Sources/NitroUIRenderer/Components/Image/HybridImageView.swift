//
//  HybridImageView.swift
//  NitroUIRenderer
//
//  Created by Hanno Gödecke on 18.10.2026.
//

internal import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
internal import UIKit

final class HybridImageView: HybridImageViewSpec, ViewLifecycleDelegate {
  typealias AllowedChildrenType = Never

  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []
  private let imageView = CustomImageView()
  var view: UIImageView { imageView }

  private var imageLoader: (any HybridImageLoaderSpec)?
  private var needsImageUpdate = false
  private var resetImageBeforeLoad = false

  override init() throws {
    try super.init()
    imageView.delegate = self
  }

  func setDropShadows(shadows: [DropShadowOptions]) throws {
    try imageView.setDropShadows(shadows)
  }

  func setTintColor(color: Double?) throws {
    imageView.tint = try color.map(UIColor.init(rgba:))
  }

  var image: Variant__any_HybridImageSpec___any_HybridImageLoaderSpec_? {
    didSet {
      if case .first(let previousImage) = oldValue,
         case .first(let currentImage) = image,
         previousImage === currentImage {
        return
      }
      if case .second(let previousLoader) = oldValue,
         case .second(let currentLoader) = image,
         previousLoader === currentLoader {
        return
      }
      if oldValue == nil && image == nil {
        return
      }
      needsImageUpdate = true
    }
  }

  var decodeSize: ImageDecodeSize? {
    didSet {
      if decodeSize != oldValue { needsImageUpdate = true }
    }
  }

  /// Android only. A displayed image is already held once on iOS.
  var androidEnableHardwareBitmap: Bool?

  var resizeMode: ResizeMode? {
    didSet {
      let mode = resizeMode ?? .cover
      view.contentMode = mode.toUIContentMode()
      if resizeMode != oldValue && decodeSize != .original { needsImageUpdate = true }
    }
  }

  var recyclingKey: String? {
    didSet {
      guard recyclingKey != oldValue else { return }
      resetImageBeforeLoad = true
      needsImageUpdate = true
    }
  }

  func afterUpdate() throws {
    guard needsImageUpdate else { return }
    needsImageUpdate = false
    try updateImage()
  }

  private func updateImage() throws {
    let previousLoader = imageLoader
    imageLoader = nil
    if let nativeLoader = previousLoader as? HybridImageLoader {
      nativeLoader.cancelRequest(forView: self)
    } else if let previousLoader {
      try previousLoader.dropImage(forView: self)
    }
    let clearOnMiss = previousLoader != nil || resetImageBeforeLoad
    resetImageBeforeLoad = false

    switch image {
    case .first(let image):
      view.image = image.uiImage
    case .second(let loader):
      imageLoader = loader
      if let loader = loader as? HybridImageLoader, view.window != nil {
        loader.requestImage(forView: self, clearOnMiss: clearOnMiss)
        return
      }
      if clearOnMiss { view.image = nil }
      if view.window != nil {
        try loader.requestImage(forView: self)
      } else {
        imageView.invalidateKeptContent()
      }
    case nil:
      view.image = nil
    }
  }

  func willShow() throws {
    try imageLoader?.requestImage(forView: self)
  }

  func displayTraitsDidChange() throws {
    try imageLoader?.requestImage(forView: self)
  }

  func layoutSizeDidChange() throws {
    guard decodeSize != .original, resizeMode != .center else { return }
    try imageLoader?.requestImage(forView: self)
  }

  func willHide() throws {
    try imageLoader?.dropImage(forView: self)
  }

  func dispose() {
    // A deleted view can still be on screen while its screen animates out. It keeps its bitmap
    // until it leaves the window.
    let isOnScreen = view.window != nil
    do {
      if isOnScreen, let loader = imageLoader as? HybridImageLoader {
        loader.cancelRequest(forView: self)
      } else if !isOnScreen {
        try willHide()
      }
    } catch {
      UncaughtErrorReporter.report(.uiCallback, error)
    }
    imageLoader = nil
    image = nil
    needsImageUpdate = false
    resetImageBeforeLoad = false
    if isOnScreen {
      imageView.releasesContentWhenHidden = true
    } else {
      view.image = nil
    }
  }
}
