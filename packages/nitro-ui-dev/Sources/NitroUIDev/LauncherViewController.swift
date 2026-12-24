#if DEBUG
import NitroUIRuntime
import UIKit

final class LauncherViewController: UITableViewController {
  private let bundles: [StoredBundle]
  private let onOpen: (String, String?) -> Void
  private let browser = DevServerBrowser()
  private var servers: [DevServerBrowser.Server] = []
  private var reconnect: (name: String, url: String)?

  init(bundles: [StoredBundle], reconnect: (name: String, url: String)?, onClose: (() -> Void)?, onOpen: @escaping (String, String?) -> Void) {
    self.bundles = bundles
    self.reconnect = reconnect
    self.onOpen = onOpen
    super.init(style: .insetGrouped)
    title = "Dev Servers"
    if let onClose {
      navigationItem.rightBarButtonItem = UIBarButtonItem(systemItem: .close, primaryAction: UIAction { _ in onClose() })
    }
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  override func viewDidLoad() {
    super.viewDidLoad()
    tableView.register(UITableViewCell.self, forCellReuseIdentifier: "bundle")
    browser.onChange = { [weak self] servers in
      guard let self else { return }
      self.servers = servers
      self.tableView.reloadData()
      if let reconnect = self.reconnect,
         let server = servers.first(where: { $0.name == reconnect.name && $0.url != reconnect.url }) {
        self.reconnect = nil
        self.onOpen(server.url, server.name)
      }
    }
    browser.start()
  }

  func stopBrowsing() {
    browser.stop()
  }

  override func numberOfSections(in tableView: UITableView) -> Int {
    2
  }

  override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
    section == 0 ? servers.count : bundles.count
  }

  override func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? {
    section == 0 ? "Nearby" : "Recent"
  }

  override func tableView(_ tableView: UITableView, titleForFooterInSection section: Int) -> String? {
    section == 0 && servers.isEmpty ? "No dev servers found. Check the server and Local Network access." : nil
  }

  override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
    var content = UIListContentConfiguration.subtitleCell()
    if indexPath.section == 0 {
      let server = servers[indexPath.row]
      content.text = server.name
      content.secondaryText = server.url
    } else {
      let saved = bundles[indexPath.row]
      let age = RelativeDateTimeFormatter().localizedString(for: saved.createdAt, relativeTo: Date())
      let bytes = (try? saved.file("app.js").resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
      let size = ByteCountFormatter.string(fromByteCount: Int64(bytes), countStyle: .file)
      content.text = saved.source
      content.secondaryText = "Saved \(age) · \(size)"
    }
    content.secondaryTextProperties.color = .secondaryLabel
    let cell = tableView.dequeueReusableCell(withIdentifier: "bundle", for: indexPath)
    cell.contentConfiguration = content
    cell.accessoryType = .disclosureIndicator
    return cell
  }

  override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
    if indexPath.section == 0 {
      let server = servers[indexPath.row]
      onOpen(server.url, server.name)
    } else {
      let url = bundles[indexPath.row].source
      onOpen(url, servers.first(where: { $0.url == url })?.name)
    }
  }
}
#endif
