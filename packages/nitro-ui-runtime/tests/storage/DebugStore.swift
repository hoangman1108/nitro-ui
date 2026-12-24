import Foundation

@main
struct DebugStoreTests {
  static func main() throws {
    let files = FileManager.default
    let root = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? files.removeItem(at: root) }
    let store = BundleStore(root: root)
    let server = "http://localhost:8081"
    for id in ["one", "two", "three", "three"] {
      let staging = try store.makeStagingFolder()
      let file = staging.appendingPathComponent("app.js")
      let data = Data(id.utf8)
      try data.write(to: file)
      let old = store.current(for: server)
      var reused: [String: URL] = [:]
      if let old {
        reused["client.js"] = old.file("client.js")
      } else {
        let client = staging.appendingPathComponent("client.js")
        try data.write(to: client)
      }
      try store.install(staging, as: id, from: server, versions: ["app.js": id, "client.js": "one"], linking: reused)
      let restored = BundleStore(root: root)
      guard let bundle = restored.current(for: server) else { fatalError("Missing bundle") }
      precondition(bundle.runsOnThisBuild && bundle.id == id)
      let script = bundle.file("client.js")
      let client = try String(contentsOf: script, encoding: .utf8)
      precondition(client == "one")
      let folder = bundle.directory.deletingLastPathComponent()
      if id == "three" {
        let first = folder.appendingPathComponent("one")
        let previous = folder.appendingPathComponent("two")
        precondition(!files.fileExists(atPath: first.path))
        precondition(files.fileExists(atPath: previous.path))
      }
    }
    precondition(store.current(for: "http://localhost:8082") == nil)
    let abandoned = try store.makeStagingFolder()
    store.removeStagingFolders()
    precondition(!files.fileExists(atPath: abandoned.path))
  }
}
