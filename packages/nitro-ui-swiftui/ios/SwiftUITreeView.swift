public import SwiftUI

/// Draws a ``SwiftUITree`` that JavaScript described. Hosts such as WidgetKit embed it like any SwiftUI view.
public struct SwiftUITreeView: View {
  private let nodes: [SwiftUINode]
  private let root: Int

  public init(tree: any HybridSwiftUITreeSpec) {
    self.nodes = tree.nodes
    self.root = Int(exactly: tree.root) ?? -1
  }

  public var body: some View {
    SwiftUINodeView(nodes: nodes, index: root)
  }
}

struct SwiftUINodeView: View {
  let nodes: [SwiftUINode]
  let index: Int

  var body: some View {
    if nodes.indices.contains(index) {
      switch nodes[index] {
      case .first(let stack):
        stackView(stack)
      case .second(let text):
        Text(text.text)
          .font(Font(text.font))
          .strikethrough(text.strikethrough)
          .lineLimit(text.lineLimit.flatMap { value in
            guard value.isFinite, value >= 0, value < Double(Int.max) else { return nil }
            return Int(value)
          })
          .nitroModifiers(text.modifiers)
      case .third(let date):
        Text(Date(milliseconds: date.date), style: Text.DateStyle(date.dateStyle))
          .font(Font(date.font))
          .nitroModifiers(date.modifiers)
      case .fourth(let image):
        Image(systemName: image.systemName)
          .font(Font(image.font))
          .nitroImageScale(image.imageScale)
          .nitroModifiers(image.modifiers)
      case .fifth(let spacer):
        Spacer(minLength: spacer.minLength)
      case .sixth(let control):
        controlView(control)
      }
    }
  }

  @ViewBuilder
  private func stackView(_ stack: SwiftUIStackNode) -> some View {
    let spacing = stack.spacing.map { CGFloat($0) }
    let alignment = SwiftUI.Alignment(stack.alignment)
    switch stack.axis {
    case .vertical:
      VStack(alignment: alignment.horizontal, spacing: spacing) { children(stack) }
        .nitroModifiers(stack.modifiers)
    case .horizontal:
      HStack(alignment: alignment.vertical, spacing: spacing) { children(stack) }
        .nitroModifiers(stack.modifiers)
    case .layered:
      ZStack(alignment: alignment) { children(stack) }
        .nitroModifiers(stack.modifiers)
    }
  }

  private func children(_ stack: SwiftUIStackNode) -> some View {
    children(stack.children)
  }

  private func children(_ indices: [Double]) -> some View {
    ForEach(Array(indices.enumerated()), id: \.offset) { _, child in
      SwiftUINodeView(nodes: nodes, index: Int(exactly: child) ?? -1)
    }
  }

  @ViewBuilder
  private func controlView(_ control: SwiftUIControlNode) -> some View {
    switch control.control {
    case .link:
      if let url = control.url.flatMap(URL.init(string:)) {
        Link(destination: url) { children(control.children) }
          .nitroModifiers(control.modifiers)
      } else {
        // An invalid URL still draws its label, so the layout doesn't change.
        ZStack { children(control.children) }
          .nitroModifiers(control.modifiers)
      }
    case .button, .toggle:
      ZStack { children(control.children) }
        .nitroModifiers(control.modifiers)
    }
  }
}

extension SwiftUI.Alignment {
  init(_ alignment: SwiftUIAlignment) {
    switch alignment {
    case .topleading: self = .topLeading
    case .top: self = .top
    case .toptrailing: self = .topTrailing
    case .leading: self = .leading
    case .center: self = .center
    case .trailing: self = .trailing
    case .bottomleading: self = .bottomLeading
    case .bottom: self = .bottom
    case .bottomtrailing: self = .bottomTrailing
    }
  }
}

extension Text.DateStyle {
  init(_ style: SwiftUIDateStyle) {
    switch style {
    case .relative: self = .relative
    case .timer: self = .timer
    case .time: self = .time
    case .date: self = .date
    case .offset: self = .offset
    }
  }
}

extension Font {
  init?(_ font: SwiftUIFont) {
    let weight = font.weight.map(Font.Weight.init)
    let design = font.design.map(Font.Design.init)
    if let size = font.size {
      self = .system(size: size, weight: weight, design: design)
    } else if let style = font.style {
      self = .system(Font.TextStyle(style), design: design, weight: weight)
    } else if weight != nil || design != nil {
      self = .system(.body, design: design, weight: weight)
    } else {
      return nil
    }
  }
}

extension Font.Weight {
  init(_ weight: SwiftUIFontWeight) {
    switch weight {
    case .ultralight: self = .ultraLight
    case .thin: self = .thin
    case .light: self = .light
    case .regular: self = .regular
    case .medium: self = .medium
    case .semibold: self = .semibold
    case .bold: self = .bold
    case .heavy: self = .heavy
    case .black: self = .black
    }
  }
}

extension Image.Scale {
  init(_ scale: SwiftUIImageScale) {
    switch scale {
    case .small: self = .small
    case .medium: self = .medium
    case .large: self = .large
    }
  }
}

extension Font.Design {
  init(_ design: SwiftUIFontDesign) {
    switch design {
    case .default: self = .default
    case .rounded: self = .rounded
    case .monospaced: self = .monospaced
    case .serif: self = .serif
    }
  }
}

extension Font.TextStyle {
  init(_ style: SwiftUITextStyle) {
    switch style {
    case .largetitle: self = .largeTitle
    case .title: self = .title
    case .title2: self = .title2
    case .title3: self = .title3
    case .headline: self = .headline
    case .subheadline: self = .subheadline
    case .body: self = .body
    case .callout: self = .callout
    case .footnote: self = .footnote
    case .caption: self = .caption
    case .caption2: self = .caption2
    }
  }
}

extension Date {
  init(milliseconds: Double) {
    self.init(timeIntervalSince1970: milliseconds / 1000)
  }
}

extension Color {
  /// Parses `#RRGGBB`, `#RRGGBBAA` or a semantic color name. Unknown names are clear.
  public init(nitroColor name: String) {
    let hex = name.dropFirst()
    if name.hasPrefix("#"), hex.count == 6 || hex.count == 8, hex.allSatisfy(\.isHexDigit), let value = UInt64(hex, radix: 16) {
      let rgba = hex.count == 8 ? value : (value << 8) | 0xFF
      self = Color(
        .sRGB,
        red: Double((rgba >> 24) & 0xFF) / 255,
        green: Double((rgba >> 16) & 0xFF) / 255,
        blue: Double((rgba >> 8) & 0xFF) / 255,
        opacity: Double(rgba & 0xFF) / 255
      )
      return
    }
    switch name {
    case "primary": self = .primary
    case "secondary": self = .secondary
    case "tertiary": self = Color(uiColor: .tertiaryLabel)
    case "accent": self = .accentColor
    case "background": self = Color(uiColor: .systemBackground)
    case "red": self = .red
    case "orange": self = .orange
    case "yellow": self = .yellow
    case "green": self = .green
    case "mint": self = .mint
    case "teal": self = .teal
    case "blue": self = .blue
    case "indigo": self = .indigo
    case "purple": self = .purple
    case "pink": self = .pink
    case "gray": self = .gray
    case "white": self = .white
    case "black": self = .black
    default: self = .clear
    }
  }
}

extension View {
  /// Applies modifiers in the order `SwiftUIModifiers` declares them.
  func nitroModifiers(_ modifiers: SwiftUIModifiers) -> some View {
    self
      .nitroPadding(modifiers.padding)
      .nitroFrame(modifiers.frame)
      .nitroForeground(modifiers.foregroundStyle)
      .nitroBackground(modifiers.background)
      .nitroCornerRadius(modifiers.cornerRadius)
      .nitroOpacity(modifiers.opacity)
  }

  @ViewBuilder
  func nitroPadding(_ padding: Double?) -> some View {
    if let padding {
      self.padding(CGFloat(padding))
    } else {
      self
    }
  }

  @ViewBuilder
  func nitroImageScale(_ scale: SwiftUIImageScale?) -> some View {
    if let scale {
      self.imageScale(Image.Scale(scale))
    } else {
      self
    }
  }

  /// Leaves the inherited style alone when unset, so a stack's color reaches its children.
  @ViewBuilder
  func nitroForeground(_ color: String?) -> some View {
    if let color {
      self.foregroundStyle(Color(nitroColor: color))
    } else {
      self
    }
  }

  @ViewBuilder
  func nitroBackground(_ color: String?) -> some View {
    if let color {
      self.background(Color(nitroColor: color))
    } else {
      self
    }
  }

  @ViewBuilder
  func nitroCornerRadius(_ radius: Double?) -> some View {
    if let radius {
      self.clipShape(RoundedRectangle(cornerRadius: CGFloat(radius)))
    } else {
      self
    }
  }

  @ViewBuilder
  func nitroOpacity(_ opacity: Double?) -> some View {
    if let opacity {
      self.opacity(opacity)
    } else {
      self
    }
  }

  @ViewBuilder
  func nitroFrame(_ frame: SwiftUIFrame?) -> some View {
    if let frame {
      let alignment = frame.alignment.map { SwiftUI.Alignment($0) } ?? .center
      self
        .frame(width: frame.width.map { CGFloat($0) }, height: frame.height.map { CGFloat($0) }, alignment: alignment)
        .frame(maxWidth: frame.maxWidth.map { CGFloat($0) }, maxHeight: frame.maxHeight.map { CGFloat($0) }, alignment: alignment)
    } else {
      self
    }
  }
}
