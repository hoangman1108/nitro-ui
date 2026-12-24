#include <NitroBundleStorage/BundleStorage.h>
#include <NitroBundleStorage/DirectoryStore.h>
#include <filesystem>
#include <fstream>
#include <mutex>
#include <string>

namespace fs = std::filesystem;

bool nitroBundleActivate(const char* folder, const char* id, const char* staging) {
  // A download can finish while a different session is saving its bundle.
  static std::mutex publication;
  std::lock_guard lock(publication);
  const std::string name(id);
  if (!nitroBundleValidName(id) || name == "current") return false;
  const fs::path source(folder);
  const auto target = source / name;
  const auto current = source / "current";
  if (staging != nullptr) {
    const fs::path incoming(staging);
    if (!nitroBundleIsFile((incoming / "manifest.json").c_str())) return false;
    if (!nitroBundleCreateDirectory(folder)) return false;
    if (!nitroBundlePublish(staging, target.c_str())) return false;
  } else if (!nitroBundleIsFile((target / "manifest.json").c_str())) {
    return false;
  }

  std::ifstream pointer(current);
  const std::string previous(std::istreambuf_iterator<char>{pointer}, {});
  if (previous == name) return true;
  if (!nitroBundleWrite(current.c_str(), id, name.size())) return false;

  // Keep the previous directory while a runtime may still map it.
  std::error_code error;
  for (fs::directory_iterator it(source, error), end; !error && it != end; it.increment(error)) {
    const auto& path = it->path();
    if (path == target || path.filename() == previous) continue;
    std::error_code ignored;
    if (it->is_directory(ignored)) fs::remove_all(path, ignored);
  }
  return true;
}
