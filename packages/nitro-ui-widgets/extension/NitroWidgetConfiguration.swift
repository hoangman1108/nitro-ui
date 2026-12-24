public import SwiftUI
public import WidgetKit
public import NitroUIRuntimeCore
internal import NitroUISwiftUI
internal import NitroWidgets
internal import os

public struct NitroWidgetEntry: TimelineEntry {
  public let date: Date
  let content: Content
  /// Opened when the widget is tapped. Without one, a tap opens the app.
  let url: URL?

  enum Content {
    /// A view JavaScript rendered.
    case tree(any HybridSwiftUITreeSpec)
    /// Drawn redacted: while JavaScript isn't ready, and in release builds when rendering failed and no earlier timeline is saved.
    case placeholder((any HybridSwiftUITreeSpec)?)
    /// Debug builds show why rendering failed.
    case error(String)
  }

  init(date: Date, content: Content, url: URL? = nil) {
    self.date = date
    self.content = content
    self.url = url
  }
}

/// Builds the WidgetKit configuration for a widget defined in JavaScript. Generated code calls this.
public enum NitroWidgetConfiguration {
  @MainActor
  public static func make(
    kind: String,
    displayName: String,
    description: String,
    families: [WidgetKit.WidgetFamily],
    background: String? = nil,
    modules: [RuntimeModule]
  ) -> some WidgetConfiguration {
    WidgetHost.shared.configure(modules: modules)
    let color = background.map { Color(nitroColor: $0) } ?? Color(uiColor: .systemBackground)
    return StaticConfiguration(kind: kind, provider: NitroTimelineProvider(kind: kind)) { entry in
      NitroWidgetEntryView(entry: entry, background: color)
    }
    .configurationDisplayName(displayName)
    .description(description)
    .supportedFamilies(families)
  }
}

/// How long JavaScript gets to return a timeline. WidgetKit ends extensions that take too long,
/// and the gallery waits on snapshots while the user browses.
enum TimelineDeadline {
  static let timeline: Duration = .seconds(10)
  static let preview: Duration = .seconds(2)
}

struct NitroTimelineProvider: TimelineProvider {
  let kind: String

  /// WidgetKit asks for placeholders synchronously, on a thread of its choice. JavaScript runs on the main
  /// thread, so other threads get a cached placeholder, or an empty one while the cache fills.
  func placeholder(in context: Context) -> NitroWidgetEntry {
    let widgetContext = WidgetContext(context)
    if Thread.isMainThread {
      let content: NitroWidgetEntry.Content = MainActor.assumeIsolated {
        do {
          return .tree(try loadPlaceholder(kind: kind, context: widgetContext))
        } catch {
          return placeholderFailure(error, kind: kind)
        }
      }
      return NitroWidgetEntry(date: .now, content: content)
    }
    if let tree = PlaceholderCache.shared.tree(kind: kind, family: widgetContext.family) {
      return NitroWidgetEntry(date: .now, content: .tree(tree))
    }
    let kind = kind
    Task { @MainActor in
      _ = renderPlaceholder(kind: kind, context: widgetContext)
    }
    return NitroWidgetEntry(date: .now, content: .placeholder(nil))
  }

  /// The gallery shows snapshots, so give it real data when the timeline is quick, and the placeholder otherwise.
  func getSnapshot(in context: Context, completion: @escaping (NitroWidgetEntry) -> Void) {
    let widgetContext = WidgetContext(context)
    let isPreview = context.isPreview
    let kind = kind
    Task { @MainActor in
      do {
        let timeline = try await loadTimeline(kind: kind, context: widgetContext, deadline: isPreview ? TimelineDeadline.preview : TimelineDeadline.timeline)
        guard let first = timeline.entries.first else {
          throw WidgetRenderError(description: "The \(kind) timeline has no entries.")
        }
        completion(NitroWidgetEntry(first, date: .now))
      } catch {
        if isPreview, let tree = renderPlaceholder(kind: kind, context: widgetContext) {
          widgetLogger.info("Showing the \(kind, privacy: .public) placeholder in the gallery: \(String(describing: error), privacy: .public)")
          completion(NitroWidgetEntry(date: .now, content: .tree(tree)))
          return
        }
        let entries = failureEntries(error, kind: kind, context: widgetContext)
        // A snapshot is one entry, so use the one WidgetKit would show from this timeline now.
        completion(entries.last { $0.date <= .now } ?? entries[0])
      }
    }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<NitroWidgetEntry>) -> Void) {
    let widgetContext = WidgetContext(context)
    let kind = kind
    Task { @MainActor in
      do {
        let timeline = try await loadTimeline(kind: kind, context: widgetContext, deadline: TimelineDeadline.timeline)
        guard !timeline.entries.isEmpty else {
          throw WidgetRenderError(description: "The \(kind) timeline has no entries.")
        }
        let entries = timeline.entries.map { NitroWidgetEntry($0, date: Date(milliseconds: $0.date)) }
        completion(Timeline(entries: entries, policy: TimelineReloadPolicy(timeline)))
        // Later placeholder requests from other threads can then be answered without waiting.
        _ = renderPlaceholder(kind: kind, context: widgetContext)
      } catch {
        let entries = failureEntries(error, kind: kind, context: widgetContext)
        completion(Timeline(entries: entries, policy: .after(.now.addingTimeInterval(15 * 60))))
      }
    }
  }
}

@MainActor
private func loadTimeline(kind: String, context: WidgetContext, deadline: Duration) async throws -> WidgetTimeline {
  return try await withDeadline(deadline, kind: kind) {
    try await WidgetHost.shared.track {
      return try await WidgetProviders.timeline(kind: kind, context: context)
    }
  }
}

/// Renders the placeholder once per kind and family, and caches it for threads that can't wait for JavaScript.
@MainActor
private func renderPlaceholder(kind: String, context: WidgetContext) -> (any HybridSwiftUITreeSpec)? {
  do {
    return try loadPlaceholder(kind: kind, context: context)
  } catch {
    widgetLogger.error("The \(kind, privacy: .public) placeholder failed to render: \(String(describing: error), privacy: .public)")
    return nil
  }
}

@MainActor
private func loadPlaceholder(kind: String, context: WidgetContext) throws -> any HybridSwiftUITreeSpec {
  if let tree = PlaceholderCache.shared.tree(kind: kind, family: context.family) {
    return tree
  }
  try WidgetHost.shared.loadIfNeeded()
  let tree = try WidgetProviders.placeholder(kind: kind, context: context)
  PlaceholderCache.shared.store(tree, kind: kind, family: context.family)
  return tree
}

/// Like `failureEntries(_:kind:context:)` for a placeholder that failed: Debug builds show the error,
/// Release builds show an empty redacted placeholder.
@MainActor
private func placeholderFailure(_ error: any Error, kind: String) -> NitroWidgetEntry.Content {
  widgetLogger.error("The \(kind, privacy: .public) placeholder failed to render: \(String(describing: error), privacy: .public)")
  #if DEBUG
  return .error(String(describing: error))
  #else
  return .placeholder(nil)
  #endif
}

/// What a widget shows when its timeline failed. Never empty. Debug builds show the error on the widget.
/// Release builds log it and keep the last timeline that succeeded, so a short network problem doesn't
/// clear the widget. Without one, they show the redacted placeholder.
@MainActor
private func failureEntries(_ error: any Error, kind: String, context: WidgetContext) -> [NitroWidgetEntry] {
  widgetLogger.error("The \(kind, privacy: .public) widget failed to render: \(String(describing: error), privacy: .public)")
  #if DEBUG
  return [NitroWidgetEntry(date: .now, content: .error(String(describing: error)))]
  #else
  do {
    try WidgetHost.shared.loadIfNeeded()
    let saved = try WidgetProviders.savedEntries(kind: kind, context: context)
    if !saved.isEmpty {
      return saved.map { NitroWidgetEntry($0, date: Date(milliseconds: $0.date)) }
    }
  } catch {
    widgetLogger.error("The saved \(kind, privacy: .public) timeline failed to load: \(String(describing: error), privacy: .public)")
  }
  return [NitroWidgetEntry(date: .now, content: .placeholder(renderPlaceholder(kind: kind, context: context)))]
  #endif
}

/// Returns the operation's result, or throws once the deadline passes. A JavaScript promise can't be
/// cancelled, so the operation may still finish later; its result is then dropped.
@MainActor
private func withDeadline<T>(_ deadline: Duration, kind: String, _ operation: @escaping @MainActor () async throws -> T) async throws -> T {
  try await withCheckedThrowingContinuation { continuation in
    let state = DeadlineState()
    let work = Task { @MainActor in
      do {
        let value = try await operation()
        state.finish { continuation.resume(returning: value) }
      } catch {
        state.finish { continuation.resume(throwing: error) }
      }
    }
    state.timer = Task { @MainActor in
      try? await Task.sleep(for: deadline)
      if Task.isCancelled { return }
      work.cancel()
      state.finish { continuation.resume(throwing: WidgetRenderError(description: "The \(kind) timeline didn't finish within \(deadline).")) }
    }
  }
}

/// Resumes a continuation once, from whichever of the operation and the timer ends first.
private final class DeadlineState: @unchecked Sendable {
  private let lock = NSLock()
  private var finished = false
  private var _timer: Task<Void, Never>?

  var timer: Task<Void, Never>? {
    get { lock.withLock { _timer } }
    set { lock.withLock { _timer = newValue } }
  }

  func finish(_ resume: () -> Void) {
    let first = lock.withLock {
      defer { finished = true }
      return !finished
    }
    guard first else { return }
    timer?.cancel()
    resume()
  }
}

/// Placeholders JavaScript rendered, by kind and family. Read from any thread.
private final class PlaceholderCache: @unchecked Sendable {
  static let shared = PlaceholderCache()

  private struct Key: Hashable {
    let kind: String
    let family: NitroWidgets.WidgetFamily
  }

  private let lock = NSLock()
  private var trees: [Key: any HybridSwiftUITreeSpec] = [:]

  func tree(kind: String, family: NitroWidgets.WidgetFamily) -> (any HybridSwiftUITreeSpec)? {
    lock.withLock { trees[Key(kind: kind, family: family)] }
  }

  func store(_ tree: any HybridSwiftUITreeSpec, kind: String, family: NitroWidgets.WidgetFamily) {
    lock.withLock { trees[Key(kind: kind, family: family)] = tree }
  }
}

struct WidgetRenderError: Error, CustomStringConvertible {
  let description: String
}

extension NitroWidgetEntry {
  init(_ entry: WidgetTimelineEntry, date: Date) {
    let url = entry.url.flatMap { URL(string: $0) }
    if let text = entry.url, url == nil {
      widgetLogger.error("Ignoring the entry URL \(text, privacy: .public), which is not a valid URL.")
    }
    self.init(date: date, content: .tree(entry.view), url: url)
  }
}

extension Date {
  init(milliseconds: Double) {
    self.init(timeIntervalSince1970: milliseconds / 1000)
  }
}

extension TimelineReloadPolicy {
  init(_ timeline: WidgetTimeline) {
    switch timeline.reloadPolicy {
    case .never:
      self = .never
    case .after:
      if let reloadDate = timeline.reloadDate, reloadDate.isFinite {
        self = .after(Date(milliseconds: reloadDate))
      } else {
        self = .atEnd
      }
    case .atend:
      self = .atEnd
    }
  }
}

extension WidgetContext {
  init(_ context: TimelineProviderContext) {
    self.init(
      family: NitroWidgets.WidgetFamily(context.family),
      size: WidgetSize(width: context.displaySize.width, height: context.displaySize.height),
      isPreview: context.isPreview
    )
  }
}

struct NitroWidgetEntryView: View {
  let entry: NitroWidgetEntry
  let background: Color
  @Environment(\.widgetFamily) private var family

  var body: some View {
    Group {
      switch entry.content {
      case .tree(let tree):
        SwiftUITreeView(tree: tree)
      case .placeholder(let tree):
        Group {
          if let tree {
            SwiftUITreeView(tree: tree)
          } else {
            Color.clear
          }
        }
        .redacted(reason: .placeholder)
      case .error(let message):
        Text(message)
          .font(.system(size: 9, design: .monospaced))
          .foregroundStyle(.red)
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      }
    }
    .widgetURL(entry.url)
    .widgetBackground(background, family: family)
  }
}

extension WidgetKit.WidgetFamily {
  var isAccessory: Bool {
    switch self {
    case .accessoryCircular, .accessoryRectangular, .accessoryInline: return true
    default: return false
    }
  }
}

extension View {
  @ViewBuilder
  func widgetBackground(_ color: Color, family: WidgetKit.WidgetFamily) -> some View {
    if #available(iOS 17.0, *) {
      self.containerBackground(color, for: .widget)
    } else if family.isAccessory {
      // Lock Screen widgets have no background or margins.
      self
    } else {
      // iOS 16 adds no margins, and a background only covers the view it is applied to.
      self
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding()
        .background(color)
    }
  }
}
