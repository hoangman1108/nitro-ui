//
//  JSRuntime.hpp
//  NitroUIRuntime
//
//  Created by Marc Rousavy on 17.09.26.
//

#pragma once

#include <NitroModules/Result.hpp>
#include <hermes/hermes.h>
#include <jsi/jsi.h>
#include <exception>
#include <memory>
#include <string>
#include <swift/bridging>

namespace margelo::nitro::runtime {

using namespace margelo;
using namespace facebook;

class NitroUIDispatcher;

/**
 Holds prepared JS
 */
struct PreparedJavaScript {
  std::shared_ptr<const jsi::PreparedJavaScript> preparedJS;
};

/**
 What a module sets up in each runtime, in addition to its process-wide HybridClasses.
 */
struct RuntimeBindings {
  /** Runs inside the first JS entry, before Nitro is installed. */
  void (*install)(facebook::hermes::HermesRuntime&) = nullptr;
  /** Evaluated before the first script. */
  SHUnitCreator staticFramework = nullptr;
};

/**
 A Hermes runtime with Nitro and the core HybridObjects installed, exposed to Swift.
 It must not depend on UI or networking code, so binaries without a UI can link it alone.
 */
class JSRuntime {
public:
  explicit JSRuntime(RuntimeBindings bindings);
  JSRuntime(JSRuntime&&) = default;
  JSRuntime& operator=(JSRuntime&&) = delete;
  ~JSRuntime();

  // Queues a full garbage collection, which blocks the runtime thread when run.
  void handleMemoryPressure();

  nitro::Result<PreparedJavaScript> prepareJavaScriptFromFile(const std::string& filePath);
  nitro::Result<std::string> runPreparedJavaScript(PreparedJavaScript preparedJS);
  nitro::Result<std::string> runJavaScriptFromFile(const std::string& filePath, const std::string& sourceURL);

private:
  void installStaticFramework();
  static std::shared_ptr<jsi::Buffer> loadFile(const std::string& filePath);

private:
  std::unique_ptr<facebook::hermes::HermesRuntime> _runtime;
  std::shared_ptr<NitroUIDispatcher> _dispatcher;
  SHUnitCreator _pendingStaticFramework;
  std::exception_ptr _staticFrameworkError;
} SWIFT_NONCOPYABLE;

} // namespace margelo::nitro::runtime
