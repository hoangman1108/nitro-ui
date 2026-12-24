#include <NitroBundleStorage/BundleStorage.h>
#include <cassert>
#include <filesystem>
#include <fstream>
#include <string>
#include <thread>
#include <unistd.h>

namespace fs = std::filesystem;

static std::string read(const fs::path& path) {
  std::ifstream input(path);
  return {std::istreambuf_iterator<char>(input), {}};
}

int main() {
  const auto root = fs::temp_directory_path() / ("nitro-storage-" + std::to_string(getpid()));
  const auto dev = root / "NitroUIDev" / "Store";
  const auto ota = root / "NitroOTA";
  const auto pending = dev / "Staging" / "new";
  const auto current = dev / "current";
  const auto object = ota / "objects" / "same-id";
  assert(nitroBundleCreateDirectory(pending.c_str()));
  assert(nitroBundleCreateDirectory(object.parent_path().c_str()));
  assert(nitroBundleWrite(object.c_str(), "ota", 3));
  assert(nitroBundleWrite((pending / "app.js").c_str(), "dev", 3));
  assert(nitroBundlePublish(pending.c_str(), (dev / "same-id").c_str()));
  assert(nitroBundleIsFile((dev / "same-id/app.js").c_str()));
  assert(nitroBundleWrite(current.c_str(), "same-id", 7));
  assert(!nitroBundlePublish(current.c_str(), object.c_str()));
  assert(!nitroBundleWrite((dev / "same-id").c_str(), "bad", 3));
  assert(read(current) == "same-id");
  assert(read(dev / "same-id/app.js") == "dev");
  assert(nitroBundleCreateDirectory(pending.c_str()));
  fs::create_directory_symlink(ota, pending / "link");
  nitroBundleClearStaging((dev / "Staging").c_str());
  assert(!fs::exists(pending));
  assert(read(object) == "ota");
  for (const char* name : {"", ".", "..", "/abs", "../other", "a/b"}) assert(!nitroBundleValidName(name));
  const std::string first(32768, 'a');
  const std::string second(32768, 'b');
  assert(nitroBundleWrite(current.c_str(), first.data(), first.size()));
  std::thread writer([&] {
    for (int i = 0; i < 10; ++i) {
      const auto& data = i % 2 == 0 ? second : first;
      assert(nitroBundleWrite(current.c_str(), data.data(), data.size()));
    }
  });
  for (int i = 0; i < 100; ++i) {
    auto snapshot = read(current);
    assert(snapshot == first || snapshot == second);
  }
  writer.join();
  for (const auto& entry : fs::directory_iterator(dev)) assert(entry.path().filename().string().find(".tmp.") == std::string::npos);
  fs::remove_all(root);
}
