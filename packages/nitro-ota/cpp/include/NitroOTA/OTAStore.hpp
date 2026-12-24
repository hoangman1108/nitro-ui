#pragma once

#include <NitroOTA/OTAPatcher.hpp>
#include <cstdint>
#include <map>
#include <mutex>
#include <optional>
#include <set>
#include <string>
#include <vector>

namespace margelo::nitro::ota {

enum class OTALaunchState {
  Embedded,
  Staged,
  Launching,
  Healthy,
};

struct OTABinaryIdentity {
  std::string embeddedBuildId;
  std::string embeddedBaseSha256;
  std::string embeddedBuiltAt;
  std::string fingerprint;
  std::string frameworkId;
  std::uint32_t hbcVersion = 0;
  std::string channel;
  std::vector<std::string> embeddedAssetNames;

  bool isValid() const {
    return !embeddedBuildId.empty() && !embeddedBaseSha256.empty() && !embeddedBuiltAt.empty() &&
           !fingerprint.empty() && !frameworkId.empty() && hbcVersion > 0;
  }
};

struct OTAReleaseAssetRecord {
  std::string name;
  std::string kind; // "bitmap" | "font"
  int scale = 0;    // 1, 2, 3 for bitmap; 0 for font
  std::string sha256;
};

struct OTAReleaseRecord {
  std::string releaseId;
  std::string fingerprint;
  std::string frameworkId;
  std::string launchAssetSha256;
  std::vector<OTAReleaseAssetRecord> assets;
};

struct OTAStoreState {
  std::string embeddedBuildId;
  std::string fingerprint;
  std::string installId;
  std::uint64_t lastSeenCatalogVersion = 0;
  std::map<std::string, std::uint64_t> catalogVersions;
  std::string activeReleaseId;
  std::string stagedReleaseId;
  std::string previousHealthyReleaseId;
  std::string launchingReleaseId;
  OTALaunchState launchState = OTALaunchState::Embedded;
  std::uint32_t launchAttempts = 0;
  std::vector<std::string> failedReleaseIds;

  bool operator==(const OTAStoreState&) const = default;
  bool isFailed(const std::string& releaseId) const;
  void markFailed(const std::string& releaseId);
  void removeRelease(const std::string& releaseId);
};

struct OTABootSelection {
  bool isOTA = false;
  std::string releaseId;
  std::string launchAssetPath;
  std::string launchAssetSha256;
};

struct OTAResolvedBitmap {
  std::string filePath;
  int scale = 1;
};

/**
 * Thread-safe, mmap-safe, crash-resilient OTA Content-Addressed Store and rollback state machine.
 */
class OTAStore {
public:
  explicit OTAStore(std::string rootDirectory);

  /// Configures the running native binary's identity; resets stale active/staged releases on store upgrades.
  void configureBinary(const OTABinaryIdentity& identity);

  OTABinaryIdentity getBinaryIdentity() const;
  OTAStoreState getState() const;

  /// Returns the current in-process running release ID (empty when booted from embedded).
  std::string getRunningReleaseId() const;

  /// Returns true iff `releaseId` is the currently running unconfirmed OTA launch.
  bool isLaunchUnconfirmed(const std::string& releaseId) const;

  /// Resolves which release should boot and loads its asset lookup table into memory.
  /// When `countAttempt` is true (normal foreground boot, not iOS prewarm), persists the
  /// boot attempt before returning so native crashes during eval or mount cannot loop forever.
  OTABootSelection resolveBootRelease(bool countAttempt = true);

  /// Drops the in-process OTA selection if the host discards a recovery candidate and starts embedded.
  void willBootEmbedded();

  /// Called once per foreground launch (skipped during iOS prewarming / background-only wakes).
  /// Returns true if the attempt could not be saved or exceeded the crash budget (caller should reload).
  bool notifyForegroundLaunch(const std::string& releaseId);

  /// Marks the currently running OTA release as healthy, promoting it to active.
  bool confirmLaunchReady(const std::string& releaseId);

  /// Records a launch or pre-confirm failure, blocklists the release, and selects a fallback release (or embedded).
  OTABootSelection recordLaunchFailure(const std::string& releaseId);

  /// Atomically checks if the running release is still unconfirmed, records failure if so, and returns true when caller should reload.
  bool reportUnconfirmedLaunchError();

  /// Explicitly reverts active, staged, previous-healthy, and launching pointers to the embedded binary.
  void rollbackToEmbedded();

  /// Stages a specific cached healthy release for rollback, returning false if unavailable or invalid.
  bool rollbackToRelease(const std::string& releaseId);

  /// Blocks revoked local releases and clears any matching staged/active/previousHealthy pointers.
  /// Returns true when the currently running release was revoked so the caller should trigger reload.
  bool applyRevocations(const std::vector<std::string>& revokedReleaseIds);

  /// Returns the monotonic catalog version recorded for `scopeKey` (e.g. `channel:fingerprint`).
  std::uint64_t getLastSeenCatalogVersion(const std::string& scopeKey) const;

  /// Persists the monotonic catalog version seen from a verified signed catalog for `scopeKey`.
  void updateLastSeenCatalogVersion(const std::string& scopeKey, std::uint64_t version);

  /// Checks whether a write-once CAS object exists on disk.
  bool hasObject(const std::string& sha256) const;
  std::string objectPath(const std::string& sha256) const;

  /// Verifies SHA-256 of `sourceTempPath` and commits it write-once into `objects/<sha256>`.
  bool stageRawObject(const std::string& sourceTempPath, const std::string& expectedSha256, std::string& error);

  /// Decompresses a gzip launch asset, validates HBC magic/version + SHA-256, and stores write-once.
  bool stageCompressedLaunchAsset(
      const std::string& gzipTempPath,
      const std::string& expectedSha256,
      std::string& error);

  /// Applies a `NOTAPAT1` patch against `baseReader`, validates HBC magic/version + SHA-256, and stores write-once.
  bool applyPatchAndStageLaunchAsset(
      const RandomAccessReader& baseReader,
      const std::string& expectedBaseSha256,
      const std::string& patchTempPath,
      const std::string& expectedTargetSha256,
      std::string& error);

  /// Persists a release manifest and sets it as `stagedReleaseId` after verifying all referenced objects exist.
  bool commitStagedRelease(const OTAReleaseRecord& release, std::string& error);

  /// Thread-safe asset lookups against the currently running release's snapshot.
  std::optional<OTAResolvedBitmap> resolveRunningImage(const std::string& name, int displayScale) const;
  bool hasRunningImage(const std::string& name) const;
  std::optional<std::string> resolveRunningFont(const std::string& name) const;

  /// Deletes unreferenced CAS objects and release manifests while pinning running, active, staged, previousHealthy, and in-flight staged objects.
  std::size_t collectGarbage();

  /// Reads a release record from disk if present.
  std::optional<OTAReleaseRecord> loadReleaseRecord(const std::string& releaseId) const;

  std::string makeTempPath(const std::string& prefix) const;

private:
  void loadStateLocked();
  [[nodiscard]] bool tryCommitStateLocked(OTAStoreState&& next);
  void commitStateLocked(OTAStoreState&& next);
  bool commitTempToObjectLocked(const std::string& tempPath, const std::string& sha256, std::string& error);
  void clearRunningReleaseLocked();
  void activateAssetSnapshotLocked(const std::optional<OTAReleaseRecord>& release);
  bool verifyReleaseObjectsLocked(const OTAReleaseRecord& release, std::string& error) const;
  std::optional<OTAReleaseRecord> loadReleaseRecordLocked(const std::string& releaseId) const;
  bool saveReleaseRecordLocked(const OTAReleaseRecord& release, std::string& error) const;
  OTABootSelection recordLaunchFailureLocked(const std::string& releaseId);

  std::string _rootDir;
  mutable std::mutex _mutex;
  OTABinaryIdentity _binary;
  OTAStoreState _state;
  std::string _runningReleaseId;
  bool _currentBootCounted = false;
  // Objects staged in-process prior to commitStagedRelease are pinned against concurrent GC.
  std::set<std::string> _sessionPinnedObjects;
  // Immutable-style snapshot of assets for the currently running OTA release.
  std::map<std::string, std::map<int, std::string>> _runningBitmaps; // name -> (scale -> objectPath)
  std::map<std::string, std::string> _runningFonts;                  // name -> objectPath
};

std::string launchStateToString(OTALaunchState state);
OTALaunchState launchStateFromString(const std::string& value);

} // namespace margelo::nitro::ota
