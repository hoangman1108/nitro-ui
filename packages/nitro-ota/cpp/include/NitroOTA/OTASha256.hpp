#pragma once

#include <openssl/evp.h>
#include <array>
#include <memory>
#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>

namespace margelo::nitro::ota {

class Sha256 {
public:
  Sha256();
  void update(const std::uint8_t* data, std::size_t length);
  std::array<std::uint8_t, 32> finalize();

  static std::array<std::uint8_t, 32> digest(const std::uint8_t* data, std::size_t length);
  static std::string hex(const std::uint8_t* data, std::size_t length);
  static std::string hex(std::string_view text);
  static std::string toHex(const std::array<std::uint8_t, 32>& bytes);

private:
  std::unique_ptr<EVP_MD_CTX, decltype(&EVP_MD_CTX_free)> _context;
};

} // namespace margelo::nitro::ota
