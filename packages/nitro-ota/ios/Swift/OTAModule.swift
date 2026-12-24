public import Foundation
internal import NitroOTABridge
internal import NitroUIRenderer
internal import NitroUIRuntime
internal import UIKit

/// Automatic iOS bootstrap entry point called by `nitroUIRegisterAppModules()` on the main thread.
@_cdecl("nitroOTAInstallHost")
public func nitroOTAInstallHost() {
  if Thread.isMainThread {
    MainActor.assumeIsolated {
      OTAModule.install()
    }
  } else {
    DispatchQueue.main.sync {
      MainActor.assumeIsolated {
        OTAModule.install()
      }
    }
  }
}

/// Wires the C++ OTA core into `NitroUIAppDelegate` and `OTAAssetRegistry` on iOS.
public final class OTAModule: NSObject {
  /// Installs the OTA bundle and asset providers when the binary embeds OTA identity metadata (`fingerprint.json`).
  @MainActor
  public static func install(watchdogTimeoutSeconds: TimeInterval = 12.0) {
    guard NitroOTA_HasBinaryIdentity() else { return }
    let provider = IOSOTABundleProvider(watchdogTimeoutSeconds: watchdogTimeoutSeconds)
    NitroUIAppDelegate.otaBundleProvider = provider
    OTAAssetRegistry.provider = IOSOTAAssetProvider()
    NitroOTA_InstallReloadCallback {
      Task { @MainActor in
        if let appDelegate = UIApplication.shared.delegate as? NitroUIAppDelegate {
          appDelegate.reloadRuntime()
        }
      }
    }
  }
}

@MainActor
private final class IOSOTABundleProvider: OTABundleProvider {
  private let watchdogTimeoutSeconds: TimeInterval
  private var activeReleaseId: String?
  private var watchdogTask: Task<Void, Never>?

  init(watchdogTimeoutSeconds: TimeInterval) {
    self.watchdogTimeoutSeconds = watchdogTimeoutSeconds
  }

  func resolveBundle(embeddedFileURL: URL) -> OTABundleDescriptor? {
    cancelWatchdog()
    let isPrewarm = ProcessInfo.processInfo.environment["ActivePrewarm"] == "1"
    let result = NitroOTA_ResolveBootRelease(!isPrewarm)
    guard result.isOTA else {
      activeReleaseId = nil
      return nil
    }
    let releaseId = readFixedCString(result.releaseId)
    let launchPath = readFixedCString(result.launchAssetPath)
    guard !releaseId.isEmpty, !launchPath.isEmpty else {
      activeReleaseId = nil
      return nil
    }
    activeReleaseId = releaseId
    let fileURL = URL(fileURLWithPath: launchPath)
    let sourceURL = URL(string: "app:///main.hbc") ?? fileURL
    return OTABundleDescriptor(fileURL: fileURL, sourceURL: sourceURL, isOTA: true)
  }

  func handleLaunchFailure(bundle: OTABundleDescriptor, error: any Error) -> OTABundleDescriptor? {
    cancelWatchdog()
    let failedId = activeReleaseId ?? ""
    let fallback = failedId.withCString { NitroOTA_RecordLaunchFailure($0) }
    guard fallback.isOTA else {
      activeReleaseId = nil
      return nil
    }
    let nextReleaseId = readFixedCString(fallback.releaseId)
    let launchPath = readFixedCString(fallback.launchAssetPath)
    guard !nextReleaseId.isEmpty, !launchPath.isEmpty else {
      activeReleaseId = nil
      return nil
    }
    activeReleaseId = nextReleaseId
    let fileURL = URL(fileURLWithPath: launchPath)
    let sourceURL = URL(string: "app:///main.hbc") ?? fileURL
    return OTABundleDescriptor(fileURL: fileURL, sourceURL: sourceURL, isOTA: true)
  }

  func willBootEmbedded() {
    cancelWatchdog()
    activeReleaseId = nil
    NitroOTA_WillBootEmbedded()
  }

  func notifyForegroundLaunch(bundle: OTABundleDescriptor) {
    guard bundle.isOTA, let releaseId = activeReleaseId else { return }
    let shouldRollback = releaseId.withCString { NitroOTA_NotifyForegroundLaunch($0) }
    if shouldRollback {
      triggerReload()
      return
    }
    armWatchdog(for: releaseId)
  }

  func reportUncaughtError(source: String, message: String) {
    guard let releaseId = activeReleaseId else { return }
    let unconfirmed = releaseId.withCString { NitroOTA_IsLaunchUnconfirmed($0) }
    guard unconfirmed else { return }
    cancelWatchdog()
    _ = releaseId.withCString { NitroOTA_RecordLaunchFailure($0) }
    activeReleaseId = nil
    triggerReload()
  }

  private func armWatchdog(for releaseId: String) {
    cancelWatchdog()
    guard watchdogTimeoutSeconds > 0 else { return }
    let nanoseconds = UInt64(watchdogTimeoutSeconds * 1_000_000_000)
    watchdogTask = Task { @MainActor [weak self] in
      try? await Task.sleep(nanoseconds: nanoseconds)
      guard !Task.isCancelled, let self else { return }
      let stillUnconfirmed = releaseId.withCString { NitroOTA_IsLaunchUnconfirmed($0) }
      guard stillUnconfirmed else { return }
      _ = releaseId.withCString { NitroOTA_RecordLaunchFailure($0) }
      self.activeReleaseId = nil
      self.triggerReload()
    }
  }

  private func cancelWatchdog() {
    watchdogTask?.cancel()
    watchdogTask = nil
  }

  private func triggerReload() {
    if let appDelegate = UIApplication.shared.delegate as? NitroUIAppDelegate {
      appDelegate.reloadRuntime()
    }
  }
}

private final class IOSOTAAssetProvider: OTAAssetProvider, @unchecked Sendable {
  func resolveImage(named name: String, displayScale: Int) -> OTABitmapAsset? {
    let result = name.withCString { NitroOTA_ResolveRunningImage($0, Int32(displayScale)) }
    guard result.found else { return nil }
    let path = readFixedCString(result.filePath)
    guard !path.isEmpty else { return nil }
    return OTABitmapAsset(fileURL: URL(fileURLWithPath: path), scale: Int(result.scale))
  }

  func hasImage(named name: String) -> Bool {
    return name.withCString { NitroOTA_HasRunningImage($0) }
  }

  func resolveFont(named name: String) -> URL? {
    var buffer = [CChar](repeating: 0, count: 1024)
    let found = name.withCString { cName in
      buffer.withUnsafeMutableBufferPointer { ptr in
        guard let base = ptr.baseAddress else { return false }
        return NitroOTA_ResolveRunningFont(cName, base, ptr.count)
      }
    }
    guard found else { return nil }
    let nullIndex = buffer.firstIndex(of: 0) ?? buffer.endIndex
    let utf8Bytes = buffer[..<nullIndex].map { UInt8(bitPattern: $0) }
    let path = String(decoding: utf8Bytes, as: UTF8.self)
    guard !path.isEmpty else { return nil }
    return URL(fileURLWithPath: path)
  }
}

private func readFixedCString<T>(_ tuple: T) -> String {
  return withUnsafeBytes(of: tuple) { rawBuffer in
    guard let base = rawBuffer.baseAddress?.assumingMemoryBound(to: CChar.self) else { return "" }
    return String(cString: base)
  }
}
