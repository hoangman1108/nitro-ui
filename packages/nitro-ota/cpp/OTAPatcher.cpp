#include <NitroOTA/OTAPatcher.hpp>
#include <NitroOTA/OTASha256.hpp>
#include <algorithm>
#include <array>
#include <cerrno>
#include <cstring>
#include <fcntl.h>
#include <limits>
#include <sys/stat.h>
#include <unistd.h>
#include <vector>
#include <zlib.h>

namespace margelo::nitro::ota {

namespace {

constexpr std::size_t kChunkSize = 16384;
constexpr std::size_t kHeaderSize = 32;
constexpr std::uint32_t kFlagZlib = 1;
constexpr char kPatchMagic[8] = {'N', 'O', 'T', 'A', 'P', 'A', 'T', '1'};

std::uint32_t readU32LE(const std::uint8_t* p) {
  return static_cast<std::uint32_t>(p[0]) |
         (static_cast<std::uint32_t>(p[1]) << 8) |
         (static_cast<std::uint32_t>(p[2]) << 16) |
         (static_cast<std::uint32_t>(p[3]) << 24);
}

std::int32_t readI32LE(const std::uint8_t* p) {
  std::uint32_t u = readU32LE(p);
  std::int32_t s = 0;
  std::memcpy(&s, &u, sizeof(s));
  return s;
}

std::uint64_t readU64LE(const std::uint8_t* p) {
  return static_cast<std::uint64_t>(readU32LE(p)) |
         (static_cast<std::uint64_t>(readU32LE(p + 4)) << 32);
}

ssize_t readRetry(int fd, std::uint8_t* buffer, std::size_t length) {
  while (true) {
    const ssize_t n = ::read(fd, buffer, length);
    if (n < 0 && errno == EINTR) continue;
    return n;
  }
}

ssize_t preadRetry(int fd, std::uint8_t* buffer, std::size_t length, std::uint64_t offset) {
  while (true) {
    const ssize_t n = ::pread(fd, buffer, length, static_cast<off_t>(offset));
    if (n < 0 && errno == EINTR) continue;
    return n;
  }
}

bool preadExact(int fd, std::uint8_t* buffer, std::size_t length, std::uint64_t offset) {
  std::size_t done = 0;
  while (done < length) {
    const ssize_t n = preadRetry(fd, buffer + done, length - done, offset + done);
    if (n <= 0) return false;
    done += static_cast<std::size_t>(n);
  }
  return true;
}

bool writeAll(int fd, const std::uint8_t* data, std::size_t length) {
  std::size_t written = 0;
  while (written < length) {
    const ssize_t n = ::write(fd, data + written, length - written);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return false;
    written += static_cast<std::size_t>(n);
  }
  return true;
}

bool checkedAddI64(std::int64_t a, std::int64_t b, std::int64_t& out) {
  return !__builtin_add_overflow(a, b, &out);
}

class ZlibSectionReader {
public:
  ZlibSectionReader(int fd, std::uint64_t startOffset, std::uint64_t compressedSize)
      : _fd(fd), _offset(startOffset), _remaining(compressedSize) {
    _stream.zalloc = Z_NULL;
    _stream.zfree = Z_NULL;
    _stream.opaque = Z_NULL;
    _initialized = (inflateInit(&_stream) == Z_OK);
  }

  ~ZlibSectionReader() {
    if (_initialized) inflateEnd(&_stream);
  }

  ZlibSectionReader(const ZlibSectionReader&) = delete;
  ZlibSectionReader& operator=(const ZlibSectionReader&) = delete;

  bool isInitialized() const noexcept { return _initialized; }

  bool readExact(std::uint8_t* destination, std::size_t length) {
    if (!_initialized) return false;
    std::size_t produced = 0;
    while (produced < length) {
      if (_stream.avail_in == 0 && _remaining > 0) {
        const std::size_t toRead = static_cast<std::size_t>(std::min<std::uint64_t>(_remaining, _inBuf.size()));
        const ssize_t n = preadRetry(_fd, _inBuf.data(), toRead, _offset);
        if (n <= 0) return false;
        _offset += static_cast<std::uint64_t>(n);
        _remaining -= static_cast<std::uint64_t>(n);
        _stream.next_in = _inBuf.data();
        _stream.avail_in = static_cast<uInt>(n);
      }

      _stream.next_out = destination + produced;
      _stream.avail_out = static_cast<uInt>(length - produced);
      const uInt beforeOut = _stream.avail_out;
      const int ret = inflate(&_stream, Z_NO_FLUSH);
      produced += static_cast<std::size_t>(beforeOut - _stream.avail_out);
      if (ret == Z_STREAM_END) {
        _ended = true;
        return produced == length;
      }
      if (ret != Z_OK) {
        return false;
      }
      if (_stream.avail_in == 0 && _remaining == 0 && produced < length) {
        return false;
      }
    }
    return true;
  }

  bool verifyAtEnd() {
    if (!_initialized) return false;
    if (_ended) return _remaining == 0 && _stream.avail_in == 0;
    std::uint8_t dummy = 0;
    while (!_ended) {
      if (_stream.avail_in == 0 && _remaining > 0) {
        const std::size_t toRead = static_cast<std::size_t>(std::min<std::uint64_t>(_remaining, _inBuf.size()));
        const ssize_t n = preadRetry(_fd, _inBuf.data(), toRead, _offset);
        if (n <= 0) return false;
        _offset += static_cast<std::uint64_t>(n);
        _remaining -= static_cast<std::uint64_t>(n);
        _stream.next_in = _inBuf.data();
        _stream.avail_in = static_cast<uInt>(n);
      }
      _stream.next_out = &dummy;
      _stream.avail_out = 1;
      const int ret = inflate(&_stream, Z_NO_FLUSH);
      if (_stream.avail_out == 0) {
        // Unexpected trailing decompressed bytes.
        return false;
      }
      if (ret == Z_STREAM_END) {
        _ended = true;
        return _remaining == 0 && _stream.avail_in == 0;
      }
      if (ret != Z_OK) return false;
    }
    return true;
  }

  bool isEnded() const noexcept { return _ended; }

private:
  int _fd = -1;
  std::uint64_t _offset = 0;
  std::uint64_t _remaining = 0;
  z_stream _stream{};
  std::array<std::uint8_t, kChunkSize> _inBuf{};
  bool _initialized = false;
  bool _ended = false;
};

} // namespace

FileRandomAccessReader::FileRandomAccessReader(const std::string& path) {
  _fd = ::open(path.c_str(), O_RDONLY);
  if (_fd >= 0) {
    struct stat st{};
    if (::fstat(_fd, &st) == 0 && st.st_size >= 0) {
      _size = static_cast<std::uint64_t>(st.st_size);
    } else {
      ::close(_fd);
      _fd = -1;
    }
  }
}

FileRandomAccessReader::~FileRandomAccessReader() {
  if (_fd >= 0) ::close(_fd);
}

bool FileRandomAccessReader::readAt(std::uint64_t offset, std::uint8_t* destination, std::size_t length) const {
  if (_fd < 0 || offset > _size || length > _size - offset) return false;
  return preadExact(_fd, destination, length, offset);
}

bool MemoryRandomAccessReader::readAt(std::uint64_t offset, std::uint8_t* destination, std::size_t length) const {
  if (offset > _size || length > _size - offset) return false;
  if (length > 0) std::memcpy(destination, _data + offset, length);
  return true;
}

bool computeReaderSha256(const RandomAccessReader& reader, std::string& outHex) {
  Sha256 hasher;
  std::array<std::uint8_t, 65536> buf{};
  std::uint64_t offset = 0;
  const std::uint64_t total = reader.size();
  while (offset < total) {
    const std::size_t take = static_cast<std::size_t>(std::min<std::uint64_t>(buf.size(), total - offset));
    if (!reader.readAt(offset, buf.data(), take)) return false;
    hasher.update(buf.data(), take);
    offset += take;
  }
  outHex = Sha256::toHex(hasher.finalize());
  return true;
}

bool computeFileSha256(const std::string& path, std::string& outHex) {
  FileRandomAccessReader reader(path);
  if (!reader.isOpen()) return false;
  return computeReaderSha256(reader, outHex);
}

PatchResult decompressGzipFile(
    const std::string& gzipPath,
    const std::string& outputPath,
    std::uint64_t maxOutputBytes) {
  PatchResult result;
  const int inFd = ::open(gzipPath.c_str(), O_RDONLY);
  if (inFd < 0) {
    result.error = "Cannot open gzip input file.";
    return result;
  }
  const int outFd = ::open(outputPath.c_str(), O_WRONLY | O_CREAT | O_TRUNC, 0644);
  if (outFd < 0) {
    ::close(inFd);
    result.error = "Cannot open decompression output file.";
    return result;
  }

  z_stream stream{};
  if (inflateInit2(&stream, 16 + MAX_WBITS) != Z_OK) {
    ::close(inFd);
    ::close(outFd);
    result.error = "Failed to initialize zlib gzip decompressor.";
    return result;
  }

  std::array<std::uint8_t, kChunkSize> inBuf{};
  std::array<std::uint8_t, kChunkSize> outBuf{};
  Sha256 hasher;
  std::uint64_t writtenTotal = 0;
  bool streamEnded = false;

  while (!streamEnded) {
    const ssize_t n = readRetry(inFd, inBuf.data(), inBuf.size());
    if (n < 0) {
      result.error = "I/O error reading gzip input.";
      break;
    }
    if (n == 0) {
      result.error = "Truncated gzip input stream.";
      break;
    }
    stream.next_in = inBuf.data();
    stream.avail_in = static_cast<uInt>(n);
    while (!streamEnded) {
      stream.next_out = outBuf.data();
      stream.avail_out = static_cast<uInt>(outBuf.size());
      const int ret = inflate(&stream, Z_NO_FLUSH);
      const std::size_t produced = outBuf.size() - stream.avail_out;
      if (produced > 0) {
        if (writtenTotal + produced > maxOutputBytes) {
          result.error = "Decompressed gzip output exceeds safety limit.";
          goto cleanup;
        }
        if (!writeAll(outFd, outBuf.data(), produced)) {
          result.error = "I/O error writing decompressed output.";
          goto cleanup;
        }
        hasher.update(outBuf.data(), produced);
        writtenTotal += produced;
      }
      if (ret == Z_STREAM_END) {
        streamEnded = true;
      } else if (ret == Z_BUF_ERROR) {
        break;
      } else if (ret != Z_OK) {
        result.error = "Corrupt gzip stream.";
        goto cleanup;
      } else if (stream.avail_in == 0 && stream.avail_out > 0) {
        break;
      }
    }
  }

  if (streamEnded) {
    // Reject trailing bytes after the gzip member.
    std::uint8_t trailing = 0;
    if (stream.avail_in > 0 || readRetry(inFd, &trailing, 1) != 0) {
      result.error = "Trailing data found after gzip stream.";
    } else if (::fsync(outFd) != 0) {
      result.error = "fsync failed on decompressed output.";
    } else {
      result.ok = true;
      result.outputSize = writtenTotal;
      result.sha256 = Sha256::toHex(hasher.finalize());
    }
  }

cleanup:
  inflateEnd(&stream);
  ::close(inFd);
  ::close(outFd);
  if (!result.ok) ::unlink(outputPath.c_str());
  return result;
}

PatchResult applyNotapat1Patch(
    const RandomAccessReader& baseReader,
    const std::string& expectedBaseSha256,
    const std::string& patchFilePath,
    const std::string& outputPath,
    const std::string& expectedTargetSha256,
    std::uint64_t maxOutputBytes) {
  PatchResult result;

  std::string actualBaseSha256;
  if (!computeReaderSha256(baseReader, actualBaseSha256)) {
    result.error = "Failed to hash base bundle.";
    return result;
  }
  if (!expectedBaseSha256.empty() && actualBaseSha256 != expectedBaseSha256) {
    result.error = "Base bundle SHA-256 mismatch before patching.";
    return result;
  }

  const int patchFd = ::open(patchFilePath.c_str(), O_RDONLY);
  if (patchFd < 0) {
    result.error = "Cannot open patch file.";
    return result;
  }

  struct stat st{};
  if (::fstat(patchFd, &st) != 0 || st.st_size < static_cast<off_t>(kHeaderSize)) {
    ::close(patchFd);
    result.error = "Patch file is missing or truncated.";
    return result;
  }
  const std::uint64_t patchFileSize = static_cast<std::uint64_t>(st.st_size);

  std::array<std::uint8_t, kHeaderSize> header{};
  if (!preadExact(patchFd, header.data(), kHeaderSize, 0)) {
    ::close(patchFd);
    result.error = "Failed to read patch header.";
    return result;
  }
  if (std::memcmp(header.data(), kPatchMagic, 8) != 0) {
    ::close(patchFd);
    result.error = "Unrecognized patch magic header.";
    return result;
  }

  const std::uint64_t targetSize = readU64LE(header.data() + 8);
  const std::uint32_t ctrlSize = readU32LE(header.data() + 16);
  const std::uint32_t diffSize = readU32LE(header.data() + 20);
  const std::uint32_t extraSize = readU32LE(header.data() + 24);
  const std::uint32_t flags = readU32LE(header.data() + 28);

  if (flags != kFlagZlib) {
    ::close(patchFd);
    result.error = "Unsupported NOTAPAT1 compression flags (expected zlib).";
    return result;
  }
  if (targetSize > maxOutputBytes) {
    ::close(patchFd);
    result.error = "Patch target size exceeds safety limit.";
    return result;
  }
  const std::uint64_t expectedFileSize =
      static_cast<std::uint64_t>(kHeaderSize) + ctrlSize + diffSize + extraSize;
  if (patchFileSize != expectedFileSize) {
    ::close(patchFd);
    result.error = "Patch file size does not match header section lengths.";
    return result;
  }

  const int outFd = ::open(outputPath.c_str(), O_WRONLY | O_CREAT | O_TRUNC, 0644);
  if (outFd < 0) {
    ::close(patchFd);
    result.error = "Cannot open patch output file.";
    return result;
  }

  const std::uint64_t ctrlOffset = static_cast<std::uint64_t>(kHeaderSize);
  const std::uint64_t diffOffset = ctrlOffset + static_cast<std::uint64_t>(ctrlSize);
  const std::uint64_t extraOffset = diffOffset + static_cast<std::uint64_t>(diffSize);

  ZlibSectionReader ctrl(patchFd, ctrlOffset, ctrlSize);
  ZlibSectionReader diff(patchFd, diffOffset, diffSize);
  ZlibSectionReader extra(patchFd, extraOffset, extraSize);

  if (!ctrl.isInitialized() || !diff.isInitialized() || !extra.isInitialized()) {
    ::close(patchFd);
    ::close(outFd);
    ::unlink(outputPath.c_str());
    result.error = "Failed to initialize zlib patch streams.";
    return result;
  }

  std::array<std::uint8_t, kChunkSize> diffBuf{};
  std::array<std::uint8_t, kChunkSize> baseBuf{};
  std::array<std::uint8_t, kChunkSize> extraBuf{};
  Sha256 hasher;

  std::int64_t oldPos = 0;
  std::uint64_t newPos = 0;
  const std::uint64_t oldSize = baseReader.size();
  const std::uint64_t maxTuples = std::max<std::uint64_t>(1024, targetSize + 64);
  std::uint64_t tupleCount = 0;
  std::uint32_t consecutiveZeroProgress = 0;

  while (newPos < targetSize) {
    if (++tupleCount > maxTuples) {
      result.error = "Patch control stream exceeded maximum tuple count.";
      goto fail;
    }
    std::array<std::uint8_t, 12> tuple{};
    if (!ctrl.readExact(tuple.data(), tuple.size())) {
      result.error = "Unexpected end of patch control stream.";
      goto fail;
    }
    const std::uint32_t addLen = readU32LE(tuple.data());
    const std::uint32_t copyLen = readU32LE(tuple.data() + 4);
    const std::int32_t seekOffset = readI32LE(tuple.data() + 8);

    if (addLen == 0 && copyLen == 0) {
      consecutiveZeroProgress += 1;
      if (seekOffset == 0 || consecutiveZeroProgress > 1) {
        result.error = "Patch contains redundant zero-progress control tuples.";
        goto fail;
      }
    } else {
      consecutiveZeroProgress = 0;
    }

    if (static_cast<std::uint64_t>(addLen) > targetSize - newPos) {
      result.error = "Patch add segment overflows target size.";
      goto fail;
    }
    std::uint32_t addRemaining = addLen;
    while (addRemaining > 0) {
      const std::size_t chunk = std::min<std::size_t>(addRemaining, kChunkSize);
      if (!diff.readExact(diffBuf.data(), chunk)) {
        result.error = "Unexpected end of patch diff stream.";
        goto fail;
      }
      for (std::size_t i = 0; i < chunk; ++i) baseBuf[i] = 0;
      std::int64_t segEnd = 0;
      if (!checkedAddI64(oldPos, static_cast<std::int64_t>(chunk), segEnd)) {
        result.error = "Patch base cursor overflow during diff segment.";
        goto fail;
      }
      // Read overlapping range of [oldPos, oldPos + chunk) that falls within [0, oldSize).
      const std::int64_t segStart = oldPos;
      const std::int64_t clampedStart = std::max<std::int64_t>(0, segStart);
      const std::int64_t clampedEnd = std::min<std::int64_t>(
          static_cast<std::int64_t>(std::min<std::uint64_t>(oldSize, static_cast<std::uint64_t>(std::numeric_limits<std::int64_t>::max()))),
          segEnd);
      if (clampedEnd > clampedStart) {
        const std::size_t dstOffset = static_cast<std::size_t>(clampedStart - segStart);
        const std::size_t readLen = static_cast<std::size_t>(clampedEnd - clampedStart);
        if (!baseReader.readAt(static_cast<std::uint64_t>(clampedStart), baseBuf.data() + dstOffset, readLen)) {
          result.error = "Failed reading base bundle during patch.";
          goto fail;
        }
      }
      for (std::size_t i = 0; i < chunk; ++i) {
        diffBuf[i] = static_cast<std::uint8_t>((baseBuf[i] + diffBuf[i]) & 0xffu);
      }
      if (!writeAll(outFd, diffBuf.data(), chunk)) {
        result.error = "Failed writing patched output.";
        goto fail;
      }
      hasher.update(diffBuf.data(), chunk);
      oldPos = segEnd;
      newPos += chunk;
      addRemaining -= static_cast<std::uint32_t>(chunk);
    }

    if (static_cast<std::uint64_t>(copyLen) > targetSize - newPos) {
      result.error = "Patch extra segment overflows target size.";
      goto fail;
    }
    std::uint32_t copyRemaining = copyLen;
    while (copyRemaining > 0) {
      const std::size_t chunk = std::min<std::size_t>(copyRemaining, kChunkSize);
      if (!extra.readExact(extraBuf.data(), chunk)) {
        result.error = "Unexpected end of patch extra stream.";
        goto fail;
      }
      if (!writeAll(outFd, extraBuf.data(), chunk)) {
        result.error = "Failed writing extra bytes to patched output.";
        goto fail;
      }
      hasher.update(extraBuf.data(), chunk);
      newPos += chunk;
      copyRemaining -= static_cast<std::uint32_t>(chunk);
    }

    std::int64_t nextOldPos = 0;
    if (!checkedAddI64(oldPos, static_cast<std::int64_t>(seekOffset), nextOldPos)) {
      result.error = "Patch base cursor overflow during seek.";
      goto fail;
    }
    oldPos = nextOldPos;
  }

  if (!ctrl.verifyAtEnd() || !diff.verifyAtEnd() || !extra.verifyAtEnd()) {
    result.error = "Trailing data remained in patch streams.";
    goto fail;
  }

  if (::fsync(outFd) != 0) {
    result.error = "fsync failed on patched output.";
    goto fail;
  }

  {
    const std::string outputSha256 = Sha256::toHex(hasher.finalize());
    if (!expectedTargetSha256.empty() && outputSha256 != expectedTargetSha256) {
      result.error = "Patched output SHA-256 mismatch (expected " + expectedTargetSha256 + ", got " + outputSha256 + ").";
      goto fail;
    }
    result.ok = true;
    result.outputSize = newPos;
    result.sha256 = outputSha256;
  }

  ::close(patchFd);
  ::close(outFd);
  return result;

fail:
  ::close(patchFd);
  ::close(outFd);
  ::unlink(outputPath.c_str());
  return result;
}

} // namespace margelo::nitro::ota
