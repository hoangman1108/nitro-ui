#include <NitroOTA/HybridOTA.hpp>
#include <NitroOTA/OTAPlatform.hpp>
#include <cerrno>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <fcntl.h>
#include <limits>
#include <mutex>
#include <stdexcept>
#include <unistd.h>
#include <vector>

namespace margelo::nitro::ota {

namespace {

std::mutex gStoreInitMutex;
std::unique_ptr<OTAStore> gSharedStore;

bool writeBufferToFile(const std::string& path, const std::uint8_t* data, std::size_t size) {
  const int fd = ::open(path.c_str(), O_WRONLY | O_CREAT | O_TRUNC, 0644);
  if (fd < 0) return false;
  std::size_t done = 0;
  while (done < size) {
    const ssize_t n = ::write(fd, data + done, size - done);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) {
      ::close(fd);
      ::unlink(path.c_str());
      return false;
    }
    done += static_cast<std::size_t>(n);
  }
  if (::fsync(fd) != 0) {
    ::close(fd);
    ::unlink(path.c_str());
    return false;
  }
  ::close(fd);
  return true;
}

std::vector<std::uint8_t> copyArrayBuffer(const ArrayBuffer& buffer) {
  std::vector<std::uint8_t> copy(buffer.size());
  if (!copy.empty() && buffer.data() != nullptr) {
    std::memcpy(copy.data(), buffer.data(), copy.size());
  }
  return copy;
}

int parseCheckedInt(double value, int minVal, int maxVal, const char* fieldName) {
  if (!std::isfinite(value) || std::floor(value) != value || value < static_cast<double>(minVal) ||
      value > static_cast<double>(maxVal)) {
    throw std::invalid_argument(std::string("Invalid integer value for ") + fieldName + ".");
  }
  return static_cast<int>(value);
}

std::uint64_t parseCheckedNonNegativeU64(double value, const char* fieldName) {
  constexpr double kMaxSafeInteger = 9007199254740991.0; // 2^53 - 1
  if (!std::isfinite(value) || value < 0.0 || value > kMaxSafeInteger || std::floor(value) != value) {
    throw std::invalid_argument(std::string("Invalid non-negative integer value for ") + fieldName + ".");
  }
  return static_cast<std::uint64_t>(value);
}

} // namespace

void initializeOTAStore(const std::string& storageRoot, const OTABinaryIdentity& identity) {
  if (storageRoot.empty()) {
    throw std::runtime_error("OTA storage root directory must not be empty.");
  }
  std::lock_guard<std::mutex> lock(gStoreInitMutex);
  if (gSharedStore == nullptr) {
    auto store = std::make_unique<OTAStore>(storageRoot);
    store->configureBinary(identity);
    gSharedStore = std::move(store);
    return;
  }
  gSharedStore->configureBinary(identity);
}

static OTAStore* availableOTAStore() {
  std::lock_guard<std::mutex> lock(gStoreInitMutex);
  if (gSharedStore == nullptr) {
    const auto identity = platformReadBinaryIdentity();
    if (!identity.isValid()) return nullptr;
    const std::string root = platformDefaultStorageDirectory();
    if (root.empty()) {
      throw std::runtime_error("OTA store has not been initialized with a valid storage directory.");
    }
    auto store = std::make_unique<OTAStore>(root);
    store->configureBinary(identity);
    gSharedStore = std::move(store);
  }
  return gSharedStore.get();
}

OTAStore& sharedOTAStore() {
  auto* store = availableOTAStore();
  if (store == nullptr) throw std::invalid_argument("Incomplete OTA binary identity.");
  return *store;
}

std::optional<NativeOTAState> HybridOTA::getState() {
  auto* store = availableOTAStore();
  if (store == nullptr) return std::nullopt;
  const auto binary = store->getBinaryIdentity();
  const auto state = store->getState();
  return NativeOTAState(
      binary.embeddedBuildId,
      binary.embeddedBaseSha256,
      binary.embeddedBuiltAt,
      binary.channel,
      binary.embeddedAssetNames,
      binary.fingerprint,
      binary.frameworkId,
      static_cast<double>(binary.hbcVersion),
      state.installId,
      static_cast<double>(state.lastSeenCatalogVersion),
      store->getRunningReleaseId(),
      state.activeReleaseId,
      state.stagedReleaseId,
      state.previousHealthyReleaseId,
      launchStateToString(state.launchState),
      static_cast<double>(state.launchAttempts),
      state.failedReleaseIds);
}

bool HybridOTA::hasObject(const std::string& sha256) {
  return sharedOTAStore().hasObject(sha256);
}

Promise<void> HybridOTA::stageRawBytes(const ArrayBuffer& data, const std::string& expectedSha256) {
  auto bytes = copyArrayBuffer(data);
  return Promise<void>::async([bytes = std::move(bytes), expectedSha256]() {
    auto& store = sharedOTAStore();
    if (store.hasObject(expectedSha256)) return;
    const std::string tempPath = store.makeTempPath("raw");
    if (!writeBufferToFile(tempPath, bytes.data(), bytes.size())) {
      throw std::runtime_error("Failed to write raw OTA object to temporary file.");
    }
    std::string error;
    if (!store.stageRawObject(tempPath, expectedSha256, error)) {
      throw std::runtime_error(error);
    }
  });
}

Promise<void> HybridOTA::stageCompressedLaunchAsset(const ArrayBuffer& gzipData, const std::string& expectedSha256) {
  auto bytes = copyArrayBuffer(gzipData);
  return Promise<void>::async([bytes = std::move(bytes), expectedSha256]() {
    auto& store = sharedOTAStore();
    if (store.hasObject(expectedSha256)) return;
    const std::string tempPath = store.makeTempPath("gz");
    if (!writeBufferToFile(tempPath, bytes.data(), bytes.size())) {
      throw std::runtime_error("Failed to write compressed launch asset to temporary file.");
    }
    std::string error;
    if (!store.stageCompressedLaunchAsset(tempPath, expectedSha256, error)) {
      throw std::runtime_error(error);
    }
  });
}

Promise<void> HybridOTA::applyPatchAndStageLaunchAsset(
    const std::string& baseSha256,
    const ArrayBuffer& patchData,
    const std::string& expectedTargetSha256) {
  auto bytes = copyArrayBuffer(patchData);
  return Promise<void>::async([baseSha256, bytes = std::move(bytes), expectedTargetSha256]() {
    auto& store = sharedOTAStore();
    if (store.hasObject(expectedTargetSha256)) return;

    std::unique_ptr<RandomAccessReader> baseReader;
    if (store.hasObject(baseSha256)) {
      auto fileReader = std::make_unique<FileRandomAccessReader>(store.objectPath(baseSha256));
      if (fileReader->isOpen()) baseReader = std::move(fileReader);
    }
    if (baseReader == nullptr) {
      baseReader = platformOpenEmbeddedBaseReader();
    }
    if (baseReader == nullptr) {
      throw std::runtime_error("No local base bundle is available for SHA-256 " + baseSha256 + ".");
    }

    const std::string patchPath = store.makeTempPath("patch");
    if (!writeBufferToFile(patchPath, bytes.data(), bytes.size())) {
      throw std::runtime_error("Failed to write OTA patch to temporary file.");
    }
    std::string error;
    if (!store.applyPatchAndStageLaunchAsset(*baseReader, baseSha256, patchPath, expectedTargetSha256, error)) {
      throw std::runtime_error(error);
    }
  });
}

void HybridOTA::commitStagedRelease(const NativeOTAReleaseInput& release) {
  OTAReleaseRecord record;
  record.releaseId = release.releaseId;
  record.fingerprint = release.fingerprint;
  record.frameworkId = release.frameworkId;
  record.launchAssetSha256 = release.launchAssetSha256;
  record.assets.reserve(release.assets.size());
  for (const auto& asset : release.assets) {
    const int scale = parseCheckedInt(asset.scale, 0, 3, "asset.scale");
    record.assets.push_back(OTAReleaseAssetRecord{
        asset.name,
        asset.kind,
        scale,
        asset.sha256,
    });
  }
  std::string error;
  if (!sharedOTAStore().commitStagedRelease(record, error)) {
    throw std::runtime_error(error);
  }
}

bool HybridOTA::confirmLaunchReady() {
  auto& store = sharedOTAStore();
  const std::string running = store.getRunningReleaseId();
  if (running.empty()) return false;
  return store.confirmLaunchReady(running);
}

void HybridOTA::reportLaunchError(const std::string& /*source*/, const std::string& /*message*/) {
  auto& store = sharedOTAStore();
  if (store.reportUnconfirmedLaunchError()) {
    platformRequestReload();
  }
}

void HybridOTA::rollbackToEmbedded() {
  sharedOTAStore().rollbackToEmbedded();
}

bool HybridOTA::rollbackToRelease(const std::string& releaseId) {
  return sharedOTAStore().rollbackToRelease(releaseId);
}

bool HybridOTA::applyRevocations(const std::vector<std::string>& revokedReleaseIds) {
  return sharedOTAStore().applyRevocations(revokedReleaseIds);
}

double HybridOTA::getLastSeenCatalogVersion(const std::string& scopeKey) {
  return static_cast<double>(sharedOTAStore().getLastSeenCatalogVersion(scopeKey));
}

void HybridOTA::updateLastSeenCatalogVersion(const std::string& scopeKey, double version) {
  const std::uint64_t parsed = parseCheckedNonNegativeU64(version, "catalogVersion");
  sharedOTAStore().updateLastSeenCatalogVersion(scopeKey, parsed);
}

double HybridOTA::collectGarbage() {
  return static_cast<double>(sharedOTAStore().collectGarbage());
}

} // namespace margelo::nitro::ota
