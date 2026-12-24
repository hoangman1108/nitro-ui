//
//  JSRuntime.cpp
//  NitroUIRuntime
//
//  Created by Marc Rousavy on 17.09.26.
//

#include "JSErrorText.hpp"
#include "MappedFileBuffer.hpp"
#include "NitroUIDispatcher.hpp"
#include <NitroModules/InstallNitro.hpp>
#include <NitroUIErrors/UncaughtErrorReporter.hpp>
#include <NitroUIRuntimeCoreCxx/JSRuntime.hpp>
#include <exception>
#include <hermes/hermes.h>
#include <jsi/instrumentation.h>
#include <mutex>

// This needs to be automated/code-generated
#include <NitroUICore/NitroUICoreAutolinking.hpp>

namespace margelo::nitro::runtime {

using namespace margelo;
using namespace facebook;

static std::unique_ptr<facebook::hermes::HermesRuntime> createHermesRuntime() {
  auto config = ::hermes::vm::RuntimeConfig::Builder()
                    .withES6BlockScoping(true)
                    .withES6Proxy(true)
                    .withEnableGenerator(true)
                    .withEnableAsyncGenerators(true)
                    .withIntl(true)
                    .withMicrotaskQueue(true)
                    .build();
  return facebook::hermes::makeHermesRuntime(config);
}

JSRuntime::JSRuntime(RuntimeBindings bindings)
    : _runtime(createHermesRuntime()), _dispatcher(std::make_shared<NitroUIDispatcher>(*_runtime)),
      _pendingStaticFramework(bindings.staticFramework) {
  try {
    _dispatcher->withJSEntry(*_runtime, [&] {
      if (bindings.install != nullptr) {
        bindings.install(*_runtime);
      }
      nitro::install(*_runtime, _dispatcher);
      nitroui::UncaughtErrorReporter::install(*_runtime);
    });

    // Register the shared HybridClass descriptors once for all runtimes.
    static std::once_flag registrationFlag;
    std::call_once(registrationFlag, [] {
      nitro::core::registerHybridClasses();
    });
  } catch (...) {
    _dispatcher->invalidate();
    throw;
  }
}

JSRuntime::~JSRuntime() {
  // Destroy the Dispatcher now, before the jsi::Runtime is destroyed.
  // This prevents in-flight weak_ptr<Dispatcher>.lock() from accessing an about-to-be-destroyed Runtime
  if (_dispatcher != nullptr) {
    _dispatcher->invalidate();
  }
}

void JSRuntime::installStaticFramework() {
  if (_pendingStaticFramework == nullptr) {
    return;
  }
  if (_staticFrameworkError != nullptr) {
    std::rethrow_exception(_staticFrameworkError);
  }
  try {
    _runtime->evaluateSHUnit(_pendingStaticFramework);
    _pendingStaticFramework = nullptr;
  } catch (...) {
    // A unit can leave partially initialized modules behind if its top-level code throws.
    _staticFrameworkError = std::current_exception();
    throw;
  }
}

void JSRuntime::handleMemoryPressure() {
  // The dispatcher drops queued work after runtime teardown.
  _dispatcher->runAsync([runtime = _runtime.get()] {
    runtime->instrumentation().collectGarbage("memory-pressure");
  });
}

nitro::Result<PreparedJavaScript> JSRuntime::prepareJavaScriptFromFile(const std::string& filePath) {
  try {
    auto buffer = loadFile(filePath);
    auto prepared = _runtime->prepareJavaScript(buffer, filePath);
    return nitro::Result<PreparedJavaScript>::withValue(PreparedJavaScript(prepared));
  } catch (...) {
    return nitro::Result<PreparedJavaScript>::withError(std::current_exception());
  }
}

nitro::Result<std::string> JSRuntime::runPreparedJavaScript(PreparedJavaScript preparedJS) {
  try {
    return _dispatcher->withJSEntry(*_runtime, [&] {
      try {
        installStaticFramework();
        jsi::Value result = _runtime->evaluatePreparedJavaScript(preparedJS.preparedJS);
        return nitro::Result<std::string>::withValue(result.toString(*_runtime).utf8(*_runtime));
      } catch (const jsi::JSError& error) {
        throw withStackAsText(*_runtime, error);
      }
    });
  } catch (...) {
    return nitro::Result<std::string>::withError(std::current_exception());
  }
}

nitro::Result<std::string> JSRuntime::runJavaScriptFromFile(const std::string& filePath, const std::string& sourceURL) {
  try {
    auto buffer = loadFile(filePath);
    return _dispatcher->withJSEntry(*_runtime, [&] {
      try {
        installStaticFramework();
        auto result = _runtime->evaluateJavaScript(buffer, sourceURL);
        return nitro::Result<std::string>::withValue(result.toString(*_runtime).utf8(*_runtime));
      } catch (const jsi::JSError& error) {
        throw withStackAsText(*_runtime, error);
      }
    });
  } catch (...) {
    return nitro::Result<std::string>::withError(std::current_exception());
  }
}

std::shared_ptr<jsi::Buffer> JSRuntime::loadFile(const std::string& filePath) {
  return std::make_shared<MappedFileBuffer>(filePath);
}

} // namespace margelo::nitro::runtime
