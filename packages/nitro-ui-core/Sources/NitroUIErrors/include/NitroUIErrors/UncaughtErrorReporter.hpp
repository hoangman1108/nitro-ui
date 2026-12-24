#pragma once

#include <NitroModules/GlobalErrorHandler.hpp>

namespace facebook::jsi {
class Runtime;
}

namespace nitroui {

// TODO: Use the GlobalErrorHandler listener when https://github.com/margelo/nitro/issues/2102 ships.
class UncaughtErrorReporter final {
public:
  using Observer = void (*)(const char* source, const char* message);

  static void setObserver(Observer observer) noexcept;
  static void report(margelo::nitro::ErrorSource source, std::exception_ptr error) noexcept;
  static void install(facebook::jsi::Runtime& runtime);
};

} // namespace nitroui
