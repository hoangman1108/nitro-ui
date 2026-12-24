internal import Foundation
internal import NitroModules
internal import UIKit

final class HybridLinking: HybridLinkingSpec {
  static func canOpenURL(url: String) throws -> any Promise<Bool> {
    try MainActor.assumeIsolated {
      let target = try targetURL(url)
      let supported = UIApplication.shared.canOpenURL(target)
      return .resolved(with: supported)
    }
  }

  static func openSettings() throws -> any Promise<Void> {
    try openURL(url: UIApplication.openSettingsURLString)
  }

  static func openURL(url: String) throws -> any Promise<Void> {
    let target = try targetURL(url)
    let promise: any Promise<Void> = .pending()
    UIApplication.shared.open(target) { opened in
      if opened {
        promise.resolve()
      } else {
        let error = RuntimeError("No app could open \(url).")
        promise.reject(error: error)
      }
    }
    return promise
  }

  private static func targetURL(_ url: String) throws -> URL {
    guard !url.isEmpty, let target = URL(string: url) else {
      throw RuntimeError("\(url) is not a valid URL.")
    }
    return target
  }
}
