internal import Foundation
internal import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
internal import UIKit

final class HybridTextInput<InputView: UIView & NativeTextInput>: HybridTextInputSpec {
  typealias AllowedChildrenType = Never

  let view: InputView
  let layoutNode: LayoutNode
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []
  let multiline: Bool

  private var pendingText: String?
  private var compositionStartText: String?
  private var beforeTextChange: (any Callback<TextInputEdit, String>)?
  private var isApplyingText = false
  private var lastChange: TextInputChange
  private var listeners: [UUID: any Callback<TextInputChange, Void>] = [:]
  private var layoutListeners: [UUID: any Callback<(), Void>] = [:]
  private var selectionListeners: [UUID: any Callback<TextInputChange, Void>] = [:]

  init(view: InputView, multiline: Bool) throws {
    self.view = view
    self.multiline = multiline
    layoutNode = view.makeMeasuredLayoutNode()
    lastChange = Self.getChange(for: view)
    try super.init()
    view.font = .systemFont(ofSize: 17)
    view.backgroundColor = .clear
    view.onBeforeTextChange = { [weak self] range, replacement in
      return self?.shouldChangeText(in: range, replacement: replacement) ?? true
    }
    view.observeChanges { [weak self] in self?.didChange() }
  }

  var text: String {
    return view.inputText
  }

  var selectedTextRange: TextRange? {
    return view.textRangeOffsets(view.selectedTextRange)
  }

  var markedTextRange: TextRange? {
    return view.textRangeOffsets(view.markedTextRange)
  }

  var placeholder: String? {
    get { return view.placeholder }
    set {
      guard view.placeholder != newValue else { return }
      view.placeholder = newValue
      contentSizeChanged()
    }
  }

  var isFocused: Bool {
    return view.isFirstResponder
  }

  func setText(text: String) throws {
    if self.text == text {
      pendingText = nil
      return
    }
    if view.markedTextRange != nil {
      pendingText = text
      return
    }
    pendingText = nil
    compositionStartText = nil
    replaceText(text: text)
    lastChange = Self.getChange(for: view)
    contentSizeChanged()
  }

  func setOnBeforeTextChange(callback: (any Callback<TextInputEdit, String>)?) throws {
    beforeTextChange = callback
  }

  private func replaceText(text: String, caretOffset: Int? = nil) {
    isApplyingText = true
    defer { isApplyingText = false }

    let selection = view.selectedTextRange
    let startOffset = caretOffset ?? selection.map { view.offset(from: view.beginningOfDocument, to: $0.start) }
    let endOffset = caretOffset ?? selection.map { view.offset(from: view.beginningOfDocument, to: $0.end) }
    view.inputText = text
    if let startOffset, let endOffset {
      let length = text.utf16.count
      let start = min(startOffset, length)
      let end = min(endOffset, length)
      if let startPosition = view.position(from: view.beginningOfDocument, offset: start),
         let endPosition = view.position(from: view.beginningOfDocument, offset: end) {
        view.selectedTextRange = view.textRange(from: startPosition, to: endPosition)
      }
    }
    view.updatePlaceholder()
  }

  private func acceptedText(text: String, proposedText: String) -> String {
    guard let beforeTextChange else { return proposedText }
    let edit = TextInputEdit(text: text, proposedText: proposedText)
    do {
      return try beforeTextChange.callSync(edit)
    } catch {
      UncaughtErrorReporter.report(.uiCallback, error)
      return text
    }
  }

  private func shouldChangeText(in range: NSRange, replacement: String) -> Bool {
    guard isApplyingText == false, view.markedTextRange == nil, beforeTextChange != nil else { return true }
    let currentText = text
    let nativeText = currentText as NSString
    let proposedText = nativeText.replacingCharacters(in: range, with: replacement)
    let acceptedText = acceptedText(text: currentText, proposedText: proposedText)
    if acceptedText == proposedText { return true }
    if acceptedText == currentText { return false }

    let lengthChange = acceptedText.utf16.count - proposedText.utf16.count
    let editEnd = range.location + replacement.utf16.count
    let caretOffset = max(0, editEnd + lengthChange)
    replaceText(text: acceptedText, caretOffset: caretOffset)
    didChange()
    return false
  }

  private func finishCompositionIfNeeded(previousText: String) {
    if view.markedTextRange != nil {
      if compositionStartText == nil {
        compositionStartText = previousText
      }
      return
    }
    guard let compositionStartText else { return }
    self.compositionStartText = nil
    let proposedText = text
    guard proposedText != compositionStartText else { return }
    let acceptedText = acceptedText(text: compositionStartText, proposedText: proposedText)
    if acceptedText != proposedText {
      replaceText(text: acceptedText)
    }
  }

  func focus() throws -> Bool {
    KeyboardDismissal.shared.restoreInput(for: view)
    return view.becomeFirstResponder()
  }

  func blur() throws -> Bool {
    view.resignFirstResponder()
    return view.isFirstResponder == false
  }

  func setFrame(frame: Frame) throws {
    view.contentInsets = layoutNode.contentInsets
    view.bounds.size = CGSize(width: frame.width, height: frame.height)
    view.center = CGPoint(x: frame.x + frame.width / 2, y: frame.y + frame.height / 2)
  }

  func addOnTextChangedListener(listener: any Callback<TextInputChange, Void>) throws -> ListenerSubscription {
    let id = UUID()
    listeners[id] = listener
    let remove: any Callback<(), Void> = .native { [weak self] in
      self?.listeners.removeValue(forKey: id)
    }
    return ListenerSubscription(remove: remove)
  }

  func addOnLayoutInvalidatedListener(listener: any Callback<(), Void>) throws -> ListenerSubscription {
    let id = UUID()
    layoutListeners[id] = listener
    let remove: any Callback<(), Void> = .native { [weak self] in
      self?.layoutListeners.removeValue(forKey: id)
    }
    return ListenerSubscription(remove: remove)
  }

  private func contentSizeChanged() {
    invalidateLayout()
    let currentListeners = Array(layoutListeners.values)
    for listener in currentListeners {
      do {
        try listener.callSync()
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }

  func addOnSelectionChangedListener(listener: any Callback<TextInputChange, Void>) throws -> ListenerSubscription {
    let id = UUID()
    selectionListeners[id] = listener
    let remove: any Callback<(), Void> = .native { [weak self] in
      self?.selectionListeners.removeValue(forKey: id)
    }
    return ListenerSubscription(remove: remove)
  }

  private static func getChange(for view: InputView) -> TextInputChange {
    let selectedTextRange = view.textRangeOffsets(view.selectedTextRange)
    let markedTextRange = view.textRangeOffsets(view.markedTextRange)
    return TextInputChange(text: view.inputText, selectedTextRange: selectedTextRange, markedTextRange: markedTextRange)
  }

  private func didChange() {
    guard isApplyingText == false else { return }
    finishCompositionIfNeeded(previousText: lastChange.text)
    view.updatePlaceholder()
    let change = Self.getChange(for: view)
    let previousChange = lastChange
    guard change != previousChange else { return }
    lastChange = change
    let markedTextChanged = change.markedTextRange != previousChange.markedTextRange
    if change.text != previousChange.text || markedTextChanged {
      emit(change, to: listeners)
    }
    if change.selectedTextRange != previousChange.selectedTextRange || markedTextChanged {
      emit(change, to: selectionListeners)
    }
    if change.text != previousChange.text {
      contentSizeChanged()
    }
    if view.markedTextRange == nil, let pendingText {
      do {
        try setText(text: pendingText)
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }

  private func emit(_ change: TextInputChange, to listeners: [UUID: any Callback<TextInputChange, Void>]) {
    let currentListeners = Array(listeners.values)
    for listener in currentListeners {
      do {
        try listener.callSync(change)
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }
}
