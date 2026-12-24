#include <NitroUILayout/InstallHermesBindings.hpp>
#include <NitroUINavigation/NitroUINavigationAutolinking.hpp>
#include <NitroUIRenderer/NitroUIRendererAutolinking.hpp>
#include <NitroUIRuntimeCxx/StaticFramework.h>
#include <NitroUIRuntimeCxx/UIModule.hpp>
#include <atomic>

static constinit SHUnitCreator registeredStaticFramework = nullptr;

void NitroUIRegisterStaticFramework(SHUnitCreator createUnit) {
  registeredStaticFramework = createUnit;
}

void NitroUIRegisterUIClasses() {
  margelo::nitro::renderer::registerHybridClasses();
  margelo::nitro::navigation::registerHybridClasses();
}

static void installUIBindings(facebook::hermes::HermesRuntime& runtime) {
  margelo::nitro::layout::installHermesBindings(runtime);
}

margelo::nitro::runtime::RuntimeBindings NitroUIGetUIBindings() {
  return {.install = installUIBindings, .staticFramework = registeredStaticFramework};
}

static constinit std::atomic<uint64_t> bootGeneration{0};

uint64_t NitroUICurrentBootGeneration() noexcept {
  return bootGeneration.load();
}

void NitroUIAdvanceBootGeneration() noexcept {
  ++bootGeneration;
}
