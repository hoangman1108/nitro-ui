#pragma once

#include <jsi/jsi.h>
#include <string>

namespace margelo::nitro::runtime {

using namespace margelo;
using namespace facebook;

// The mapped file must remain unchanged while this buffer is in use.
class MappedFileBuffer final : public jsi::Buffer {
public:
  explicit MappedFileBuffer(const std::string& path);
  MappedFileBuffer(const MappedFileBuffer&) = delete;
  MappedFileBuffer& operator=(const MappedFileBuffer&) = delete;
  ~MappedFileBuffer() override;

  size_t size() const override;
  const uint8_t* data() const override;

private:
  void* _mapping = nullptr;
  size_t _size = 0;
};

} // namespace margelo::nitro::runtime
