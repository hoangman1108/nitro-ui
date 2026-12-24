package import Foundation
package import WidgetKit
internal import NitroModules

final class HybridWidgets: HybridWidgetsSpec {
  static func reloadTimelines(kind: String) throws {
    WidgetCenter.shared.reloadTimelines(ofKind: kind)
  }

  static func reloadAllTimelines() throws {
    WidgetCenter.shared.reloadAllTimelines()
  }

  static func saveTimeline(kind: String, family: WidgetFamily, json: String) throws {
    try SavedTimelines.save(json, kind: kind, family: family)
  }

  static func getSavedTimeline(kind: String, family: WidgetFamily) throws -> String? {
    return try SavedTimelines.read(kind: kind, family: family)
  }

  static func getAppGroup() throws -> String? {
    return AppGroup.identifier
  }

  static func setData(kind: String, json: String) throws {
    try AppGroup.defaults().set(json, forKey: AppGroup.dataKey(kind))
    WidgetCenter.shared.reloadTimelines(ofKind: kind)
  }

  static func getData(kind: String) throws -> String? {
    return try AppGroup.defaults().string(forKey: AppGroup.dataKey(kind))
  }

  static func removeData(kind: String) throws {
    try AppGroup.defaults().removeObject(forKey: AppGroup.dataKey(kind))
    WidgetCenter.shared.reloadTimelines(ofKind: kind)
  }

  static func getPlacedWidgets() throws -> any Promise<[PlacedWidget]> {
    let promise: any Promise<[PlacedWidget]> = .pending()
    WidgetCenter.shared.getCurrentConfigurations { result in
      switch result {
      case .success(let configurations):
        promise.resolve(result: configurations.map { PlacedWidget(kind: $0.kind, family: WidgetFamily($0.family)) })
      case .failure(let error):
        promise.reject(error: error)
      }
    }
    return promise
  }
}

/// The App Group the app and its widget extension share. `nitro-ui prepare` writes its identifier
/// into both Info.plist files as `NitroUIAppGroup`.
package enum AppGroup {
  package static let identifier: String? = {
    guard let value = Bundle.main.object(forInfoDictionaryKey: "NitroUIAppGroup") as? String else { return nil }
    // An unset build setting expands to an empty string.
    return value.isEmpty ? nil : value
  }()

  package static func defaults() throws -> UserDefaults {
    guard let identifier else {
      throw AppGroupError(description: "Widget data needs an App Group. Set ios.appGroup in app.json, then run nitro-ui prepare and rebuild.")
    }
    // UserDefaults(suiteName:) returns a non-nil detached store without the entitlement, so check the container too.
    _ = try containerURL()
    guard let defaults = UserDefaults(suiteName: identifier) else {
      throw AppGroupError(description: "Could not open the App Group \(identifier). Check that both the app and the widget extension have the App Groups capability.")
    }
    return defaults
  }

  package static func containerURL() throws -> URL {
    guard let identifier else {
      throw AppGroupError(description: "Widget files need an App Group. Set ios.appGroup in app.json, then run nitro-ui prepare and rebuild.")
    }
    guard let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: identifier) else {
      throw AppGroupError(description: "Could not open the App Group container \(identifier). Check that both the app and the widget extension have the App Groups capability.")
    }
    return url
  }

  static func dataKey(_ kind: String) -> String {
    return "nitro-ui.widgets.data.\(kind)"
  }
}

package struct AppGroupError: Error, CustomStringConvertible {
  package let description: String
}

extension WidgetFamily {
  /// Maps WidgetKit's family. Shared by the app, which reads placed widgets, and the extension.
  package init(_ family: WidgetKit.WidgetFamily) {
    switch family {
    case .systemSmall: self = .small
    case .systemMedium: self = .medium
    case .systemLarge: self = .large
    case .systemExtraLarge: self = .extralarge
    case .accessoryCircular: self = .accessorycircular
    case .accessoryRectangular: self = .accessoryrectangular
    case .accessoryInline: self = .accessoryinline
    @unknown default: self = .small
    }
  }
}
