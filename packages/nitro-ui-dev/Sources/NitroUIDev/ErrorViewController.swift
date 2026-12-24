#if DEBUG
import UIKit

final class ErrorViewController: UIViewController {
  private let onDismiss: () -> Void
  private let gradient = CAGradientLayer()
  private let detailsView = ErrorDetailsView()
  private let positionLabel = UILabel()
  private let subtitleLabel = UILabel()
  private var subtitleIsWholeMessage = false
  private let occurrenceBadge = UIButton(type: .system)
  private var gradientColor = UIColor.systemPink
  private lazy var previousButton = pageButton("Previous error", symbol: "chevron.left", action: #selector(showPrevious))
  private lazy var nextButton = pageButton("Next error", symbol: "chevron.right", action: #selector(showNext))
  private lazy var expandButton = button("Expand sheet", symbol: "arrow.up.left.and.arrow.down.right", action: #selector(toggleSize))
  private lazy var reloadButton = actionButton("Reload", symbol: "arrow.clockwise", action: #selector(reload))
  private lazy var hideButton = actionButton("Hide errors", symbol: "eye.slash", action: #selector(dismissErrors))
  private lazy var deleteButton = actionButton("Delete error", symbol: "trash", action: #selector(deleteError))
  private lazy var copyButton = actionButton("Copy error", symbol: "doc.on.doc", action: #selector(copyError))
  private var reports: [ErrorReport] = []
  /// Set on the full-screen controller, which shows no other reports.
  private var buildError: ErrorReport?
  private var selectedIndex = 0
  private var isPresenting = false

  var isEmpty: Bool { reports.isEmpty && buildError == nil }
  var hasBuildError: Bool { buildError != nil }
  var notificationCounts: (errors: Int, warnings: Int) {
    let warnings = reports.filter(\.isWarning).count
    return (reports.count - warnings, warnings)
  }
  private var shownReport: ErrorReport { buildError ?? reports[selectedIndex] }
  var shownReportID: UUID? { isEmpty ? nil : shownReport.id }

  var compactIdentifier: UISheetPresentationController.Detent.Identifier {
    .init("source")
  }

  var compactDetent: UISheetPresentationController.Detent {
    .custom(identifier: compactIdentifier) { [weak self] context in
      min(self?.compactHeight() ?? context.maximumDetentValue, context.maximumDetentValue)
    }
  }

  // Measure the bars directly; safe-area insets change during sheet transitions.
  private func compactHeight() -> CGFloat {
    let navigation = navigationController
    let width = view.bounds.width
    let size = CGSize(width: width, height: UIView.layoutFittingCompressedSize.height)
    let top = navigation?.navigationBar.frame.minY ?? 0
    let bars = (navigation?.navigationBar.sizeThatFits(size).height ?? 0)
      + (navigation?.toolbar.sizeThatFits(size).height ?? 0)
    return ceil(detailsView.compactHeight(for: width)
      + positionLabel.intrinsicContentSize.height + 8 + top + bars)
  }

  init(onDismiss: @escaping () -> Void) {
    self.onDismiss = onDismiss
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemGray6
    view.layer.insertSublayer(gradient, at: 0)

    navigationItem.leftBarButtonItem = expandButton
    if #available(iOS 26, *) {
      subtitleLabel.font = UINavigationBarAppearance().subtitleTextAttributes[.font] as? UIFont
      subtitleLabel.adjustsFontForContentSizeCategory = true
      navigationItem.subtitleView = subtitleLabel
    }
    var badgeStyle: UIButton.Configuration
    if #available(iOS 26, *) {
      badgeStyle = .glass()
    } else {
      badgeStyle = .gray()
    }
    badgeStyle.cornerStyle = .capsule
    badgeStyle.buttonSize = .large
    badgeStyle.contentInsets = NSDirectionalEdgeInsets(top: 12, leading: 12, bottom: 12, trailing: 12)
    badgeStyle.baseForegroundColor = .label
    badgeStyle.titleLineBreakMode = .byClipping
    occurrenceBadge.configuration = badgeStyle
    occurrenceBadge.isUserInteractionEnabled = false
    occurrenceBadge.accessibilityTraits = .staticText
    let occurrenceItem = UIBarButtonItem(customView: occurrenceBadge)
    if #available(iOS 26, *) { occurrenceItem.hidesSharedBackground = true }
    navigationItem.rightBarButtonItem = occurrenceItem
    let previousItem = UIBarButtonItem(customView: previousButton)
    let nextItem = UIBarButtonItem(customView: nextButton)
    if #available(iOS 26, *) {
      previousItem.hidesSharedBackground = true
      nextItem.hidesSharedBackground = true
    }
    toolbarItems = [
      previousItem, .flexibleSpace(),
      actionGroup(),
      .flexibleSpace(), nextItem,
    ]

    positionLabel.font = .preferredFont(forTextStyle: .footnote)
    positionLabel.adjustsFontForContentSizeCategory = true
    positionLabel.textColor = .tertiaryLabel
    positionLabel.textAlignment = .center
    for subview in [detailsView, positionLabel] {
      subview.translatesAutoresizingMaskIntoConstraints = false
      view.addSubview(subview)
    }
    NSLayoutConstraint.activate([
      occurrenceBadge.widthAnchor.constraint(greaterThanOrEqualToConstant: 44),
      occurrenceBadge.heightAnchor.constraint(equalToConstant: 44),
      detailsView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
      detailsView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      detailsView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      detailsView.bottomAnchor.constraint(equalTo: positionLabel.topAnchor),
      positionLabel.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      positionLabel.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -8),
    ])
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    let color = gradientColor.resolvedColor(with: traitCollection)
    let colors = (0...12).map { step in
      let progress = CGFloat(step) / 12
      return color.withAlphaComponent(0.6 * pow(1 - progress, 3)).cgColor
    }
    if gradient.colors as? [CGColor] != colors {
      if view.window != nil, let previous = gradient.presentation()?.colors ?? gradient.colors {
        let animation = CABasicAnimation(keyPath: "colors")
        animation.fromValue = previous
        animation.toValue = colors
        animation.duration = 0.25
        animation.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
        gradient.add(animation, forKey: "colors")
      }
      gradient.colors = colors
    }
    gradient.frame = CGRect(x: 0, y: 0, width: view.bounds.width, height: 280)
    CATransaction.commit()
    // Show the message in the card only when the subtitle doesn't already show all of it.
    detailsView.showsMessage = subtitleIsWholeMessage == false
      || subtitleLabel.intrinsicContentSize.width > subtitleLabel.bounds.width
    let height = compactHeight()
    if preferredContentSize.height != height {
      preferredContentSize.height = height
    }
    updateExpansion()
  }

  func updateExpansion() {
    let expanded = buildError != nil || navigationController?.sheetPresentationController?.selectedDetentIdentifier == .large
    if detailsView.isExpanded != expanded { detailsView.isExpanded = expanded }
    expandButton.image = UIImage(systemName: expanded ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right")
    expandButton.accessibilityLabel = expanded ? "Collapse sheet" : "Expand sheet"
  }

  func append(_ message: String, title: String) -> UUID {
    if let index = reports.firstIndex(where: { $0.message == message && $0.title == title }) {
      reports[index].occurrences += 1
      selectedIndex = index
    } else {
      reports.append(ErrorReport(message: message, title: title))
      selectedIndex = reports.count - 1
    }
    loadViewIfNeeded()
    update()
    return reports[selectedIndex].id
  }

  func showBuildError(_ message: String, title: String) -> UUID {
    let report: ErrorReport
    if var existing = buildError, existing.message == message && existing.title == title {
      existing.occurrences += 1
      report = existing
    } else {
      report = ErrorReport(message: message, title: title)
    }
    buildError = report
    loadViewIfNeeded()
    update()
    return report.id
  }

  /// Returns whether a build error was shown.
  func hideBuildError() -> Bool {
    guard buildError != nil else { return false }
    buildError = nil
    update()
    return true
  }

  func symbolicate(_ id: UUID, result: ErrorSymbolication) {
    if buildError?.id == id {
      buildError?.apply(result)
      return update()
    }
    guard let index = reports.firstIndex(where: { $0.id == id }) else { return }
    reports[index].apply(result)
    if selectedIndex == index { update() }
  }

  func clear() {
    reports.removeAll()
    buildError = nil
    selectedIndex = 0
    detailsView.clear()
  }

  override func viewWillAppear(_ animated: Bool) {
    super.viewWillAppear(animated)
    isPresenting = true
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    isPresenting = false
    update()
  }

  private func update() {
    guard isEmpty == false else { return }
    // Apply queued reports once the initial presentation has finished.
    if isPresenting == true { return }
    let oldHeight = preferredContentSize.height
    UIView.performWithoutAnimation {
      updateContents()
      navigationController?.navigationBar.layoutIfNeeded()
      view.layoutIfNeeded()
    }
    guard let sheet = navigationController?.sheetPresentationController else { return }
    if view.window != nil && navigationController?.transitionCoordinator == nil && oldHeight != preferredContentSize.height {
      sheet.animateChanges { sheet.invalidateDetents() }
    } else {
      sheet.invalidateDetents()
    }
  }

  private func updateContents() {
    let report = shownReport
    gradientColor = report.accentColor
    view.setNeedsLayout()
    navigationItem.title = report.title
    if #available(iOS 26, *) {
      let textColor = report.textColor
      var title = AttributedString(report.title)
      title.foregroundColor = textColor
      navigationItem.attributedTitle = title
      let lines = report.summary.components(separatedBy: .newlines)
      subtitleLabel.text = lines.count == 1 ? lines[0] : lines[0] + "…"
      subtitleLabel.textColor = textColor
      subtitleIsWholeMessage = lines.count == 1
    }
    detailsView.update(report)
    occurrenceBadge.configuration?.title = String(report.occurrences)
    occurrenceBadge.isHidden = report.occurrences == 1
    occurrenceBadge.accessibilityLabel = "Occurred \(report.occurrences) times"
    // A build error closes only when an update builds again, so it offers just Reload and Copy.
    let paging = buildError == nil && reports.count > 1
    navigationItem.leftBarButtonItem = buildError == nil ? expandButton : nil
    if hideButton.isHidden != (buildError != nil) {
      hideButton.isHidden = buildError != nil
      deleteButton.isHidden = buildError != nil
      navigationController?.toolbar.setNeedsLayout()
    }
    positionLabel.text = buildError == nil ? "\(selectedIndex + 1) of \(reports.count)" : nil
    previousButton.isHidden = paging == false
    nextButton.isHidden = paging == false
    previousButton.isEnabled = selectedIndex > 0
    nextButton.isEnabled = selectedIndex < reports.count - 1
  }

  private func button(_ label: String, symbol: String, action: Selector) -> UIBarButtonItem {
    let item = UIBarButtonItem(image: UIImage(systemName: symbol), style: .plain, target: self, action: action)
    item.tintColor = .secondaryLabel
    item.accessibilityLabel = label
    return item
  }

  private func actionGroup() -> UIBarButtonItem {
    // The visible buttons size the group, so hidden ones leave no gap.
    let group = UIView()
    group.translatesAutoresizingMaskIntoConstraints = false
    let glass = UIVisualEffectView()
    if #available(iOS 26, *) {
      glass.effect = UIGlassEffect(style: .regular)
    } else {
      glass.effect = UIBlurEffect(style: .systemThinMaterial)
    }
    glass.layer.cornerRadius = 18
    glass.clipsToBounds = true
    glass.isUserInteractionEnabled = false
    let buttons = UIStackView(arrangedSubviews: [reloadButton, hideButton, deleteButton, copyButton])
    for view in [glass, buttons] {
      view.translatesAutoresizingMaskIntoConstraints = false
      group.addSubview(view)
    }
    NSLayoutConstraint.activate([
      group.heightAnchor.constraint(equalToConstant: 44),
      buttons.topAnchor.constraint(equalTo: group.topAnchor),
      buttons.bottomAnchor.constraint(equalTo: group.bottomAnchor),
      buttons.leadingAnchor.constraint(equalTo: group.leadingAnchor, constant: 8),
      buttons.trailingAnchor.constraint(equalTo: group.trailingAnchor, constant: -8),
      glass.topAnchor.constraint(equalTo: group.topAnchor, constant: 4),
      glass.bottomAnchor.constraint(equalTo: group.bottomAnchor, constant: -4),
      glass.leadingAnchor.constraint(equalTo: group.leadingAnchor),
      glass.trailingAnchor.constraint(equalTo: group.trailingAnchor),
    ])
    let item = UIBarButtonItem(customView: group)
    if #available(iOS 26, *) { item.hidesSharedBackground = true }
    return item
  }

  private func actionButton(_ label: String, symbol: String, action: Selector) -> UIButton {
    var style = UIButton.Configuration.plain()
    style.image = UIImage(systemName: symbol)
    style.preferredSymbolConfigurationForImage = .init(pointSize: 13, weight: .medium)
    style.baseForegroundColor = .secondaryLabel
    let button = UIButton(configuration: style)
    button.accessibilityLabel = label
    button.addTarget(self, action: action, for: .touchUpInside)
    button.widthAnchor.constraint(equalToConstant: 36).isActive = true
    return button
  }

  private func pageButton(_ label: String, symbol: String, action: Selector) -> UIButton {
    var style: UIButton.Configuration
    if #available(iOS 26, *) { style = .glass() } else { style = .gray() }
    style.image = UIImage(systemName: symbol)
    style.preferredSymbolConfigurationForImage = .init(pointSize: 16, weight: .medium)
    style.baseForegroundColor = .secondaryLabel
    style.cornerStyle = .capsule
    style.background.backgroundInsets = NSDirectionalEdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4)
    let button = UIButton(configuration: style)
    button.accessibilityLabel = label
    button.addTarget(self, action: action, for: .touchUpInside)
    NSLayoutConstraint.activate([
      button.widthAnchor.constraint(equalToConstant: 44),
      button.heightAnchor.constraint(equalToConstant: 44),
    ])
    return button
  }

  @objc private func showPrevious() {
    selectedIndex -= 1
    update()
  }

  @objc private func showNext() {
    selectedIndex += 1
    update()
  }

  @objc private func reload() {
    ErrorSheet.shared.onReload?()
  }

  @objc private func dismissErrors() {
    onDismiss()
  }

  @objc private func deleteError() {
    reports.remove(at: selectedIndex)
    if reports.isEmpty == true {
      onDismiss()
    } else {
      selectedIndex = min(selectedIndex, reports.count - 1)
      update()
    }
  }

  @objc private func copyError() {
    UIPasteboard.general.string = shownReport.displayMessage
    copyButton.configuration?.image = UIImage(systemName: "checkmark")
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { [weak self] in
      self?.copyButton.configuration?.image = UIImage(systemName: "doc.on.doc")
    }
  }

  @objc private func toggleSize() {
    guard let sheet = navigationController?.sheetPresentationController else { return }
    sheet.animateChanges {
      sheet.selectedDetentIdentifier = sheet.selectedDetentIdentifier == .large ? compactIdentifier : .large
    }
    updateExpansion()
    UIView.performWithoutAnimation { view.layoutIfNeeded() }
  }
}
#endif
