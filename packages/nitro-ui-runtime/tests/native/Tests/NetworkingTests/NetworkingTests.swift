import Foundation
import NitroUIRuntimeCore
import NitroUIRuntimeNetworking
import RuntimeTestSupport
import XCTest

@MainActor
final class NetworkingTests: XCTestCase {
  func testFetchUsesTheNetworkingModule() async throws {
    let result = try await runBundle("networking", in: JSRuntime(modules: [.networking]))
    XCTAssertTrue(result.hasPrefix("animation frames: false, "), result)
    // The message is localized, so check the error itself.
    XCTAssertTrue(result.contains(NSURLErrorDomain), result)
    XCTAssertTrue(result.contains(String(NSURLErrorCannotConnectToHost)), result)
  }
}
