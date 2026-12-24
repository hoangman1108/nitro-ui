import Foundation

/// The last timeline of each widget kind and family, as JSON that JavaScript writes and reads.
/// iOS may delete caches, and a widget without a saved timeline shows its placeholder.
enum SavedTimelines {
  static func save(_ json: String, kind: String, family: WidgetFamily) throws {
    let url = try url(kind: kind, family: family)
    try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    try Data(json.utf8).write(to: url, options: .atomic)
  }

  static func read(kind: String, family: WidgetFamily) throws -> String? {
    let url = try url(kind: kind, family: family)
    guard FileManager.default.fileExists(atPath: url.path) else { return nil }
    return try String(contentsOf: url, encoding: .utf8)
  }

  private static func url(kind: String, family: WidgetFamily) throws -> URL {
    let caches = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    return caches.appendingPathComponent("NitroWidgets", isDirectory: true).appendingPathComponent("\(kind)-\(family.rawValue).json")
  }
}
