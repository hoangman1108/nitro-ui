internal import CoreText
internal import Foundation
internal import NitroModules
internal import UIKit

enum AssetFonts {
  // The UIKit renderer accesses the font cache on the main thread.
  private static var descriptors: [String: CTFontDescriptor] = [:]
  // The labels that show the system font until their expected font is registered.
  private static var waiting: [String: NSHashTable<HybridLabel>] = [:]
  // Why an expected font never arrived, reported by every label that uses it.
  private static var rejected: [String: String] = [:]

  static func hasFont(name: String) -> Bool {
    return descriptors[name] != nil || NSDataAsset(name: name) != nil || OTAAssetRegistry.provider?.resolveFont(named: name) != nil
  }

  static func expectFont(name: String) {
    rejected[name] = nil
    if waiting[name] == nil { waiting[name] = NSHashTable<HybridLabel>.weakObjects() }
  }

  static func clearCache() {
    descriptors.removeAll()
    rejected.removeAll()
    waiting.removeAll()
  }

  static func registerFont(name: String, data: Data) throws {
    guard let descriptor = CTFontManagerCreateFontDescriptorFromData(data as CFData) else {
      throw RuntimeError("Font \(name) could not be decoded.")
    }
    descriptors[name] = descriptor
    rejected[name] = nil
    updateWaitingLabels(name: name)
  }

  static func rejectFont(name: String, reason: String) {
    rejected[name] = reason
    updateWaitingLabels(name: name)
  }

  /// Returns nil while the font is still downloading, and updates `label` once it arrives.
  static func load(name: String, size: CGFloat, label: HybridLabel) throws -> UIFont? {
    let descriptor: CTFontDescriptor
    if let cached = descriptors[name] {
      descriptor = cached
    } else if let reason = rejected[name] {
      throw RuntimeError(reason)
    } else if let labels = waiting[name] {
      labels.add(label)
      return nil
    } else if let asset = NSDataAsset(name: name) {
      let data = asset.data as CFData
      guard let loaded = CTFontManagerCreateFontDescriptorFromData(data) else {
        throw RuntimeError("Font asset \(name) could not be decoded.")
      }
      descriptors[name] = loaded
      descriptor = loaded
    } else if let fontURL = OTAAssetRegistry.provider?.resolveFont(named: name) {
      let data = try Data(contentsOf: fontURL) as CFData
      guard let loaded = CTFontManagerCreateFontDescriptorFromData(data) else {
        throw RuntimeError("OTA font asset \(name) could not be decoded.")
      }
      descriptors[name] = loaded
      descriptor = loaded
    } else {
      throw RuntimeError("Font asset \(name) is missing from the app's asset catalog. Import the font file and rebuild the app.")
    }
    let font = CTFontCreateWithFontDescriptor(descriptor, size, nil)
    return font as UIFont
  }

  private static func updateWaitingLabels(name: String) {
    guard let labels = waiting.removeValue(forKey: name) else { return }
    for label in labels.allObjects {
      label.fontSettled()
    }
  }
}
