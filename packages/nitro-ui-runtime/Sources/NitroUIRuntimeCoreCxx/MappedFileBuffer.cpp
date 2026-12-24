#include "MappedFileBuffer.hpp"
#include <cerrno>
#include <cstdio>
#include <limits>
#include <memory>
#include <sys/mman.h>
#include <sys/stat.h>
#include <system_error>
#include <unistd.h>

namespace margelo::nitro::runtime {

using namespace margelo;
using namespace facebook;

MappedFileBuffer::MappedFileBuffer(const std::string& path) {
  const auto file = std::unique_ptr<FILE, decltype(&std::fclose)>(std::fopen(path.c_str(), "rb"), &std::fclose);
  if (!file) {
    throw std::system_error(errno, std::generic_category(), "Could not open " + path);
  }

  struct stat metadata{};
  const auto descriptor = fileno(file.get());
  if (fstat(descriptor, &metadata) != 0) {
    throw std::system_error(errno, std::generic_category(), "Could not stat " + path);
  }
  if (!S_ISREG(metadata.st_mode)) {
    throw std::system_error(EINVAL, std::generic_category(), "Not a regular file: " + path);
  }
  if (metadata.st_size < 0 || static_cast<uintmax_t>(metadata.st_size) > std::numeric_limits<size_t>::max()) {
    throw std::system_error(EFBIG, std::generic_category(), "File is too large: " + path);
  }

  _size = static_cast<size_t>(metadata.st_size);
  if (_size == 0) {
    return;
  }

  _mapping = mmap(nullptr, _size, PROT_READ, MAP_PRIVATE, descriptor, 0);
  if (_mapping == MAP_FAILED) {
    throw std::system_error(errno, std::generic_category(), "Could not map " + path);
  }
  // Closing the file does not invalidate the mapping.
}

MappedFileBuffer::~MappedFileBuffer() {
  if (_size != 0) {
    munmap(_mapping, _size);
  }
}

size_t MappedFileBuffer::size() const {
  return _size;
}

const uint8_t* MappedFileBuffer::data() const {
  static constexpr uint8_t empty = 0;
  return _size == 0 ? &empty : static_cast<const uint8_t*>(_mapping);
}

} // namespace margelo::nitro::runtime
