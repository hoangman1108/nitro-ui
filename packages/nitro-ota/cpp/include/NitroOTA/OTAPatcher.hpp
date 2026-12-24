#pragma once

#include <cstddef>
#include <cstdint>
#include <string>

namespace margelo::nitro::ota {

class RandomAccessReader {
public:
  virtual ~RandomAccessReader() = default;
  virtual std::uint64_t size() const = 0;
  virtual bool readAt(std::uint64_t offset, std::uint8_t* destination, std::size_t length) const = 0;
};

class FileRandomAccessReader final : public RandomAccessReader {
public:
  explicit FileRandomAccessReader(const std::string& path);
  ~FileRandomAccessReader() override;
  FileRandomAccessReader(const FileRandomAccessReader&) = delete;
  FileRandomAccessReader& operator=(const FileRandomAccessReader&) = delete;

  bool isOpen() const noexcept { return _fd >= 0; }
  std::uint64_t size() const override { return _size; }
  bool readAt(std::uint64_t offset, std::uint8_t* destination, std::size_t length) const override;

private:
  int _fd = -1;
  std::uint64_t _size = 0;
};

class MemoryRandomAccessReader final : public RandomAccessReader {
public:
  MemoryRandomAccessReader(const std::uint8_t* data, std::uint64_t size) : _data(data), _size(size) {}
  std::uint64_t size() const override { return _size; }
  bool readAt(std::uint64_t offset, std::uint8_t* destination, std::size_t length) const override;

private:
  const std::uint8_t* _data;
  std::uint64_t _size;
};

struct PatchResult {
  bool ok = false;
  std::string sha256;
  std::uint64_t outputSize = 0;
  std::string error;
};

/// Computes SHA-256 hex digest of a RandomAccessReader in bounded 64 KB chunks.
bool computeReaderSha256(const RandomAccessReader& reader, std::string& outHex);

/// Computes SHA-256 hex digest of a file on disk in bounded 64 KB chunks.
bool computeFileSha256(const std::string& path, std::string& outHex);

/// Streams a gzip-compressed file to `outputPath` with bounded RAM and bomb protection, returning SHA-256.
PatchResult decompressGzipFile(
    const std::string& gzipPath,
    const std::string& outputPath,
    std::uint64_t maxOutputBytes = 256ULL * 1024ULL * 1024ULL);

/// Streams a `NOTAPAT1` (`bsdiff-zlib`, flags = 1) binary patch against `baseReader` to `outputPath`,
/// verifying both `expectedBaseSha256` before patching and `expectedTargetSha256` after patching.
PatchResult applyNotapat1Patch(
    const RandomAccessReader& baseReader,
    const std::string& expectedBaseSha256,
    const std::string& patchFilePath,
    const std::string& outputPath,
    const std::string& expectedTargetSha256,
    std::uint64_t maxOutputBytes = 256ULL * 1024ULL * 1024ULL);

} // namespace margelo::nitro::ota
