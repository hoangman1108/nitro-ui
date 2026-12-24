internal import Foundation
internal import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
internal import QuartzCore

/// Owns frame requests separately from the platform display link.
final class HybridAnimationFrameScheduler: HybridAnimationFrameSchedulerSpec {
  private let timeOrigin = CACurrentMediaTime()
  private let lock = NSLock()
  private var callbacks: [Double: any Callback<(Double), Void>] = [:]
  private var nextId: Double = 1
  private var displayLink: AnimationFrameDisplayLink?
  
  func requestAnimationFrame(callback: any Callback<(Double), Void>) throws -> Double {
    lock.lock()
    defer { lock.unlock() }

    if displayLink == nil {
      displayLink = try AnimationFrameDisplayLink { [weak self] timestamp in
        self?.fire(timestamp: timestamp)
      }
    }
    if callbacks.isEmpty {
      try displayLink?.start()
    }
    let id = nextId
    nextId += 1
    callbacks[id] = callback
    return id
  }

  func cancelAnimationFrame(id: Double) throws {
    lock.lock()
    defer { lock.unlock() }
    callbacks.removeValue(forKey: id)
    if callbacks.isEmpty {
      displayLink?.stop()
    }
  }

  private func fire(timestamp: Double) {
    lock.lock()
    let ids = callbacks.keys.sorted()
    lock.unlock()

    let timestampMs = max(0, timestamp - timeOrigin) * 1_000
    for id in ids {
      lock.lock()
      let callback = callbacks.removeValue(forKey: id)
      lock.unlock()
      // Remove each request just before calling it so cancellation can affect
      // later callbacks, and newly requested callbacks wait for the next frame.
      do {
        try callback?.callSync(timestampMs)
      } catch {
        UncaughtErrorReporter.report(.animationFrame, error)
      }
    }

    lock.lock()
    if callbacks.isEmpty {
      displayLink?.stop()
    }
    lock.unlock()
  }

  func dispose() {
    lock.lock()
    callbacks.removeAll()
    displayLink?.stop()
    displayLink = nil
    lock.unlock()
  }

  deinit {
    dispose()
  }
}
