public import Foundation

/// Resolved bitmap file on disk from an active OTA release.
public struct OTABitmapAsset: Equatable, Sendable {
  public let fileURL: URL
  /// Scale factor of the selected bitmap variant (1, 2, or 3).
  public let scale: Int

  public init(fileURL: URL, scale: Int) {
    self.fileURL = fileURL
    self.scale = scale
  }
}

/// Resolves OTA-delivered images and fonts on disk when an asset is not embedded in the binary.
/// Implementations must be thread-safe because image decoding runs on concurrent background threads.
public protocol OTAAssetProvider: AnyObject, Sendable {
  /// Returns the best matching bitmap file on disk for `name` and `displayScale` (1, 2, or 3),
  /// or `nil` if the active OTA release does not provide this asset.
  func resolveImage(named name: String, displayScale: Int) -> OTABitmapAsset?

  /// Returns whether the active OTA release provides an image asset with `name`.
  func hasImage(named name: String) -> Bool

  /// Returns the local file URL of an OTA-delivered font asset, or `nil` if absent.
  func resolveFont(named name: String) -> URL?
}

public extension OTAAssetProvider {
  func hasImage(named name: String) -> Bool {
    return resolveImage(named: name, displayScale: 1) != nil
  }
}

/// Process-wide registry for the active OTA asset provider.
public enum OTAAssetRegistry {
  private static let lock = NSLock()
  private static var current: (any OTAAssetProvider)?

  public static var provider: (any OTAAssetProvider)? {
    get {
      lock.lock()
      defer { lock.unlock() }
      return current
    }
    set {
      lock.lock()
      current = newValue
      lock.unlock()
    }
  }

  @MainActor
  public static func clearCaches() {
    AssetFonts.clearCache()
  }
}
