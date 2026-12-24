internal import class CallstackPerformanceAnalytics.ThreadBenchmark
internal import Foundation
internal import NitroModules
internal import UIKit

/// Drives a mounted Nitro view on the iOS main thread, like `BenchmarkInteraction.kt` does on Android.
final class HybridBenchmarkInteraction: HybridBenchmarkInteractionSpec {
  static func drive(action: String) throws -> any Promise<InteractionReading> {
    guard action == "self-sizing-input" else { throw RuntimeError("Unknown interaction") }
    let promise: any Promise<InteractionReading> = .pending()
    let typing = try SelfSizingTyping(name: action) { result in
      switch result {
      case .success(let reading): promise.resolve(result: reading)
      case .failure(let error): promise.reject(error: error)
      }
    }
    try typing.start()
    return promise
  }
}

/// Types into the mounted TextInput, one character per frame, like `textEdits(selfSizing = true)` on Android.
///
/// Each edit is made in a display link callback. That is inside UIKit's update sequence, so the commit of the same
/// sequence draws the edit with no turn of the run loop in between. Only a layout pass that runs inside the edit or in
/// that commit's layout phase resizes the input in the frame that draws the text. Android posts its edits between two
/// frames instead, because that is where an edit's layout pass can still reach the frame there.
///
/// The window opens with the first edit and closes in the callback after the last one, so it covers every edit and
/// the commit that draws it.
private final class SelfSizingTyping: NSObject {
  private enum Phase {
    case settling(frames: Int)
    case typing(ThreadBenchmark)
    case finished
  }

  private static let input = Array("sphinxofblackquartzjudgemyvow")

  private let name: String
  private let editor: UITextField
  private let emptyWidth: CGFloat
  private let probe = DrawProbe(frame: CGRect(x: 0, y: 0, width: 1, height: 1))
  private let finish: (Result<InteractionReading, any Error>) -> Void
  private var link: CADisplayLink?
  private var deadline: CFTimeInterval = 0
  private var keyboardObservers: [any NSObjectProtocol] = []
  private var isKeyboardMoving = false
  private var phase = Phase.settling(frames: 0)
  private var delivered = 0
  // The editor's width when the last edit reached it.
  private var widthBeforeEdit: CGFloat
  // The text length of the last frame that drew.
  private var drawnLength = 0
  private var editFrames = 0
  private var lateFrames = 0

  init(name: String, finish: @escaping (Result<InteractionReading, any Error>) -> Void) throws {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let keyWindows = scenes.flatMap(\.windows).filter(\.isKeyWindow)
    guard keyWindows.count == 1, let root = keyWindows.first else { throw RuntimeError("Expected one key window") }
    let editors = root.descendants.compactMap { $0 as? UITextField }
    guard editors.count == 1, let editor = editors.first else { throw RuntimeError("Expected one mounted TextInput") }
    self.name = name
    self.editor = editor
    self.finish = finish
    emptyWidth = editor.bounds.width
    widthBeforeEdit = emptyWidth
    super.init()
    probe.isOpaque = false
    probe.isUserInteractionEnabled = false
    probe.onDraw = { [weak self] in self?.recordFrame() }
    root.addSubview(probe)
  }

  func start() throws {
    let center = NotificationCenter.default
    let willShow = center.addObserver(forName: UIResponder.keyboardWillShowNotification, object: nil, queue: nil) { [weak self] _ in
      self?.isKeyboardMoving = true
    }
    let didShow = center.addObserver(forName: UIResponder.keyboardDidShowNotification, object: nil, queue: nil) { [weak self] _ in
      self?.isKeyboardMoving = false
    }
    keyboardObservers = [willShow, didShow]
    guard editor.becomeFirstResponder() else {
      stop()
      throw RuntimeError("The mounted TextInput could not take focus")
    }
    deadline = CACurrentMediaTime() + 8
    let link = CADisplayLink(target: self, selector: #selector(nextFrame))
    link.add(to: .main, forMode: .common)
    self.link = link
  }

  @objc private func nextFrame(_ link: CADisplayLink) {
    if CACurrentMediaTime() > deadline {
      fail(RuntimeError("Timed out waiting for the interaction"))
      return
    }
    switch phase {
    case .settling(let frames):
      // Focus can bring up the keyboard. Its animation and the layout that follows it stay out of the window.
      if frames < 1 || isKeyboardMoving {
        phase = .settling(frames: frames + 1)
        return
      }
      do {
        phase = .typing(try ThreadBenchmark(name: name))
      } catch {
        fail(error)
        return
      }
      deliverEdit()
    case .typing(let window):
      if delivered < Self.input.count {
        deliverEdit()
      } else {
        // The commit after the last callback drew the last edit.
        complete(window)
      }
    case .finished:
      break
    }
  }

  private func deliverEdit() {
    widthBeforeEdit = editor.bounds.width
    let character = Self.input[delivered]
    delivered += 1
    // The keyboard inserts a typed character through the same UIKeyInput method.
    editor.insertText(String(character))
    probe.setNeedsDisplay()
  }

  /// Runs in the display phase of the commit that draws the frame, after its layout phase.
  private func recordFrame() {
    let length = editor.text?.count ?? 0
    guard length > drawnLength else { return }
    drawnLength = length
    editFrames += 1
    // The frame shows new text in an editor that has not grown since the edit reached it.
    if editor.bounds.width <= widthBeforeEdit { lateFrames += 1 }
  }

  private func complete(_ window: ThreadBenchmark) {
    do {
      let result = try window.end()
      stop()
      let expected = String(Self.input)
      guard editor.text == expected else { throw RuntimeError("The native editor did not apply every edit") }
      guard drawnLength == expected.count else { throw RuntimeError("No frame drew the last edit") }
      guard editor.bounds.width > emptyWidth else { throw RuntimeError("The native editor did not grow with its text") }
      let measured = InteractionWindow(
        name: result.name, threadId: Double(result.threadId), elapsedMs: result.elapsedMs,
        threadCpuMs: result.threadCpuMs, countersAvailable: result.countersAvailable,
        counterErrno: Double(result.counterErrno))
      let reading = InteractionReading(window: measured, editFrames: Double(editFrames), lateFrames: Double(lateFrames))
      finish(.success(reading))
    } catch {
      fail(error)
    }
  }

  private func fail(_ error: any Error) {
    stop()
    finish(.failure(error))
  }

  private func stop() {
    phase = .finished
    link?.invalidate()
    link = nil
    for observer in keyboardObservers { NotificationCenter.default.removeObserver(observer) }
    keyboardObservers = []
    probe.removeFromSuperview()
  }
}

/// A view whose only job is to be drawn: `draw(_:)` runs in the display phase of the commit, after its layout phase.
private final class DrawProbe: UIView {
  var onDraw: (() -> Void)?

  override func draw(_ rect: CGRect) {
    onDraw?()
  }
}

private extension UIView {
  var descendants: [UIView] {
    return [self] + subviews.flatMap(\.descendants)
  }
}
