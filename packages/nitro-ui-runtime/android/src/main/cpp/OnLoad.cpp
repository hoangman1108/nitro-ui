#include "AndroidRuntime.hpp"
#include "NitroUIAppOnLoad.hpp"
#include "LayoutNode.hpp"
#include "ImagePixels.hpp"
#include <NitroOnLoad.hpp>
#include <NitroUIErrors/UncaughtErrorReporter.hpp>
#include <NitroUICore/private/NitroUICoreOnLoad.hpp>
#ifdef NITRO_UI_DEV_TOOLS
#include <NitroUIDev/private/NitroUIDevOnLoad.hpp>
#endif
#include <NitroUINetworking/private/NitroUINetworkingOnLoad.hpp>
#include <NitroUIRenderer/private/NitroUIRendererOnLoad.hpp>
#include <NitroUINavigation/private/NitroUINavigationOnLoad.hpp>
#include <fbjni/fbjni.h>

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
  return facebook::jni::initialize(vm, [] {
    margelo::nitro::registerNatives();
    margelo::nitro::core::registerAllNatives();
    namespace jni = facebook::jni;
    static const auto reporter = jni::findClassStatic("com/margelo/nitro/core/UncaughtErrorReporter");
    static const auto onError = reporter->getStaticMethod<void(std::string, std::string)>("onNativeError");
    nitroui::UncaughtErrorReporter::setObserver([](const char* source, const char* message) {
      jni::ThreadScope::WithClassLoader([&] { onError(reporter, source, message); });
    });
#ifdef NITRO_UI_DEV_TOOLS
    margelo::nitro::dev::registerAllNatives();
#endif
    margelo::nitro::networking::registerAllNatives();
    margelo::nitro::renderer::registerAllNatives();
    margelo::nitro::navigation::registerAllNatives();
    margelo::nitro::renderer::LayoutNode::registerNatives();
    margelo::nitro::renderer::ImagePixels::registerNatives();
    margelo::nitro::runtime::AndroidRuntime::registerNatives();
    nitroUIRegisterAppNatives();
  });
}
