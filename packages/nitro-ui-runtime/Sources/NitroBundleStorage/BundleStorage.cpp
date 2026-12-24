#include <NitroBundleStorage/BundleStorage.h>

#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <fcntl.h>
#include <string_view>
#include <sys/stat.h>
#include <unistd.h>

namespace fs = std::filesystem;

namespace {
bool commit(const char* staging, const char* destination) {
  if (::rename(staging, destination) != 0) return false;
  // The rename is the commit point. A directory sync error cannot undo it.
  const auto parent = fs::path(destination).parent_path();
  const int fd = ::open(parent.c_str(), O_RDONLY | O_DIRECTORY | O_CLOEXEC);
  if (fd >= 0) {
    ::fsync(fd);
    ::close(fd);
  }
  return true;
}

bool writeAll(int fd, const char* bytes, size_t length) {
  while (length > 0) {
    const auto count = ::write(fd, bytes, length);
    if (count < 0 && errno == EINTR) continue;
    if (count <= 0) return false;
    bytes += count;
    length -= count;
  }
  return ::fsync(fd) == 0;
}
} // namespace

bool nitroBundleValidName(const char* name) {
  std::string_view value(name);
  return !value.empty() && value != "." && value != ".." && value.find('/') == value.npos;
}

bool nitroBundleCreateDirectory(const char* path) {
  std::error_code error;
  fs::create_directories(path, error);
  return !error;
}

bool nitroBundleIsFile(const char* path) {
  struct stat info {};
  return ::lstat(path, &info) == 0 && S_ISREG(info.st_mode);
}

void nitroBundleClearStaging(const char* directory) {
  std::error_code error;
  if (!fs::is_directory(fs::symlink_status(directory, error))) return;
  for (fs::directory_iterator it(directory, error), end; !error && it != end; it.increment(error)) {
    std::error_code ignored;
    fs::remove_all(it->path(), ignored);
  }
}

bool nitroBundlePublish(const char* staging, const char* destination) {
  struct stat info {};
  if (::lstat(destination, &info) == 0 || errno != ENOENT) return false;
  return commit(staging, destination);
}

bool nitroBundleWrite(const char* path, const void* bytes, size_t length) {
  auto temporary = std::string(path) + ".tmp.XXXXXX";
  const int fd = ::mkstemp(temporary.data());
  if (fd < 0) return false;
  const bool written = writeAll(fd, static_cast<const char*>(bytes), length);
  const bool closed = ::close(fd) == 0;
  if (written && closed && commit(temporary.c_str(), path)) return true;
  ::unlink(temporary.c_str());
  return false;
}
