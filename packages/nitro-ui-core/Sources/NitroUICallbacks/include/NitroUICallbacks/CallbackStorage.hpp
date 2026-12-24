#pragma once

#include <CoreFoundation/CFBase.h>
#include <swift/bridging>
#include <utility>

namespace nitroui {

// Swift views own their layout node through a let binding. Keep a single strong
// reference inline so a borrowed node can install and release its callbacks.
class CallbackStorage final {
public:
  CallbackStorage() = default;
  CallbackStorage(CallbackStorage&& other) noexcept : object(std::exchange(other.object, nullptr)) {}
  ~CallbackStorage() {
    if (object)
      CFRelease(object);
  }

  CFTypeRef _Nullable get() const CF_RETURNS_NOT_RETAINED SWIFT_RETURNS_INDEPENDENT_VALUE {
    return object;
  }

  void set(CFTypeRef _Nullable next) const {
    if (next)
      CFRetain(next);
    auto previous = std::exchange(object, next);
    if (previous)
      CFRelease(previous);
  }

private:
  mutable CFTypeRef _Nullable object = nullptr;
} SWIFT_NONCOPYABLE;

} // namespace nitroui
