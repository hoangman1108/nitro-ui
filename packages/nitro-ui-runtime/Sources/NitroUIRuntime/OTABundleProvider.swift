public import Foundation

/// Describes a local JavaScript or Hermes bytecode bundle selected for startup.
public struct OTABundleDescriptor: Equatable, Sendable {
  /// Local file URL of the bundle on disk.
  public let fileURL: URL
  /// Stable URL reported in stack traces and source maps (for example, `app:///main.hbc`).
  public let sourceURL: URL
  /// Whether this descriptor points to a downloaded OTA release rather than the embedded bundle.
  public let isOTA: Bool

  public init(fileURL: URL, sourceURL: URL, isOTA: Bool) {
    self.fileURL = fileURL
    self.sourceURL = sourceURL
    self.isOTA = isOTA
  }
}

/// Resolves the startup bundle and observes foreground launch health for OTA updates.
@MainActor
public protocol OTABundleProvider: AnyObject {
  /// Selects the bundle to run for the current launch, or returns `nil` to run the embedded bundle.
  func resolveBundle(embeddedFileURL: URL) -> OTABundleDescriptor?

  /// Called when evaluating or mounting an OTA bundle fails. Return a fallback descriptor, or `nil`
  /// to fall back to the embedded bundle in the same launch.
  func handleLaunchFailure(bundle: OTABundleDescriptor, error: any Error) -> OTABundleDescriptor?

  /// Clear any pending release and its assets before the host recovers to the embedded bundle.
  func willBootEmbedded()

  /// Called once per runtime boot when a foreground scene becomes active (skipped during iOS prewarming
  /// and background-only launches).
  func notifyForegroundLaunch(bundle: OTABundleDescriptor)

  /// Called when an uncaught JS, microtask, dispatcher, or UI callback error occurs.
  func reportUncaughtError(source: String, message: String)
}

public extension OTABundleProvider {
  func handleLaunchFailure(bundle: OTABundleDescriptor, error: any Error) -> OTABundleDescriptor? {
    return nil
  }

  func willBootEmbedded() {}

  func notifyForegroundLaunch(bundle: OTABundleDescriptor) {}

  func reportUncaughtError(source: String, message: String) {}
}
