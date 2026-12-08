#if DEBUG
import UIKit

final class DevMenuViewController: UIViewController {
  private let serverURL: String
  private let fromCache: Bool
  private let onReload: () -> Void
  private let onSwitchServer: () -> Void
  private let isPerformanceMonitorOn: Bool
  private let onTogglePerformanceMonitor: () -> Void
  private let onClose: () -> Void
  private let connectionRow: DevMenuRowView
  var isConnected: Bool {
    didSet { updateConnection() }
  }

  init(serverURL: String, fromCache: Bool, isConnected: Bool, onReload: @escaping () -> Void,
       onSwitchServer: @escaping () -> Void, isPerformanceMonitorOn: Bool,
       onTogglePerformanceMonitor: @escaping () -> Void, onClose: @escaping () -> Void) {
    self.serverURL = serverURL
    self.fromCache = fromCache
    self.isConnected = isConnected
    self.onReload = onReload
    self.onSwitchServer = onSwitchServer
    self.isPerformanceMonitorOn = isPerformanceMonitorOn
    self.onTogglePerformanceMonitor = onTogglePerformanceMonitor
    self.onClose = onClose
    connectionRow = DevMenuRowView(title: serverURL, symbol: "wifi")
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground
    let header = DevMenuHeaderView(onClose: onClose)
    updateConnection()

    let reload = DevMenuRowView(title: "Reload", symbol: "arrow.clockwise", onPress: onReload)
    let home = DevMenuRowView(title: "Go home", symbol: "house", onPress: onSwitchServer)
    let actions = UIStackView(arrangedSubviews: [reload, home])
    actions.spacing = 12
    actions.distribution = .fillEqually

    let performance = DevMenuRowView(
      title: isPerformanceMonitorOn ? "Hide performance monitor" : "Show performance monitor",
      subtitle: "Frame rate and memory", symbol: "speedometer", onPress: onTogglePerformanceMonitor
    )
    let copy = DevMenuRowView(title: "Copy server URL", symbol: "doc.on.doc", onPress: { [serverURL] in
      UIPasteboard.general.string = serverURL
    })
    let footer = UILabel()
    footer.text = "Press M in the terminal or ⌘M here to toggle this menu."
    footer.font = .preferredFont(forTextStyle: .footnote)
    footer.adjustsFontForContentSizeCategory = true
    footer.textColor = .secondaryLabel
    footer.textAlignment = .center
    footer.numberOfLines = 0

    let content = UIStackView(arrangedSubviews: [header, connectionRow, actions, performance, copy, footer])
    content.axis = .vertical
    content.spacing = 12
    content.setCustomSpacing(24, after: header)
    content.setCustomSpacing(24, after: actions)
    content.isLayoutMarginsRelativeArrangement = true
    content.directionalLayoutMargins = .init(top: 24, leading: 20, bottom: 24, trailing: 20)
    content.translatesAutoresizingMaskIntoConstraints = false

    let scroll = UIScrollView()
    scroll.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(scroll)
    scroll.addSubview(content)
    NSLayoutConstraint.activate([
      scroll.topAnchor.constraint(equalTo: view.topAnchor),
      scroll.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      scroll.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      scroll.bottomAnchor.constraint(equalTo: view.bottomAnchor),
      content.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor),
      content.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor),
      content.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor),
      content.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor),
      content.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor),
    ])
  }

  private func updateConnection() {
    connectionRow.configure(
      title: serverURL,
      subtitle: isConnected ? "Connected" : fromCache ? "Cached bundle · Offline" : "Bundler disconnected",
      symbol: isConnected ? "wifi" : "wifi.slash",
      iconColor: isConnected ? .systemGreen : DevMenuStyle.iconColor
    )
  }
}
#endif
