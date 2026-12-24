#pragma once

#include <cstdint>
#include <string>

namespace margelo::nitro::ota {

struct HbcHeaderInfo {
  bool valid = false;
  std::uint32_t version = 0;
  std::uint32_t fileLength = 0;
  std::string error;
};

/// Validates Hermes HBC magic bytes, version, and header integrity before evaluating any OTA bundle.
HbcHeaderInfo validateHbcFile(const std::string& filePath, std::uint32_t expectedVersion);

} // namespace margelo::nitro::ota
