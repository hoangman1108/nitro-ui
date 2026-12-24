#include <NitroOTA/OTASha256.hpp>
#include <stdexcept>

namespace margelo::nitro::ota {

Sha256::Sha256() : _context(EVP_MD_CTX_new(), EVP_MD_CTX_free) {
  if (!_context || EVP_DigestInit_ex(_context.get(), EVP_sha256(), nullptr) != 1) {
    throw std::runtime_error("Could not initialize OTA SHA-256.");
  }
}

void Sha256::update(const std::uint8_t* data, std::size_t length) {
  if (EVP_DigestUpdate(_context.get(), data, length) != 1) {
    throw std::runtime_error("Could not update OTA SHA-256.");
  }
}

std::array<std::uint8_t, 32> Sha256::finalize() {
  std::array<std::uint8_t, 32> bytes;
  if (EVP_DigestFinal_ex(_context.get(), bytes.data(), nullptr) != 1) {
    throw std::runtime_error("Could not finalize OTA SHA-256.");
  }
  return bytes;
}

std::array<std::uint8_t, 32> Sha256::digest(const std::uint8_t* data, std::size_t length) {
  Sha256 hasher;
  hasher.update(data, length);
  return hasher.finalize();
}

std::string Sha256::toHex(const std::array<std::uint8_t, 32>& bytes) {
  static constexpr char kHex[] = "0123456789abcdef";
  std::string out(64, '0');
  for (std::size_t i = 0; i < 32; ++i) {
    out[i * 2] = kHex[(bytes[i] >> 4) & 0x0f];
    out[i * 2 + 1] = kHex[bytes[i] & 0x0f];
  }
  return out;
}

std::string Sha256::hex(const std::uint8_t* data, std::size_t length) {
  return toHex(digest(data, length));
}

std::string Sha256::hex(std::string_view text) {
  return hex(reinterpret_cast<const std::uint8_t*>(text.data()), text.size());
}

} // namespace margelo::nitro::ota
