internal import UIKit

extension SymbolOptions {
  /// Returns `nil` when neither field is set, so the symbol keeps the system defaults.
  func toSymbolConfiguration() -> UIImage.SymbolConfiguration? {
    var configuration: UIImage.SymbolConfiguration?
    if let weight {
      configuration = UIImage.SymbolConfiguration(weight: weight.toUIKit())
    }
    if let scale {
      let scaled = UIImage.SymbolConfiguration(scale: scale.toUIKit())
      configuration = configuration?.applying(scaled) ?? scaled
    }
    return configuration
  }
}

private extension SymbolWeight {
  func toUIKit() -> UIImage.SymbolWeight {
    switch self {
    case .ultralight: return .ultraLight
    case .thin: return .thin
    case .light: return .light
    case .regular: return .regular
    case .medium: return .medium
    case .semibold: return .semibold
    case .bold: return .bold
    case .heavy: return .heavy
    case .black: return .black
    }
  }
}

private extension SymbolScale {
  func toUIKit() -> UIImage.SymbolScale {
    switch self {
    case .small: return .small
    case .medium: return .medium
    case .large: return .large
    }
  }
}
