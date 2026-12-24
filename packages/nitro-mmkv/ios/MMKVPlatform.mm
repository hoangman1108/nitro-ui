#include <NitroStorage/MMKVPlatform.hpp>

#import <CommonCrypto/CommonDigest.h>
#import <MMKVAppExtension/MMKV.h>
#include <MMKVCore/MMKV.h>

#include <limits>
#include <mutex>
#include <stdexcept>
#include <string>
#include <vector>

namespace margelo::nitro::storage {

void initializeMMKVPlatform() {
  static std::once_flag initialized;
  std::call_once(initialized, [] {
    @autoreleasepool {
      [MMKV initializeMMKV:nil];
    }
  });
}

std::string appGroupMMKVDirectory(const std::string& appGroup) {
  @autoreleasepool {
    NSString* identifier = [NSString stringWithUTF8String:appGroup.c_str()];
    NSURL* container = identifier == nil ? nil : [NSFileManager.defaultManager containerURLForSecurityApplicationGroupIdentifier:identifier];
    if (container == nil) {
      throw std::invalid_argument("The App Group " + appGroup + " is not available. Add it to the App Groups capability of the app and each extension that opens the store.");
    }
    NSURL* directory = [container URLByAppendingPathComponent:@"mmkv" isDirectory:YES];
    const char* path = directory.path.UTF8String;
    if (path == nullptr) {
      throw std::runtime_error("Could not read the App Group MMKV directory path as UTF-8.");
    }
    return std::string(path);
  }
}

std::array<std::uint8_t, 32> digestMMKVId(std::string_view id) {
  if (id.size() > std::numeric_limits<CC_LONG>::max()) {
    throw std::length_error("MMKV ID is too long.");
  }
  std::array<std::uint8_t, CC_SHA256_DIGEST_LENGTH> digest;
  const auto length = static_cast<CC_LONG>(id.size());
  const auto bytes = id.data();
  const auto output = digest.data();
  CC_SHA256(bytes, length, output);
  return digest;
}

// TODO: Use MMKV::allKeys() once the fix for https://github.com/Tencent/MMKV/issues/1707 is released and adopted.
std::vector<std::string> getMMKVPlatformKeys(MMKVStore& store) {
  std::vector<std::string> keys;
  @autoreleasepool {
    NSArray* nativeKeys = store.allKeysObjC();
    keys.reserve(nativeKeys.count);
    for (NSString* key in nativeKeys) {
      const auto* bytes = key.UTF8String;
      if (bytes == nullptr) {
        throw std::runtime_error("Could not read an MMKV key as UTF-8.");
      }
      const auto length = [key lengthOfBytesUsingEncoding:NSUTF8StringEncoding];
      keys.emplace_back(bytes, length);
    }
  }
  return keys;
}

} // namespace margelo::nitro::storage
