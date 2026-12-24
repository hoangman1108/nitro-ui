#if DEBUG
import UIKit

final class ErrorDetailsView: UIScrollView {
  private let card = ErrorSourceCard()
  private lazy var stackSection = ErrorStackView(scrollView: self)

  var showsMessage: Bool {
    get { card.showsMessage }
    set { card.showsMessage = newValue }
  }

  var isExpanded = false {
    didSet {
      let expanded = isExpanded
      isScrollEnabled = expanded
      if expanded {
        stackSection.isHidden = false
      } else {
        setContentOffset(.zero, animated: false)
      }
      UIView.animate(withDuration: 0.18, delay: 0, options: [.beginFromCurrentState, .curveEaseInOut]) {
        self.stackSection.alpha = expanded ? 1 : 0
      } completion: { finished in
        guard finished, self.isExpanded == expanded else { return }
        self.stackSection.isHidden = expanded == false
      }
    }
  }

  init() {
    super.init(frame: .zero)
    clipsToBounds = false
    isScrollEnabled = false
    if #available(iOS 26, *) {
      topEdgeEffect.isHidden = true
      bottomEdgeEffect.isHidden = true
    }
    contentInsetAdjustmentBehavior = .never
    alwaysBounceVertical = false
    stackSection.isHidden = true
    stackSection.alpha = 0
    let content = UIStackView(arrangedSubviews: [card, stackSection])
    content.axis = .vertical
    content.spacing = 24
    content.translatesAutoresizingMaskIntoConstraints = false
    addSubview(content)
    NSLayoutConstraint.activate([
      content.topAnchor.constraint(equalTo: contentLayoutGuide.topAnchor, constant: 16),
      content.leadingAnchor.constraint(equalTo: contentLayoutGuide.leadingAnchor, constant: 20),
      content.trailingAnchor.constraint(equalTo: contentLayoutGuide.trailingAnchor, constant: -20),
      content.bottomAnchor.constraint(equalTo: contentLayoutGuide.bottomAnchor, constant: -20),
      content.widthAnchor.constraint(equalTo: frameLayoutGuide.widthAnchor, constant: -40),
    ])
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  func update(_ report: ErrorReport) {
    card.update(report)
    stackSection.update(report.frames)
    setContentOffset(.zero, animated: false)
  }

  func clear() {
    card.clear()
    stackSection.update([])
  }

  func compactHeight(for width: CGFloat) -> CGFloat {
    let size = card.systemLayoutSizeFitting(
      CGSize(width: max(0, width - 40), height: UIView.layoutFittingCompressedSize.height),
      withHorizontalFittingPriority: .required,
      verticalFittingPriority: .fittingSizeLevel
    )
    return ceil(size.height) + 36
  }
}
#endif
