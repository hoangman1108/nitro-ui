#include "AndroidDispatcher.hpp"
#include <NitroUICallbacks/CallbackBatch.hpp>
#include <NitroUIErrors/UncaughtErrorReporter.hpp>
#include <NitroModules/NitroDefines.hpp>
#include <NitroModules/ThreadUtils.hpp>
#include <cassert>
#include <stdexcept>
#include <thread>

namespace margelo::nitro::runtime {

// Initialized when Android creates its first runtime on the main Looper.
static const std::thread::id& runtimeThread() {
  static const auto thread = std::this_thread::get_id();
  return thread;
}

AndroidDispatcher::AndroidDispatcher(jsi::Runtime& runtime)
    : _uiDispatcher(ThreadUtils::createUIThreadDispatcher()), _runtime(&runtime) {
  runtimeThread();
}

bool AndroidDispatcher::isOnDispatcher() {
  return std::this_thread::get_id() == runtimeThread();
}

jsi::Runtime& AndroidDispatcher::getRuntime() {
#ifdef NITRO_DEBUG
  assert(isOnDispatcher());
#endif
  if (_runtime == nullptr)
    throw std::runtime_error("Cannot enter a destroyed JS runtime.");
  return *_runtime;
}

void AndroidDispatcher::runSync(std::function<void()>&& function) {
  if (isOnDispatcher()) {
    if (!_active)
      throw std::runtime_error("The Android host is detached from its runtime.");
    withJSEntry(getRuntime(), std::move(function));
    return;
  }
  auto dispatcher = shared_from_this();
  _uiDispatcher->runSync([dispatcher, task = std::move(function)]() mutable {
    if (!dispatcher->_active)
      throw std::runtime_error("The Android host is detached from its runtime.");
    dispatcher->withJSEntry(dispatcher->getRuntime(), std::move(task));
  });
}

void AndroidDispatcher::runAsync(std::function<void()>&& function) {
  auto weak = weak_from_this();
  _uiDispatcher->runAsync([weak, task = std::move(function)]() mutable {
    auto dispatcher = weak.lock();
    if (dispatcher == nullptr || dispatcher->_runtime == nullptr)
      return;
    if (!dispatcher->_active) {
      dispatcher->_pending.push_back(std::move(task));
      return;
    }
    try {
      dispatcher->withJSEntry(*dispatcher->_runtime, std::move(task));
    } catch (...) {
      nitroui::UncaughtErrorReporter::report(ErrorSource::JSCallback, std::current_exception());
    }
  });
}

void AndroidDispatcher::enterJS(jsi::Runtime& runtime) {
  if (!_active)
    throw std::runtime_error("The Android host is detached from its runtime.");
#ifdef NITRO_DEBUG
  assert(isOnDispatcher() && &runtime == _runtime);
#endif
  ++_entryDepth;
}

void AndroidDispatcher::leaveJS(jsi::Runtime& runtime) noexcept {
#ifdef NITRO_DEBUG
  assert(isOnDispatcher() && &runtime == _runtime && _entryDepth > 0);
#endif
  if (_entryDepth == 1) {
    if (nitroui::deferJSExit(*this, runtime)) return;
    drainMicrotasks(runtime);
  }
  --_entryDepth;
}

void AndroidDispatcher::invalidate() noexcept {
#ifdef NITRO_DEBUG
  assert(isOnDispatcher() && _entryDepth == 0);
#endif
  _pending.clear();
  _runtime = nullptr;
}

void AndroidDispatcher::setActive(bool active) {
#ifdef NITRO_DEBUG
  assert(isOnDispatcher() && _entryDepth == 0);
#endif
  _active = active;
  if (active) {
    auto pending = std::move(_pending);
    _pending.clear();
    for (auto& task : pending)
      runAsync(std::move(task));
  }
}

void AndroidDispatcher::drainMicrotasks(jsi::Runtime& runtime) noexcept {
  for (int attempt = 0; attempt < 255; ++attempt) {
    try {
      if (runtime.drainMicrotasks())
        return;
    } catch (...) {
      nitroui::UncaughtErrorReporter::report(ErrorSource::Microtask, std::current_exception());
    }
  }
  auto error = std::make_exception_ptr(std::runtime_error("Stopped draining microtasks after 255 attempts."));
  nitroui::UncaughtErrorReporter::report(ErrorSource::Microtask, error);
}
} // namespace margelo::nitro::runtime
