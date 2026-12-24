#pragma once

#include <NitroModules/ArrayBuffer.hpp>
#include <NitroModules/Promise.hpp>
#include <NitroOTA/HybridOTANativeSpec.hpp>
#include <NitroOTA/NativeOTAReleaseInput.hpp>
#include <NitroOTA/NativeOTAState.hpp>
#include <optional>
#include <string>
#include <vector>

namespace margelo::nitro::ota {

class HybridOTA final : public HybridOTANativeSpec {
public:
  HybridOTA() = default;

  static std::optional<NativeOTAState> getState();
  static bool hasObject(const std::string& sha256);
  static Promise<void> stageRawBytes(const ArrayBuffer& data, const std::string& expectedSha256);
  static Promise<void> stageCompressedLaunchAsset(const ArrayBuffer& gzipData, const std::string& expectedSha256);
  static Promise<void> applyPatchAndStageLaunchAsset(
      const std::string& baseSha256,
      const ArrayBuffer& patchData,
      const std::string& expectedTargetSha256);
  static void commitStagedRelease(const NativeOTAReleaseInput& release);
  static bool confirmLaunchReady();
  static void reportLaunchError(const std::string& source, const std::string& message);
  static void rollbackToEmbedded();
  static bool rollbackToRelease(const std::string& releaseId);
  static bool applyRevocations(const std::vector<std::string>& revokedReleaseIds);
  static double getLastSeenCatalogVersion(const std::string& scopeKey);
  static void updateLastSeenCatalogVersion(const std::string& scopeKey, double version);
  static double collectGarbage();
};

} // namespace margelo::nitro::ota
