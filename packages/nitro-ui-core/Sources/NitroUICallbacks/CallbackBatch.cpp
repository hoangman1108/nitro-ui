#include <NitroUICallbacks/CallbackBatch.hpp>
#include <vector>

namespace nitroui {
namespace {
struct Entry {
  margelo::nitro::Dispatcher& dispatcher;
  facebook::jsi::Runtime& runtime;
};

struct Batch {
  static inline thread_local Batch* current = nullptr;
  std::vector<Entry> entries;

  Batch() {
    current = this;
  }

  ~Batch() {
    current = nullptr;
    for (auto& entry : entries) {
      entry.dispatcher.leaveJS(entry.runtime);
    }
  }
};
} // namespace

void runCallbackBatch(void* context, void (*run)(void*)) {
  if (Batch::current != nullptr) {
    run(context);
    return;
  }
  Batch batch;
  run(context);
}

bool deferJSExit(margelo::nitro::Dispatcher& dispatcher, facebook::jsi::Runtime& runtime) noexcept {
  if (Batch::current == nullptr) return false;
  // Keeping the entry open makes subsequent callbacks nested, so each runtime appears only once.
  Batch::current->entries.push_back({dispatcher, runtime});
  return true;
}

} // namespace nitroui
