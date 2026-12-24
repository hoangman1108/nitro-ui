#include <NitroUIErrors/UncaughtErrorReporter.hpp>
#include <atomic>
#include <jsi/jsi.h>

namespace nitroui {

using margelo::nitro::ErrorSource;
using margelo::nitro::GlobalErrorHandler;

namespace {
  std::atomic<UncaughtErrorReporter::Observer> observer{nullptr};

  const char* sourceName(ErrorSource source) {
    switch (source) {
      case ErrorSource::JSCallback:
        return "JSCallback";
      case ErrorSource::NativeCallback:
        return "NativeCallback";
      case ErrorSource::Microtask:
        return "Microtask";
      case ErrorSource::Timer:
        return "Timer";
      case ErrorSource::AnimationFrame:
        return "AnimationFrame";
      case ErrorSource::UICallback:
        return "UICallback";
    }
  }
} // namespace

void UncaughtErrorReporter::setObserver(Observer callback) noexcept {
  observer.store(callback, std::memory_order_release);
}

void UncaughtErrorReporter::report(ErrorSource source, std::exception_ptr error) noexcept {
  auto callback = observer.load(std::memory_order_acquire);
  if (callback != nullptr && error != nullptr) {
    try {
      try {
        std::rethrow_exception(error);
      } catch (const std::exception& exception) {
        callback(sourceName(source), exception.what());
      } catch (...) {
        callback(sourceName(source), "Unknown native exception");
      }
    } catch (...) {
      // A failing observer must not hide the original error or escape a noexcept dispatcher.
    }
  }
  GlobalErrorHandler::reportError(source, std::move(error));
}

void UncaughtErrorReporter::install(facebook::jsi::Runtime& runtime) {
  namespace jsi = facebook::jsi;
  auto name = jsi::PropNameID::forAscii(runtime, "reportError");
  auto fn = jsi::Function::createFromHostFunction(runtime, name, 1,
                                                  [](jsi::Runtime& rt, const jsi::Value&, const jsi::Value* args, size_t count) {
                                                    if (count == 0)
                                                      throw jsi::JSError(rt, "reportError requires an error");
                                                    jsi::Value value(rt, args[0]);
                                                    jsi::JSError error(rt, std::move(value));
                                                    auto exception = std::make_exception_ptr(std::move(error));
                                                    report(ErrorSource::JSCallback, std::move(exception));
                                                    return jsi::Value::undefined();
                                                  });
  runtime.global().setProperty(runtime, "reportError", std::move(fn));
}

} // namespace nitroui
