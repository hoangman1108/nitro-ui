import NitroUIErrors
import NitroUIRuntimeCore
import RuntimeTestSupport
import XCTest

@MainActor
final class CoreTests: XCTestCase {
  func testRunsCoreGlobalsWithoutModules() async throws {
    let result = try await runBundle("core", in: JSRuntime(modules: []))
    XCTAssertEqual(result, "https://example.com/path fetch: false animation frames: false")
  }

  func testFetchFailsWithoutTheNetworkingModule() async throws {
    let result = try await runBundle("networking", in: JSRuntime(modules: []))
    XCTAssertTrue(result.contains("\"networking.Networking\" is not registered"), result)
  }

  private static var reportedMessages: [String] = []

  func testReportErrorForwardsToTheHostWithoutThrowingIntoJS() throws {
    let runtime = JSRuntime(modules: [])
    let script = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).js")
    try "reportError(new Error('render failed')); 'continued'".write(to: script, atomically: true, encoding: .utf8)
    defer { try? FileManager.default.removeItem(at: script) }

    nitroui.UncaughtErrorReporter.setObserver { _, message in
      guard let message else { return }
      let text = String(cString: message)
      MainActor.assumeIsolated { CoreTests.reportedMessages.append(text) }
    }
    defer {
      nitroui.UncaughtErrorReporter.setObserver(nil)
      Self.reportedMessages.removeAll()
    }
    let result = try runtime.runJavaScript(fromFileURL: script, sourceURL: script)
    XCTAssertEqual(result, "continued")
    XCTAssertEqual(Self.reportedMessages.count, 1)
    XCTAssertTrue(Self.reportedMessages.first?.contains("render failed") == true)
  }

  func testRegistersCustomModulesForEachRuntime() {
    var registrations = 0
    let module = RuntimeModule { registrations += 1 }
    _ = JSRuntime(modules: [module])
    _ = JSRuntime(modules: [module])
    XCTAssertEqual(registrations, 2)
  }
}
