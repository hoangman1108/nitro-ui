#pragma once

#include <NitroModules/Dispatcher.hpp>

namespace nitroui {

// Runs native work synchronously. A runtime entered by its callbacks drains microtasks
// once, after the whole operation, just as it would if JavaScript had started the work.
void runCallbackBatch(void* context, void (*run)(void*));

// Called when leaving the outermost JS entry. Returns true if the batch took over
// responsibility for closing that entry.
bool deferJSExit(margelo::nitro::Dispatcher& dispatcher, facebook::jsi::Runtime& runtime) noexcept;

} // namespace nitroui
