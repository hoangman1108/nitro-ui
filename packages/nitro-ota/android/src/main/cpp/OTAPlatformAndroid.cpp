#include <NitroOTA/OTAPlatform.hpp>
#include <android/asset_manager.h>
#include <android/asset_manager_jni.h>
#include <cstring>
#include <fbjni/fbjni.h>
#include <jni.h>
#include <mutex>
#include <string>

namespace margelo::nitro::ota {

namespace {

std::mutex gAndroidMutex;
std::string gStorageDir;
OTABinaryIdentity gBinaryIdentity;
facebook::jni::global_ref<jobject> gAssetManagerObj;
AAssetManager* gAssetManager = nullptr;
std::string gEmbeddedAssetName = "main.js";

std::string toString(jstring value) {
  return facebook::jni::wrap_alias(value)->toStdString();
}

class AndroidAssetReader final : public RandomAccessReader {
public:
  explicit AndroidAssetReader(AAsset* asset)
      : _asset(asset),
        _buffer(asset != nullptr ? static_cast<const std::uint8_t*>(AAsset_getBuffer(asset)) : nullptr),
        _size(asset != nullptr ? static_cast<std::uint64_t>(AAsset_getLength64(asset)) : 0) {}

  ~AndroidAssetReader() override {
    if (_asset != nullptr) AAsset_close(_asset);
  }

  bool isValid() const noexcept { return _asset != nullptr && _buffer != nullptr; }
  std::uint64_t size() const override { return _size; }
  bool readAt(std::uint64_t offset, std::uint8_t* destination, std::size_t length) const override {
    if (!isValid() || offset > _size || length > _size - offset) return false;
    if (length > 0) std::memcpy(destination, _buffer + offset, length);
    return true;
  }

private:
  AAsset* _asset;
  const std::uint8_t* _buffer;
  std::uint64_t _size;
};

} // namespace

std::string platformDefaultStorageDirectory() {
  std::lock_guard<std::mutex> lock(gAndroidMutex);
  return gStorageDir;
}

OTABinaryIdentity platformReadBinaryIdentity() {
  std::lock_guard<std::mutex> lock(gAndroidMutex);
  return gBinaryIdentity;
}

std::unique_ptr<RandomAccessReader> platformOpenEmbeddedBaseReader() {
  AAssetManager* manager = nullptr;
  std::string assetName;
  {
    std::lock_guard<std::mutex> lock(gAndroidMutex);
    manager = gAssetManager;
    assetName = gEmbeddedAssetName;
  }
  if (manager == nullptr) return nullptr;
  AAsset* asset = AAssetManager_open(manager, assetName.c_str(), AASSET_MODE_BUFFER);
  auto reader = std::make_unique<AndroidAssetReader>(asset);
  if (!reader->isValid()) return nullptr;
  return reader;
}

void platformRequestReload() {
  try {
    facebook::jni::ThreadScope::WithClassLoader([] {
      static const auto moduleClass = facebook::jni::findClassStatic("com/margelo/nitro/ota/OTAModule");
      static const auto reload = moduleClass->getStaticMethod<void()>("requestReloadFromNative");
      reload(moduleClass);
    });
  } catch (...) {
    // Ignore if Activity is detached.
  }
}

} // namespace margelo::nitro::ota

using namespace margelo::nitro::ota;

extern "C" {

JNIEXPORT jboolean JNICALL Java_com_margelo_nitro_ota_OTAModule_nativeInitialize(
    JNIEnv* env,
    jobject /*thiz*/,
    jstring storageRoot,
    jstring embeddedBuildId,
    jstring embeddedBaseSha256,
    jstring embeddedBuiltAt,
    jstring fingerprint,
    jstring frameworkId,
    jint hbcVersion,
    jstring channel,
    jobjectArray embeddedAssetNames,
    jobject assetManager,
    jstring embeddedAssetName) {
  try {
    const std::string root = toString(storageRoot);
    OTABinaryIdentity identity{
        toString(embeddedBuildId),
        toString(embeddedBaseSha256),
        toString(embeddedBuiltAt),
        toString(fingerprint),
        toString(frameworkId),
        static_cast<std::uint32_t>(hbcVersion),
        toString(channel),
        {},
    };
    const jsize count = env->GetArrayLength(embeddedAssetNames);
    identity.embeddedAssetNames.reserve(count);
    for (jsize i = 0; i < count; ++i) {
      const auto name = facebook::jni::adopt_local(static_cast<jstring>(env->GetObjectArrayElement(embeddedAssetNames, i)));
      if (!name) return JNI_FALSE;
      identity.embeddedAssetNames.push_back(name->toStdString());
    }
    const std::string asset = toString(embeddedAssetName);

    {
      std::lock_guard<std::mutex> lock(gAndroidMutex);
      gStorageDir = root;
      gBinaryIdentity = identity;
      gEmbeddedAssetName = asset.empty() ? "main.js" : asset;
      if (assetManager != nullptr) {
        gAssetManagerObj = facebook::jni::make_global(facebook::jni::wrap_alias(assetManager));
        gAssetManager = AAssetManager_fromJava(env, gAssetManagerObj.get());
      }
    }
    initializeOTAStore(root, identity);
    return JNI_TRUE;
  } catch (...) {
    return JNI_FALSE;
  }
}

JNIEXPORT jobjectArray JNICALL Java_com_margelo_nitro_ota_OTAModule_nativeResolveBootRelease(JNIEnv* env, jobject) {
  try {
    const auto sel = sharedOTAStore().resolveBootRelease(true);
    if (!sel.isOTA) return nullptr;
    jclass stringClass = env->FindClass("java/lang/String");
    jobjectArray arr = env->NewObjectArray(2, stringClass, nullptr);
    env->SetObjectArrayElement(arr, 0, env->NewStringUTF(sel.releaseId.c_str()));
    env->SetObjectArrayElement(arr, 1, env->NewStringUTF(sel.launchAssetPath.c_str()));
    return arr;
  } catch (...) {
    return nullptr;
  }
}

JNIEXPORT void JNICALL Java_com_margelo_nitro_ota_OTAModule_nativeWillBootEmbedded(JNIEnv*, jobject) {
  sharedOTAStore().willBootEmbedded();
}

JNIEXPORT jboolean JNICALL Java_com_margelo_nitro_ota_OTAModule_nativeNotifyForegroundLaunch(
    JNIEnv*,
    jobject,
    jstring releaseId) {
  if (releaseId == nullptr) return JNI_FALSE;
  try {
    const auto text = toString(releaseId);
    const bool rollback = sharedOTAStore().notifyForegroundLaunch(text);
    return rollback ? JNI_TRUE : JNI_FALSE;
  } catch (...) {
    return JNI_FALSE;
  }
}

JNIEXPORT jobjectArray JNICALL Java_com_margelo_nitro_ota_OTAModule_nativeRecordLaunchFailure(
    JNIEnv* env,
    jobject,
    jstring releaseId) {
  try {
    const auto id = toString(releaseId);
    const auto fallback = sharedOTAStore().recordLaunchFailure(id);
    if (!fallback.isOTA) return nullptr;
    jclass stringClass = env->FindClass("java/lang/String");
    jobjectArray arr = env->NewObjectArray(2, stringClass, nullptr);
    env->SetObjectArrayElement(arr, 0, env->NewStringUTF(fallback.releaseId.c_str()));
    env->SetObjectArrayElement(arr, 1, env->NewStringUTF(fallback.launchAssetPath.c_str()));
    return arr;
  } catch (...) {
    return nullptr;
  }
}

JNIEXPORT jboolean JNICALL Java_com_margelo_nitro_ota_OTAModule_nativeIsLaunchUnconfirmed(
    JNIEnv*,
    jobject,
    jstring releaseId) {
  if (releaseId == nullptr) return JNI_FALSE;
  try {
    const auto text = toString(releaseId);
    return sharedOTAStore().isLaunchUnconfirmed(text) ? JNI_TRUE : JNI_FALSE;
  } catch (...) {
    return JNI_FALSE;
  }
}

JNIEXPORT jobjectArray JNICALL Java_com_margelo_nitro_ota_OTAModule_nativeResolveRunningImage(
    JNIEnv* env,
    jobject,
    jstring name,
    jint displayScale) {
  if (name == nullptr) return nullptr;
  try {
    const auto text = toString(name);
    const auto found = sharedOTAStore().resolveRunningImage(text, displayScale);
    if (!found.has_value()) return nullptr;
    jclass stringClass = env->FindClass("java/lang/String");
    jobjectArray arr = env->NewObjectArray(2, stringClass, nullptr);
    env->SetObjectArrayElement(arr, 0, env->NewStringUTF(found->filePath.c_str()));
    env->SetObjectArrayElement(arr, 1, env->NewStringUTF(std::to_string(found->scale).c_str()));
    return arr;
  } catch (...) {
    return nullptr;
  }
}

JNIEXPORT jboolean JNICALL Java_com_margelo_nitro_ota_OTAModule_nativeHasRunningImage(
    JNIEnv*,
    jobject,
    jstring name) {
  if (name == nullptr) return JNI_FALSE;
  try {
    const auto text = toString(name);
    const bool has = sharedOTAStore().hasRunningImage(text);
    return has ? JNI_TRUE : JNI_FALSE;
  } catch (...) {
    return JNI_FALSE;
  }
}

JNIEXPORT jstring JNICALL Java_com_margelo_nitro_ota_OTAModule_nativeResolveRunningFont(
    JNIEnv* env,
    jobject,
    jstring name) {
  if (name == nullptr) return nullptr;
  try {
    const auto text = toString(name);
    const auto found = sharedOTAStore().resolveRunningFont(text);
    if (!found.has_value()) return nullptr;
    return env->NewStringUTF(found->c_str());
  } catch (...) {
    return nullptr;
  }
}

} // extern "C"
