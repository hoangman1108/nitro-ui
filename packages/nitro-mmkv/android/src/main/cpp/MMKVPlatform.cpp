#include <MMKV/MMKV.h>
#include <NitroStorage/MMKVPlatform.hpp>
#include <fbjni/fbjni.h>
#include <limits>
#include <stdexcept>

namespace margelo::nitro::storage {
namespace jni = facebook::jni;

namespace {
struct JMessageDigest : jni::JavaClass<JMessageDigest> {
  static constexpr auto kJavaDescriptor = "Ljava/security/MessageDigest;";
};
} // namespace

void initializeMMKVPlatform() {
  if (::MMKV::getRootDir().empty()) {
    throw std::runtime_error("Call StorageModule.initialize(context) before accessing MMKV.");
  }
}

std::string appGroupMMKVDirectory(const std::string&) {
  // HybridMMKV opens App Group stores only on Apple platforms.
  throw std::logic_error("App Groups exist only on iOS.");
}

std::array<std::uint8_t, 32> digestMMKVId(std::string_view id) {
  if (id.size() > static_cast<std::size_t>(std::numeric_limits<jsize>::max())) {
    throw std::invalid_argument("MMKV ID is too large.");
  }

  const auto size = static_cast<jsize>(id.size());
  auto input = jni::make_byte_array(size);
  input->setRegion(0, size, reinterpret_cast<const jbyte*>(id.data()));

  const auto javaClass = JMessageDigest::javaClassStatic();
  static const auto getInstance =
      javaClass->getStaticMethod<jni::local_ref<JMessageDigest>(jni::alias_ref<jni::JString>)>("getInstance");
  static const auto digest =
      javaClass->getMethod<jni::local_ref<jni::JArrayByte>(jni::alias_ref<jni::JArrayByte>)>("digest");
  const auto algorithm = jni::make_jstring("SHA-256");
  const auto instance = getInstance(javaClass, algorithm);
  auto output = digest(instance, input);

  std::array<std::uint8_t, 32> result;
  const auto digestSize = static_cast<jsize>(result.size());
  output->getRegion(0, digestSize, reinterpret_cast<jbyte*>(result.data()));
  return result;
}
} // namespace margelo::nitro::storage
