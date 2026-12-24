internal import Foundation
internal import UIKit

enum BundledImage {
  static func load(named name: String, traits: UITraitCollection) -> UIImage? {
    // Asset names are content-hashed, so an embedded match is identical and avoids disk I/O.
    if let embedded = loadEmbedded(named: name, traits: traits) {
      return embedded
    }
    return loadFromOTA(named: name, traits: traits)
  }

  static func hasResource(named name: String, traits: UITraitCollection) -> Bool {
    if loadEmbedded(named: name, traits: traits) != nil {
      return true
    }
    return OTAAssetRegistry.provider?.hasImage(named: name) ?? false
  }

  private static func loadEmbedded(named name: String, traits: UITraitCollection) -> UIImage? {
    guard name.hasPrefix("nitro_webp_") else {
      return UIImage(named: name, in: nil, compatibleWith: traits)
    }

    // Match UIKit image sets: use the greatest supplied scale at or below the
    // display scale, or the smallest supplied scale if all are larger.
    let displayScale = resolvedDisplayScale(traits)
    let scales = preferredScales(for: displayScale)
    for scale in scales {
      let assetName = "\(name)_\(scale)x"
      if let asset = NSDataAsset(name: assetName) {
        return UIImage(data: asset.data, scale: CGFloat(scale))
      }
    }
    return nil
  }

  private static func loadFromOTA(named name: String, traits: UITraitCollection) -> UIImage? {
    guard let provider = OTAAssetRegistry.provider else {
      return nil
    }
    let scale = resolvedDisplayScale(traits)
    let rounded = scale.rounded()
    let displayScale = Int(rounded)
    let cappedScale = min(3, displayScale)
    let clampedScale = max(1, cappedScale)
    guard let asset = provider.resolveImage(named: name, displayScale: clampedScale) else {
      return nil
    }
    guard let data = try? Data(contentsOf: asset.fileURL) else {
      return nil
    }
    let assetScale = max(1, asset.scale)
    let imageScale = CGFloat(assetScale)
    return UIImage(data: data, scale: imageScale)
  }

  private static func resolvedDisplayScale(_ traits: UITraitCollection) -> CGFloat {
    if traits.displayScale > 0 {
      return traits.displayScale
    }
    return UIGraphicsImageRendererFormat().scale
  }

  private static func preferredScales(for displayScale: CGFloat) -> [Int] {
    switch displayScale {
    case 3...: return [3, 2, 1]
    case 2..<3: return [2, 1, 3]
    default: return [1, 2, 3]
    }
  }
}
