#include <NitroBundleStorage/BundleStorage.h>
#include <NitroBundleStorage/DirectoryStore.h>
#include <cassert>
#include <filesystem>
#include <fstream>
#include <string>
#include <unistd.h>

namespace fs = std::filesystem;

int main() {
  const auto root = fs::temp_directory_path() / ("debug-store-" + std::to_string(getpid()));
  const auto staging = root / "Staging";
  const auto server = root / "server";
  const auto current = server / "current";
  assert(!nitroBundleActivate(server.c_str(), "unknown", nullptr));
  assert(nitroBundleCreateDirectory(staging.c_str()));
  assert(!nitroBundleActivate(server.c_str(), "missing-manifest", staging.c_str()));
  for (const char* id : {"one", "two", "three"}) {
    assert(nitroBundleCreateDirectory(staging.c_str()));
    assert(nitroBundleWrite((staging / "manifest.json").c_str(), "{}", 2));
    assert(!nitroBundleActivate(server.c_str(), "../escape", staging.c_str()));
    assert(!nitroBundleActivate(server.c_str(), "current", staging.c_str()));
    assert(nitroBundleActivate(server.c_str(), id, staging.c_str()));
    assert(nitroBundleActivate(server.c_str(), id, nullptr));
    std::string selected;
    std::ifstream(current) >> selected;
    assert(selected == id);
  }
  assert(!fs::exists(server / "one"));
  assert(fs::exists(server / "two"));
  assert(fs::exists(server / "three"));
  assert(!fs::exists(root / "escape"));
  fs::remove_all(root);
}
