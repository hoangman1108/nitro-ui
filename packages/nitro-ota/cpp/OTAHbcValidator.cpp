#include <NitroOTA/OTAHbcValidator.hpp>
#include <array>
#include <fstream>

namespace margelo::nitro::ota {

namespace {
// Hermes bytecode magic constant from hermes/BCGen/HBC/BytecodeFileFormat.h (little-endian).
constexpr std::uint64_t kHermesMagic = 0x1f1903c103bc1fc6ULL;
constexpr std::size_t kMinHbcHeaderSize = 128;

std::uint32_t readU32LE(const std::uint8_t* p) {
  return static_cast<std::uint32_t>(p[0]) |
         (static_cast<std::uint32_t>(p[1]) << 8) |
         (static_cast<std::uint32_t>(p[2]) << 16) |
         (static_cast<std::uint32_t>(p[3]) << 24);
}

std::uint64_t readU64LE(const std::uint8_t* p) {
  return static_cast<std::uint64_t>(readU32LE(p)) |
         (static_cast<std::uint64_t>(readU32LE(p + 4)) << 32);
}
} // namespace

HbcHeaderInfo validateHbcFile(const std::string& filePath, std::uint32_t expectedVersion) {
  HbcHeaderInfo info;
  std::ifstream file(filePath, std::ios::binary | std::ios::ate);
  if (!file.is_open()) {
    info.error = "Cannot open HBC file for validation.";
    return info;
  }
  const auto fileSize = file.tellg();
  if (fileSize < static_cast<std::streamoff>(kMinHbcHeaderSize)) {
    info.error = "HBC file is smaller than the minimum Hermes header size.";
    return info;
  }
  file.seekg(0, std::ios::beg);
  std::array<std::uint8_t, 64> header{};
  if (!file.read(reinterpret_cast<char*>(header.data()), static_cast<std::streamsize>(header.size()))) {
    info.error = "Failed to read Hermes bytecode header.";
    return info;
  }

  const std::uint64_t magic = readU64LE(header.data());
  if (magic != kHermesMagic) {
    info.error = "Invalid Hermes bytecode magic header (refusing to evaluate raw JS source as OTA).";
    return info;
  }
  info.version = readU32LE(header.data() + 8);
  // BytecodeFileHeader layout: magic(8), version(4), sourceHash(20), fileLength(4).
  info.fileLength = readU32LE(header.data() + 32);

  if (expectedVersion != 0 && info.version != expectedVersion) {
    info.error = "Hermes bytecode version mismatch: got " + std::to_string(info.version) +
                 ", expected " + std::to_string(expectedVersion) + ".";
    return info;
  }
  if (info.fileLength < kMinHbcHeaderSize || info.fileLength > static_cast<std::uint64_t>(fileSize)) {
    info.error = "Hermes bytecode header fileLength is invalid or truncated.";
    return info;
  }

  info.valid = true;
  return info;
}

} // namespace margelo::nitro::ota
