#pragma once

#include <NitroUIRuntimeCoreCxx/JSRuntime.hpp>
#include <cstdint>

/** Registers the renderer and navigation HybridClasses. */
void NitroUIRegisterUIClasses();

/** The layout bindings, and the static framework if the app registered one. */
margelo::nitro::runtime::RuntimeBindings NitroUIGetUIBindings();

/** Identifies the boot that produced an error, even when reported off the main thread. */
uint64_t NitroUICurrentBootGeneration() noexcept;
void NitroUIAdvanceBootGeneration() noexcept;
