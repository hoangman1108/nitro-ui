import Foundation
import NitroUIRuntime

/// Loads Debug scripts into local files so Hermes can map them without a JS string copy.
///
/// It keeps the last bundle each server sent. A cold start asks the server for the version of each file. It runs the
/// stored bundle without downloading when every file is current, downloads only the files that changed otherwise,
/// and runs the stored bundle as an offline bundle when the server doesn't answer.
public enum DevBundleLoader {
  private static let store: BundleStore = {
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    // Bundles saved before the store existed have no versions to check against the server.
    try? FileManager.default.removeItem(at: caches.appendingPathComponent("NitroUIDev/Bundles", isDirectory: true))
    let store = BundleStore(root: caches.appendingPathComponent("NitroUIDev/Store", isDirectory: true))
    // No runtime maps staged files yet, so downloads an earlier load never stored can go.
    store.removeStagingFolders()
    return store
  }()

  /// The manifest never waits for a build, so a healthy server answers in milliseconds. Refused connections fail
  /// at once; this bounds addresses that drop packets, such as a LAN IP that changed.
  private static let manifestTimeout: TimeInterval = 2

  private struct Manifest: Decodable {
    let versions: [String: String]
  }

  /// Every server's stored bundle, newest first.
  static func storedBundles() -> [StoredBundle] {
    store.all()
  }

  public static func load(from serverURL: String) async throws -> DevBundleLoad {
    guard let server = URL(string: serverURL),
          (server.scheme == "http" || server.scheme == "https"), server.host != nil else {
      throw URLError(.badURL)
    }
    let stored = store.current(for: serverURL)
    let versions: [String: String]
    do {
      versions = try await currentVersions(on: server, stored: stored)
    } catch {
      return try openOffline(stored, after: error)
    }
    let unchanged = DevBundleFile.allCases.filter { file in
      versions[file.rawValue] != nil && versions[file.rawValue] == stored?.versions[file.rawValue]
    }
    if let stored, unchanged.count == DevBundleFile.allCases.count {
      return .ready(client: stored.file(.client), app: stored.file(.app), origin: .stored(stored))
    }
    // The server answered, so a failed download is reported instead of running the stored bundle.
    return try await download(from: server, reusing: unchanged, of: stored)
  }

  /// Stores downloaded files after Hermes has run the app successfully. A stored bundle that ran is marked as
  /// running on this build, so it can run offline after a native rebuild.
  public static func save(_ load: DevBundleLoad, from serverURL: String) async throws {
    guard case .ready(_, _, let origin) = load else { return }
    switch origin {
    case .stored(let stored):
      try store.markRunsOnThisBuild(stored)
    case .offline:
      break
    case .downloaded(let download):
      // An older dev server sends no versions, so its bundle isn't stored.
      guard let bundleID = load.bundleID,
            DevBundleFile.allCases.allSatisfy({ download.versions[$0.rawValue] != nil }) else { return }
      try await Task.detached {
        try store.install(download.staging, as: bundleID, from: serverURL, versions: download.versions, linking: download.reused)
      }.value
    }
  }

  /// The version of each file the server would send now. A 304 means every stored file is current. A file left out
  /// has an unknown version, as on an older dev server.
  private static func currentVersions(on server: URL, stored: StoredBundle?) async throws -> [String: String] {
    let url = server.appendingPathComponent("manifest").appending(queryItems: [URLQueryItem(name: "platform", value: "ios")])
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: manifestTimeout)
    if let stored { request.setValue("\"\(stored.id)\"", forHTTPHeaderField: "If-None-Match") }
    let data: Data
    let response: URLResponse
    do {
      (data, response) = try await URLSession.shared.data(for: request)
    } catch let error where isUnreachable(error) == false && Task.isCancelled == false {
      // The download reports any other failure. A cancelled load stops here instead.
      return [:]
    }
    switch (response as? HTTPURLResponse)?.statusCode {
    case 304:
      return stored?.versions ?? [:]
    case 200:
      guard let manifest = try? JSONDecoder().decode(Manifest.self, from: data) else { return [:] }
      return manifest.versions
    default:
      // An older dev server answers 404.
      return [:]
    }
  }

  private static func download(
    from server: URL, reusing unchanged: [DevBundleFile], of stored: StoredBundle?
  ) async throws -> DevBundleLoad {
    let staging = try store.makeStagingFolder()
    var reused: [DevBundleFile: URL] = [:]
    if let stored {
      for file in unchanged { reused[file] = stored.file(file) }
    }
    let missing = DevBundleFile.allCases.filter { reused[$0] == nil }
    // The files download at once.
    let responses = try await withThrowingTaskGroup(of: (DevBundleFile, HTTPURLResponse).self) { group in
      for file in missing {
        group.addTask { (file, try await fetch(file, from: server, to: staging.appendingPathComponent(file.rawValue))) }
      }
      return try await group.reduce(into: [DevBundleFile: HTTPURLResponse]()) { responses, response in
        responses[response.0] = response.1
      }
    }
    func location(of file: DevBundleFile) -> URL { reused[file] ?? staging.appendingPathComponent(file.rawValue) }

    if let client = responses[.client], client.statusCode != 200 { throw URLError(.badServerResponse) }
    // The dev server answers a failed build with HTTP 500 and a JSON description.
    if let app = responses[.app], app.statusCode == 500 {
      let error = try JSONDecoder().decode(DevServerBuildError.self, from: Data(contentsOf: location(of: .app)))
      return .buildError(client: location(of: .client), title: error.title, message: error.message)
    }
    if let app = responses[.app], app.statusCode != 200 { throw URLError(.badServerResponse) }

    var versions: [String: String] = [:]
    for file in reused.keys { versions[file.rawValue] = stored?.versions[file.rawValue] }
    for (file, response) in responses { versions[file.rawValue] = version(of: response) }
    let download = DevBundleDownload(
      staging: staging, versions: versions,
      reused: Dictionary(uniqueKeysWithValues: reused.map { file, url in (file.rawValue, url) })
    )
    return .ready(client: location(of: .client), app: location(of: .app), origin: .downloaded(download))
  }

  /// Runs the stored bundle when the server can't be reached and the bundle runs on this build.
  private static func openOffline(_ stored: StoredBundle?, after error: any Error) throws -> DevBundleLoad {
    guard Task.isCancelled == false, isUnreachable(error), let stored, stored.runsOnThisBuild else { throw error }
    return .ready(client: stored.file(.client), app: stored.file(.app), origin: .offline(stored))
  }

  private static func isUnreachable(_ error: any Error) -> Bool {
    guard let error = error as? URLError else { return false }
    return [.timedOut, .cannotFindHost, .cannotConnectToHost, .networkConnectionLost, .notConnectedToInternet, .dnsLookupFailed]
      .contains(error.code)
  }

  private static func fetch(_ file: DevBundleFile, from server: URL, to destination: URL) async throws -> HTTPURLResponse {
    var url = server.appendingPathComponent(file.rawValue)
    // The app bundle can wait for a build, while the client is ready at once.
    let timeout: TimeInterval
    switch file {
    case .client:
      timeout = 8
    case .app:
      url.append(queryItems: [URLQueryItem(name: "platform", value: "ios")])
      timeout = 60
    }
    let request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    let (temporary, response) = try await URLSession.shared.download(for: request)
    defer { try? FileManager.default.removeItem(at: temporary) }
    try Task.checkCancellation()
    guard let response = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
    try FileManager.default.moveItem(at: temporary, to: destination)
    return response
  }

  /// The file's version is its ETag, without quotes.
  private static func version(of response: HTTPURLResponse) -> String? {
    guard var tag = response.value(forHTTPHeaderField: "ETag") else { return nil }
    if tag.hasPrefix("W/") { tag.removeFirst(2) }
    return tag.trimmingCharacters(in: CharacterSet(charactersIn: "\""))
  }
}
