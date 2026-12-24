internal import NitroModules

final class HybridFonts: HybridFontsSpec {
  static func hasFont(name: String) throws -> Bool {
    return AssetFonts.hasFont(name: name)
  }

  static func expectFont(name: String) throws {
    AssetFonts.expectFont(name: name)
  }

  static func rejectFont(name: String, reason: String) throws {
    AssetFonts.rejectFont(name: name, reason: reason)
  }

  static func registerFont(name: String, data: ArrayBuffer) throws {
    try AssetFonts.registerFont(name: name, data: data.toData(copyIfNeeded: true))
  }
}
