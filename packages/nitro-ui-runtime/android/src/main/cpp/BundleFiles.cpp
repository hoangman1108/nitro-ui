#include <NitroBundleStorage/BundleStorage.h>
#include <NitroBundleStorage/DirectoryStore.h>
#include <jni.h>
#include <string>

namespace {
std::string path(JNIEnv* env, jstring input) {
  const char* bytes = env->GetStringUTFChars(input, nullptr);
  if (bytes == nullptr) return {};
  std::string result(bytes);
  env->ReleaseStringUTFChars(input, bytes);
  return result;
}
} // namespace

extern "C" JNIEXPORT jboolean JNICALL
Java_com_margelo_nitroui_runtime_BundleFiles_write(JNIEnv* env, jobject, jstring file, jbyteArray contents) {
  const auto destination = path(env, file);
  if (env->ExceptionCheck()) return JNI_FALSE;
  const auto size = env->GetArrayLength(contents);
  auto* bytes = env->GetByteArrayElements(contents, nullptr);
  if (bytes == nullptr) return JNI_FALSE;
  const bool written = nitroBundleWrite(destination.c_str(), bytes, size);
  env->ReleaseByteArrayElements(contents, bytes, JNI_ABORT);
  return written;
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_margelo_nitroui_runtime_BundleFiles_activate(JNIEnv* env, jobject, jstring folder, jstring id, jstring staging) {
  const auto source = path(env, folder);
  if (env->ExceptionCheck()) return JNI_FALSE;
  const auto name = path(env, id);
  if (env->ExceptionCheck()) return JNI_FALSE;
  if (staging == nullptr) return nitroBundleActivate(source.c_str(), name.c_str(), nullptr);
  const auto incoming = path(env, staging);
  if (env->ExceptionCheck()) return JNI_FALSE;
  return nitroBundleActivate(source.c_str(), name.c_str(), incoming.c_str());
}
