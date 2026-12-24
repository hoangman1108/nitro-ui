#include <NitroOTA/OTAStore.hpp>
#include <cassert>
#include <filesystem>
#include <string>

using namespace margelo::nitro::ota;

// The SDK test passes the installed build identity, the staged manifest and the downloaded objects.
int main(int argc, char** argv) {
  assert(argc == 11 + 4 * 4);
  const std::string root = argv[1];
  OTABinaryIdentity binary{argv[2], argv[3], argv[4], argv[5], argv[6], static_cast<std::uint32_t>(std::stoul(argv[7])), argv[8], {}};
  OTAReleaseRecord release{argv[9], binary.fingerprint, binary.frameworkId, argv[10], {}};
  for (int i = 11; i < argc; i += 4) {
    release.assets.push_back({argv[i], argv[i + 1], std::stoi(argv[i + 2]), argv[i + 3]});
  }
  {
    OTAStore store(root + "/store");
    store.configureBinary(binary);
    std::string error;
    assert(store.stageRawObject(root + "/" + release.launchAssetSha256, release.launchAssetSha256, error));
    for (const auto& asset : release.assets) {
      assert(store.stageRawObject(root + "/" + asset.sha256, asset.sha256, error));
    }
    assert(store.commitStagedRelease(release, error));
    store.collectGarbage();
  }

  OTAStore reopened(root + "/store");
  reopened.configureBinary(binary);
  const auto boot = reopened.resolveBootRelease();
  assert(boot.isOTA && boot.releaseId == release.releaseId);
  for (const auto& asset : release.assets) {
    const auto expected = reopened.objectPath(asset.sha256);
    assert(std::filesystem::exists(expected));
    if (asset.kind == "bitmap") {
      const auto image = reopened.resolveRunningImage(asset.name, asset.scale);
      assert(image && image->scale == asset.scale && image->filePath == expected);
    } else {
      assert(asset.kind == "font");
      assert(reopened.resolveRunningFont(asset.name) == expected);
    }
  }
}
