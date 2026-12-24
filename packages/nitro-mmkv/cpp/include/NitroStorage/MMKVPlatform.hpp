#pragma once

#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

#if defined(__APPLE__)
namespace mmkv {
class MMKV;
}
#else
class MMKV;
#endif

namespace margelo::nitro::storage {

#if defined(__APPLE__)
using MMKVStore = ::mmkv::MMKV;
#else
using MMKVStore = ::MMKV;
#endif

#if defined(__APPLE__)
std::vector<std::string> getMMKVPlatformKeys(MMKVStore& store);
#endif

void initializeMMKVPlatform();
// The directory for stores in an App Group's shared container. Throws if the group isn't available.
std::string appGroupMMKVDirectory(const std::string& appGroup);
std::array<std::uint8_t, 32> digestMMKVId(std::string_view id);

#if defined(__ANDROID__)
std::string_view encodeMMKVString(std::string_view value, std::string& encoded);
void decodeMMKVString(std::string& value);
#else
inline std::string_view encodeMMKVString(std::string_view value, std::string&) {
  return value;
}
inline void decodeMMKVString(std::string&) {}
#endif

} // namespace margelo::nitro::storage
