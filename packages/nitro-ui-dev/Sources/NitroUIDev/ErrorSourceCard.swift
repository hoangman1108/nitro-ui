#if DEBUG
import UIKit

final class ErrorSourceCard: UIView {
  private let material = UIVisualEffectView()
  private let header = UIStackView()
  private let headerDivider = UIView()
  private let codeScroll = UIScrollView()
  private let lines = UIStackView()
  private let message = UILabel()
  private var editorLocation: String?
  private let footer = UIStackView()
  private let fileRow = UIStackView()
  private let fileName = UILabel()
  private let lineNumber = UILabel()
  private let arrow = UIImageView()
  private lazy var codeHeight = codeScroll.heightAnchor.constraint(equalToConstant: 0)

  var showsMessage = true {
    didSet { updateHeader() }
  }

  init() {
    super.init(frame: .zero)
    if #available(iOS 26, *) {
      material.effect = UIGlassEffect(style: .regular)
    } else {
      material.effect = UIBlurEffect(style: .systemThinMaterial)
    }
    material.layer.cornerRadius = 20
    material.layer.cornerCurve = .continuous
    material.layer.borderWidth = 0.5
    material.layer.borderColor = UIColor.white.withAlphaComponent(0.65).cgColor
    material.clipsToBounds = true
    material.translatesAutoresizingMaskIntoConstraints = false
    addSubview(material)

    codeScroll.backgroundColor = UIColor.systemBackground.withAlphaComponent(0.2)
    codeScroll.contentInsetAdjustmentBehavior = .never
    codeHeight.priority = .defaultHigh
    lines.axis = .vertical
    lines.isLayoutMarginsRelativeArrangement = true
    lines.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 20, leading: 10, bottom: 14, trailing: 10)
    lines.translatesAutoresizingMaskIntoConstraints = false
    codeScroll.addSubview(lines)

    message.font = .preferredFont(forTextStyle: .footnote)
    message.numberOfLines = 0
    message.adjustsFontForContentSizeCategory = true
    header.addArrangedSubview(message)
    header.isLayoutMarginsRelativeArrangement = true
    header.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 16, leading: 16, bottom: 16, trailing: 16)
    headerDivider.backgroundColor = .separator
    headerDivider.heightAnchor.constraint(equalToConstant: 0.5).isActive = true

    fileName.font = UIFontMetrics(forTextStyle: .footnote).scaledFont(for: .systemFont(ofSize: 13, weight: .medium))
    fileName.textColor = .secondaryLabel
    fileName.lineBreakMode = .byTruncatingMiddle
    lineNumber.font = .preferredFont(forTextStyle: .caption1)
    lineNumber.textColor = .secondaryLabel
    lineNumber.setContentCompressionResistancePriority(.required, for: .horizontal)
    for label in [fileName, lineNumber] { label.adjustsFontForContentSizeCategory = true }
    arrow.image = UIImage(systemName: "arrow.up.right",
      withConfiguration: UIImage.SymbolConfiguration(pointSize: 13, weight: .medium))
    arrow.tintColor = .secondaryLabel
    arrow.setContentHuggingPriority(.required, for: .horizontal)
    arrow.setContentCompressionResistancePriority(.required, for: .horizontal)
    for view in [fileName, lineNumber, arrow] { fileRow.addArrangedSubview(view) }
    fileRow.alignment = .center
    fileRow.spacing = 8
    fileRow.isAccessibilityElement = true
    fileRow.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(openFile)))
    fileRow.isLayoutMarginsRelativeArrangement = true
    fileRow.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 10, leading: 16, bottom: 10, trailing: 16)
    let divider = UIView()
    divider.backgroundColor = .separator
    divider.heightAnchor.constraint(equalToConstant: 0.5).isActive = true
    footer.axis = .vertical
    footer.addArrangedSubview(divider)
    footer.addArrangedSubview(fileRow)
    let content = UIStackView(arrangedSubviews: [header, headerDivider, codeScroll, footer])
    content.axis = .vertical
    content.translatesAutoresizingMaskIntoConstraints = false
    material.contentView.addSubview(content)
    NSLayoutConstraint.activate([
      material.topAnchor.constraint(equalTo: topAnchor),
      material.leadingAnchor.constraint(equalTo: leadingAnchor),
      material.trailingAnchor.constraint(equalTo: trailingAnchor),
      material.bottomAnchor.constraint(equalTo: bottomAnchor),
      content.topAnchor.constraint(equalTo: material.contentView.topAnchor),
      content.leadingAnchor.constraint(equalTo: material.contentView.leadingAnchor),
      content.trailingAnchor.constraint(equalTo: material.contentView.trailingAnchor),
      content.bottomAnchor.constraint(equalTo: material.contentView.bottomAnchor),
      lines.topAnchor.constraint(equalTo: codeScroll.contentLayoutGuide.topAnchor),
      lines.leadingAnchor.constraint(equalTo: codeScroll.contentLayoutGuide.leadingAnchor),
      lines.trailingAnchor.constraint(equalTo: codeScroll.contentLayoutGuide.trailingAnchor),
      lines.bottomAnchor.constraint(equalTo: codeScroll.contentLayoutGuide.bottomAnchor),
      lines.widthAnchor.constraint(greaterThanOrEqualTo: codeScroll.frameLayoutGuide.widthAnchor),
      codeHeight,
    ])
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  func update(_ report: ErrorReport) {
    clear()
    let accent = report.accentColor
    message.text = report.summary
    message.textColor = report.textColor
    header.backgroundColor = accent.withAlphaComponent(0.04)
    codeScroll.isHidden = report.source == nil
    updateHeader()
    guard let source = report.source else { return }
    footer.isHidden = false
    editorLocation = source.editorLocation
    fileRow.isUserInteractionEnabled = editorLocation != nil
    fileRow.accessibilityTraits = editorLocation == nil ? .staticText : .button
    fileRow.accessibilityLabel = editorLocation == nil
      ? "\(source.fileName), line \(source.line)"
      : "Open \(source.fileName), line \(source.line) in editor"
    arrow.isHidden = editorLocation == nil
    fileName.text = (source.fileName as NSString).lastPathComponent
    lineNumber.text = "Line \(source.line)"
    let font = UIFontMetrics.default.scaledFont(for: .monospacedSystemFont(ofSize: 13, weight: .regular))
    let rowHeight = ceil(font.lineHeight) + 8
    let codeLines = source.code.components(separatedBy: "\n")
    // Fit the widest line number; lines in large files can have five digits.
    let lastNumber = String(source.firstLine + codeLines.count - 1) as NSString
    let gutterWidth = max(font.pointSize * 1.8, ceil(lastNumber.size(withAttributes: [.font: font]).width) + 4)
    for (index, line) in codeLines.enumerated() {
      let number = source.firstLine + index
      let selected = number == source.line
      let gutter = UILabel()
      gutter.font = font
      gutter.text = String(number)
      gutter.textAlignment = .center
      gutter.textColor = .secondaryLabel
      let code = UILabel()
      if source.tokens.indices.contains(index) {
        let text = NSMutableAttributedString(string: "")
        for token in source.tokens[index] {
          text.append(NSAttributedString(string: token.text, attributes: [.font: font, .foregroundColor: token.color]))
        }
        code.attributedText = text
      } else {
        code.font = font
        code.text = line
      }
      code.setContentCompressionResistancePriority(.required, for: .horizontal)
      let divider = UIView()
      divider.backgroundColor = .separator
      let row = UIStackView(arrangedSubviews: [gutter, divider, code])
      row.alignment = .center
      row.spacing = 12
      row.isLayoutMarginsRelativeArrangement = true
      row.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 0, leading: 6, bottom: 0, trailing: 12)
      if selected == true {
        row.backgroundColor = accent.withAlphaComponent(0.06)
        row.layer.cornerRadius = 6
        row.layer.maskedCorners = [.layerMaxXMinYCorner, .layerMaxXMaxYCorner]
        let marker = UIView()
        marker.backgroundColor = accent.withAlphaComponent(0.85)
        marker.layer.cornerRadius = 1
        marker.translatesAutoresizingMaskIntoConstraints = false
        row.addSubview(marker)
        NSLayoutConstraint.activate([
          marker.leadingAnchor.constraint(equalTo: row.leadingAnchor),
          marker.topAnchor.constraint(equalTo: row.topAnchor),
          marker.bottomAnchor.constraint(equalTo: row.bottomAnchor),
          marker.widthAnchor.constraint(equalToConstant: 2),
        ])
      }
      divider.widthAnchor.constraint(equalToConstant: 0.5).isActive = true
      divider.heightAnchor.constraint(equalTo: row.heightAnchor).isActive = true
      gutter.widthAnchor.constraint(equalToConstant: gutterWidth).isActive = true
      row.heightAnchor.constraint(equalToConstant: rowHeight).isActive = true
      lines.addArrangedSubview(row)
    }
    codeHeight.constant = CGFloat(lines.arrangedSubviews.count) * rowHeight + 34
  }

  @objc private func openFile() {
    if let editorLocation { ErrorEditor.open(editorLocation) }
  }

  private func updateHeader() {
    header.isHidden = showsMessage == false
    headerDivider.isHidden = showsMessage == false || codeScroll.isHidden
    // Without the message or code, the card has nothing to show.
    isHidden = showsMessage == false && codeScroll.isHidden
  }

  func clear() {
    editorLocation = nil
    lines.arrangedSubviews.forEach { $0.removeFromSuperview() }
    message.text = nil
    footer.isHidden = true
    fileName.text = nil
    lineNumber.text = nil
    codeHeight.constant = 0
    codeScroll.setContentOffset(.zero, animated: false)
  }

}
#endif
