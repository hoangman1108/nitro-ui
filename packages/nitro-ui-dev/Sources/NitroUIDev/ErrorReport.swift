#if DEBUG
import UIKit

struct ErrorReport {
  let id = UUID()
  let message: String
  let title: String
  var source: ErrorSource?
  var symbolicatedMessage: String?
  var occurrences = 1
  var frames: [ErrorStackFrame] = []

  var displayMessage: String { symbolicatedMessage ?? message }

  mutating func apply(_ result: ErrorSymbolication) {
    source = result.source
    symbolicatedMessage = result.message
    frames = result.frames
  }
  var isWarning: Bool { title.hasSuffix("Warning") }
  var accentColor: UIColor { isWarning ? .systemYellow : .systemPink }

  var textColor: UIColor {
    let accent = accentColor
    return UIColor { traits in
      let color = accent.resolvedColor(with: traits)
      if traits.userInterfaceStyle == .dark { return color }
      var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
      color.getRed(&red, green: &green, blue: &blue, alpha: &alpha)
      return UIColor(red: red * 0.3, green: green * 0.3, blue: blue * 0.3, alpha: alpha)
    }
  }

  var summary: String {
    let lines = displayMessage.components(separatedBy: .newlines)
    let text = lines.prefix { $0.trimmingCharacters(in: .whitespaces).hasPrefix("at ") == false }
      .joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
    // The title already says whether it's an error or a warning.
    for name in ["Error: ", "Warning: "] where text.hasPrefix(name) {
      return String(text.dropFirst(name.count))
    }
    return text
  }
}
#endif
