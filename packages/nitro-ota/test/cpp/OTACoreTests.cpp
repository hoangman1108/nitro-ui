#include <NitroOTA/OTAHbcValidator.hpp>
#include <NitroOTA/OTAPatcher.hpp>
#include <NitroOTA/OTASha256.hpp>
#include <NitroOTA/OTAStore.hpp>
#include <cassert>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <stdexcept>
#include <iostream>
#include <vector>

using namespace margelo::nitro::ota;

static void writeBytes(const std::string& path, const std::vector<std::uint8_t>& bytes) {
  std::ofstream out(path, std::ios::binary | std::ios::trunc);
  assert(out.is_open());
  out.write(reinterpret_cast<const char*>(bytes.data()), static_cast<std::streamsize>(bytes.size()));
  out.close();
}

static std::vector<std::uint8_t> makeFakeHbc(std::uint32_t version, std::uint32_t bodySeed) {
  std::vector<std::uint8_t> buf(256, 0);
  const std::uint64_t magic = 0x1f1903c103bc1fc6ULL;
  std::memcpy(buf.data(), &magic, 8);
  std::memcpy(buf.data() + 8, &version, 4);
  const std::uint32_t fileLength = static_cast<std::uint32_t>(buf.size());
  std::memcpy(buf.data() + 32, &fileLength, 4);
  for (std::size_t i = 64; i < buf.size(); ++i) {
    buf[i] = static_cast<std::uint8_t>((i * 13 + bodySeed) & 0xffu);
  }
  return buf;
}

static void testStorageIsolation(const std::string& tempDir) {
  namespace fs = std::filesystem;
  const auto debug = fs::path(tempDir) / "NitroUIDev/Store";
  const auto root = fs::path(tempDir) / "NitroOTA";
  fs::create_directories(debug / "Staging");
  fs::create_directories(root / "tmp");
  writeBytes(debug / "current", {1});
  writeBytes(debug / "Staging/app.js", {2});
  writeBytes(root / "tmp/abandoned", {3});
  OTAStore store(root);
  store.collectGarbage();
  assert(!fs::exists(root / "tmp/abandoned"));
  assert(fs::exists(root / "state.ota"));
  assert(fs::exists(debug / "current"));
  assert(fs::exists(debug / "Staging/app.js"));
}

static void testSha256NistVectors() {
  assert(Sha256::hex("") == "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert(Sha256::hex("abc") == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert(Sha256::hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq") ==
         "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
  std::cout << "[PASS] SHA-256 NIST vectors\n";
}

// A directory at the rename destination makes the atomic write fail even when CI runs as root.
class BlockStateWrites {
public:
  explicit BlockStateWrites(const std::string& root) : path(root + "/state.ota"), saved(path + ".saved") {
    std::filesystem::rename(path, saved);
    std::filesystem::create_directory(path);
  }

  ~BlockStateWrites() {
    std::filesystem::remove(path);
    std::filesystem::rename(saved, path);
  }

private:
  std::string path;
  std::string saved;
};

static void expectPersistenceError(auto action) {
  try {
    action();
    assert(false && "State write failure was ignored");
  } catch (const std::runtime_error& error) {
    assert(std::string(error.what()).find("persist") != std::string::npos);
  }
}

static void testStateWriteFailures(const std::string& tempDir) {
  const std::string root = tempDir + "/write-failures";
  const OTABinaryIdentity identity{"build", "base", "2026-01-01T00:00:00Z", "fp", "fw", 100, "", {}};
  const auto hbc = makeFakeHbc(100, 1);
  const auto sha = Sha256::hex(hbc.data(), hbc.size());
  const OTAReleaseRecord release{"candidate", "fp", "fw", sha, {{"icon", "bitmap", 1, sha}}};
  {
    OTAStore store(root);
    auto missingVersion = identity;
    missingVersion.hbcVersion = 0;
    try {
      store.configureBinary(missingVersion);
      assert(false && "Accepted a binary without a bytecode version");
    } catch (const std::invalid_argument&) {
      assert(!store.getBinaryIdentity().isValid());
    }
    store.configureBinary(identity);
    const auto tmp = store.makeTempPath("hbc");
    writeBytes(tmp, hbc);
    std::string error;
    assert(store.stageRawObject(tmp, sha, error));
    {
      BlockStateWrites blocked(root);
      assert(!store.commitStagedRelease(release, error));
      assert(store.getState().stagedReleaseId.empty());
    }
    assert(store.commitStagedRelease(release, error));
  }

  for (int attempt = 0; attempt < 4; ++attempt) {
    OTAStore store(root);
    store.configureBinary(identity);
    BlockStateWrites blocked(root);
    assert(!store.resolveBootRelease().isOTA);
    assert(store.getRunningReleaseId().empty());
    assert(!store.hasRunningImage("icon"));
    const auto state = store.getState();
    assert(state.launchAttempts == 0 && state.stagedReleaseId == release.releaseId);
  }
  {
    OTAStore store(root);
    store.configureBinary(identity);
    assert(store.resolveBootRelease(false).isOTA);
    BlockStateWrites blocked(root);
    assert(store.notifyForegroundLaunch(release.releaseId));
    assert(store.getRunningReleaseId().empty());
  }
  {
    OTAStore store(root);
    store.configureBinary(identity);
    assert(store.resolveBootRelease().isOTA);
    BlockStateWrites blocked(root);
    assert(!store.confirmLaunchReady(release.releaseId));
    assert(store.isLaunchUnconfirmed(release.releaseId));
    expectPersistenceError([&] { store.applyRevocations({release.releaseId}); });
    expectPersistenceError([&] { store.updateLastSeenCatalogVersion("scope", 42); });
    expectPersistenceError([&] { store.rollbackToEmbedded(); });
    const auto state = store.getState();
    assert(state.failedReleaseIds.empty() && state.stagedReleaseId == release.releaseId);
    assert(state.launchAttempts == 1 && state.activeReleaseId.empty());
    assert(store.getLastSeenCatalogVersion("scope") == 0);
  }
  {
    OTAStore store(root);
    store.configureBinary(identity);
    assert(store.resolveBootRelease().isOTA);
    assert(store.getState().launchAttempts == 2);
    assert(store.applyRevocations({release.releaseId}));
    assert(!store.confirmLaunchReady(release.releaseId));
    store.updateLastSeenCatalogVersion("scope", 42);
  }
  OTAStore reopened(root);
  reopened.configureBinary(identity);
  assert(!reopened.resolveBootRelease().isOTA);
  assert(reopened.getLastSeenCatalogVersion("scope") == 42);
  std::cout << "[PASS] OTAStore rejects incomplete binary identity and unpersisted state transitions\n";
}

static void testStoreLifecycleRollbackAndGc(const std::string& tempDir) {
  // 1. Fail closed when binary identity is empty.
  {
    OTAStore unconfigured(tempDir + "/store-empty-id");
    const auto hbc = makeFakeHbc(100, 99);
    const std::string sha = Sha256::hex(hbc.data(), hbc.size());
    const std::string tmp = unconfigured.makeTempPath("r0");
    writeBytes(tmp, hbc);
    std::string err;
    assert(unconfigured.stageRawObject(tmp, sha, err));
    OTAReleaseRecord rec{"rel_0", "", "", sha, {}};
    assert(!unconfigured.commitStagedRelease(rec, err));
  }

  // 2. Reject HBC with fileLength < kMinHbcHeaderSize.
  {
    auto badLen = makeFakeHbc(100, 7);
    const std::uint32_t zeroLen = 0;
    std::memcpy(badLen.data() + 32, &zeroLen, 4);
    const std::string p = tempDir + "/bad-len.hbc";
    writeBytes(p, badLen);
    assert(!validateHbcFile(p, 100).valid);
  }

  OTAStore store(tempDir + "/store");
  OTABinaryIdentity bin{"build-1", "base-sha-0", "2026-01-01T00:00:00Z", "fp-ios-1", "fw-1", 100, "", {}};
  store.configureBinary(bin);

  // Initially boots embedded.
  auto boot0 = store.resolveBootRelease();
  assert(!boot0.isOTA);

  // Reject raw JS source as HBC.
  const std::string badJsPath = tempDir + "/raw.js";
  writeBytes(badJsPath, std::vector<std::uint8_t>(200, 'a'));
  assert(!validateHbcFile(badJsPath, 100).valid);

  // Stage R1 (valid HBC + bitmap asset at 2x) and verify GC pins in-flight objects before commit!
  const auto hbc1 = makeFakeHbc(100, 1);
  const std::string hbc1Sha = Sha256::hex(hbc1.data(), hbc1.size());
  const std::string hbc1Tmp = store.makeTempPath("r1");
  writeBytes(hbc1Tmp, hbc1);
  std::string err;
  assert(store.stageRawObject(hbc1Tmp, hbc1Sha, err));
  // Running GC mid-download must NOT delete in-flight staged objects.
  assert(store.collectGarbage() == 0);
  assert(store.hasObject(hbc1Sha));

  const std::vector<std::uint8_t> imgBytes = {1, 2, 3, 4, 5, 6};
  const std::string imgSha = Sha256::hex(imgBytes.data(), imgBytes.size());
  const std::string imgTmp = store.makeTempPath("img");
  writeBytes(imgTmp, imgBytes);
  assert(store.stageRawObject(imgTmp, imgSha, err));

  OTAReleaseRecord r1{"rel_1", "fp-ios-1", "fw-1", hbc1Sha, {{"nitro_image_a", "bitmap", 2, imgSha}}};
  assert(store.commitStagedRelease(r1, err));

  // Boot R1 and confirm healthy.
  auto boot1 = store.resolveBootRelease();
  assert(boot1.isOTA && boot1.releaseId == "rel_1");
  assert(!store.notifyForegroundLaunch("rel_1"));
  assert(store.confirmLaunchReady("rel_1"));
  {
    BlockStateWrites blocked(tempDir + "/store");
    const auto healthy = store.resolveBootRelease();
    assert(healthy.isOTA && healthy.releaseId == "rel_1");
    assert(store.confirmLaunchReady("rel_1"));
  }
  assert(store.hasRunningImage("nitro_image_a"));
  auto resolvedImg = store.resolveRunningImage("nitro_image_a", 3);
  assert(resolvedImg.has_value() && resolvedImg->scale == 2);

  // 3. Native crash-loop test: stage R2, simulate 2 native crashes BEFORE notifyForegroundLaunch ->
  // 3rd resolveBootRelease MUST automatically mark R2 failed and fall back to healthy R1!
  const auto hbc2 = makeFakeHbc(100, 2);
  const std::string hbc2Sha = Sha256::hex(hbc2.data(), hbc2.size());
  const std::string hbc2Tmp = store.makeTempPath("r2");
  writeBytes(hbc2Tmp, hbc2);
  assert(store.stageRawObject(hbc2Tmp, hbc2Sha, err));
  OTAReleaseRecord r2{"rel_2", "fp-ios-1", "fw-1", hbc2Sha, {}};
  assert(store.commitStagedRelease(r2, err));

  auto crash1 = store.resolveBootRelease(true);
  assert(crash1.isOTA && crash1.releaseId == "rel_2"); // attempt 1 (crashes natively before foreground)
  auto crash2 = store.resolveBootRelease(true);
  assert(crash2.isOTA && crash2.releaseId == "rel_2"); // attempt 2 (crashes natively before foreground)
  auto recovered = store.resolveBootRelease(true);
  assert(recovered.isOTA && recovered.releaseId == "rel_1"); // attempt 3 -> auto-rolled back to healthy R1!
  assert(!store.commitStagedRelease(r2, err));               // R2 is now blocklisted

  std::vector<std::string> unrelated;
  for (int i = 0; i < 64; ++i) unrelated.push_back("unrelated_" + std::to_string(i));
  assert(!store.applyRevocations(unrelated));
  assert(store.getState().isFailed("rel_2"));
  assert(!store.commitStagedRelease(r2, err));

  // 4. recordLaunchFailure on a staged release (R3) MUST preserve healthy active R1 (not drop to embedded!).
  const auto hbc3 = makeFakeHbc(100, 3);
  const std::string hbc3Sha = Sha256::hex(hbc3.data(), hbc3.size());
  const std::string hbc3Tmp = store.makeTempPath("r3");
  writeBytes(hbc3Tmp, hbc3);
  assert(store.stageRawObject(hbc3Tmp, hbc3Sha, err));
  OTAReleaseRecord r3{"rel_3", "fp-ios-1", "fw-1", hbc3Sha, {}};
  assert(store.commitStagedRelease(r3, err));
  auto boot3 = store.resolveBootRelease(true);
  assert(boot3.isOTA && boot3.releaseId == "rel_3");
  auto fallbackFromR3 = store.recordLaunchFailure("rel_3");
  assert(fallbackFromR3.isOTA && fallbackFromR3.releaseId == "rel_1");

  // 5. Confirm a second healthy release (R4 so previousHealthy == rel_1), then rollbackToEmbedded MUST clear
  // previousHealthyReleaseId too so next boot is embedded!
  const auto hbc4 = makeFakeHbc(100, 4);
  const std::string hbc4Sha = Sha256::hex(hbc4.data(), hbc4.size());
  const std::string hbc4Tmp = store.makeTempPath("r4");
  writeBytes(hbc4Tmp, hbc4);
  assert(store.stageRawObject(hbc4Tmp, hbc4Sha, err));
  OTAReleaseRecord r4{"rel_4", "fp-ios-1", "fw-1", hbc4Sha, {}};
  assert(store.commitStagedRelease(r4, err));
  auto boot4 = store.resolveBootRelease(true);
  assert(boot4.isOTA && boot4.releaseId == "rel_4");
  assert(store.confirmLaunchReady("rel_4"));
  assert(store.getState().previousHealthyReleaseId == "rel_1");

  store.rollbackToEmbedded();
  assert(!store.confirmLaunchReady("rel_4"));
  auto afterEmergencyRollback = store.resolveBootRelease(true);
  assert(!afterEmergencyRollback.isOTA);

  // 6. applyRevocations clears staged releases and flags running release revocation.
  assert(store.rollbackToRelease("rel_4"));
  assert(store.getState().stagedReleaseId == "rel_4");
  assert(!store.applyRevocations({"rel_4"})); // not currently running, but staged pointer cleared
  assert(store.getState().stagedReleaseId.empty());
  assert(!store.rollbackToRelease("rel_4"));

  // 7. Cross-fingerprint catalogVersion reset (prevents lockout after native update).
  store.updateLastSeenCatalogVersion("production:fp-ios-1", 40);
  assert(store.getLastSeenCatalogVersion("production:fp-ios-1") == 40);
  OTABinaryIdentity binNewFp{"build-2", "base-sha-2", "2026-02-01T00:00:00Z", "fp-ios-2", "fw-2", 100, "", {}};
  store.configureBinary(binNewFp);
  assert(store.getLastSeenCatalogVersion("production:fp-ios-2") == 0);
  assert(store.getState().lastSeenCatalogVersion == 0);
  assert(store.hasObject(hbc1Sha)); // CAS objects preserved

  std::cout << "[PASS] OTAStore lifecycle, crash-loop, active-fallback, emergency rollback, revocations, cross-fp reset, GC\n";
}

static void testRecoveryLimit(const std::string& tempDir) {
  const auto root = tempDir + "/recovery";
  const OTABinaryIdentity identity{"build", "base", "2026-01-01T00:00:00Z", "fp", "fw", 100, "", {}};
  OTAStore store(root);
  store.configureBinary(identity);
  for (int i = 0; i < 3; ++i) {
    const auto id = "R" + std::to_string(i);
    const auto hbc = makeFakeHbc(100, i);
    const auto sha = Sha256::hex(hbc.data(), hbc.size());
    const auto tmp = store.makeTempPath("hbc");
    writeBytes(tmp, hbc);
    std::string error;
    assert(store.stageRawObject(tmp, sha, error));
    OTAReleaseRecord record{id, "fp", "fw", sha, {{"icon", "bitmap", 1, sha}, {"font", "font", 0, sha}}};
    assert(store.commitStagedRelease(record, error));
    assert(store.resolveBootRelease().releaseId == id);
    if (i < 2) assert(store.confirmLaunchReady(id));
  }

  assert(store.recordLaunchFailure("R2").releaseId == "R1");
  assert(store.hasRunningImage("icon"));
  assert(store.resolveRunningFont("font").has_value());
  assert(store.recordLaunchFailure("R1").releaseId == "R0");
  // The host exhausted its retry budget and will not launch the second recovery candidate.
  store.willBootEmbedded();
  assert(store.getRunningReleaseId().empty());
  assert(!store.hasRunningImage("icon"));
  assert(!store.resolveRunningFont("font").has_value());
  const auto state = store.getState();
  assert(state.activeReleaseId == "R0");
  assert(state.isFailed("R1") && state.isFailed("R2"));
  assert(!state.isFailed("R0"));

  OTAStore reopened(root);
  reopened.configureBinary(identity);
  assert(reopened.resolveBootRelease().releaseId == "R0");
  assert(reopened.getState().activeReleaseId == "R0");
  assert(reopened.hasRunningImage("icon"));

  // Two release IDs can resolve to the same descriptor, which the host refuses to retry.
  auto duplicate = reopened.loadReleaseRecord("R0").value();
  duplicate.releaseId = "duplicate";
  std::string error;
  assert(reopened.commitStagedRelease(duplicate, error));
  const auto selected = reopened.resolveBootRelease();
  const auto recovery = reopened.recordLaunchFailure("duplicate");
  assert(selected.isOTA && recovery.isOTA && selected.launchAssetPath == recovery.launchAssetPath);
  reopened.willBootEmbedded();
  assert(reopened.getRunningReleaseId().empty());
  assert(!reopened.hasRunningImage("icon"));
  assert(!reopened.resolveRunningFont("font").has_value());
  assert(!reopened.confirmLaunchReady("R0"));

  // A previous healthy release selected after revocation remains confirmable.
  duplicate.releaseId = "revoked";
  assert(reopened.commitStagedRelease(duplicate, error));
  assert(reopened.resolveBootRelease().releaseId == "revoked");
  assert(reopened.confirmLaunchReady("revoked"));
  assert(reopened.applyRevocations({"revoked"}));
  assert(reopened.resolveBootRelease().releaseId == "R0");
  assert(reopened.confirmLaunchReady("R0"));

  assert(reopened.rollbackToRelease("R0"));
  assert(reopened.resolveBootRelease().releaseId == "R0");
  reopened.rollbackToEmbedded();
  assert(!reopened.confirmLaunchReady("R0"));
  assert(!reopened.resolveBootRelease().isOTA);
  std::cout << "[PASS] OTAStore matches the host recovery limit and rejects late confirmations\n";
}

int main(int argc, char** argv) {
  assert(argc >= 2);
  const std::string tempDir = argv[1];
  testStorageIsolation(tempDir);
  testSha256NistVectors();
  testStateWriteFailures(tempDir);
  testStoreLifecycleRollbackAndGc(tempDir);
  testRecoveryLimit(tempDir);

  if (argc >= 6) {
    FileRandomAccessReader baseReader(argv[2]);
    assert(baseReader.isOpen());
    std::string baseSha;
    assert(computeReaderSha256(baseReader, baseSha));

    const std::string patchedOut = tempDir + "/patched.hbc";
    const auto patchRes = applyNotapat1Patch(baseReader, baseSha, argv[3], patchedOut, argv[4]);
    assert(patchRes.ok);
    assert(patchRes.sha256 == argv[4]);
    assert(validateHbcFile(patchedOut, 100).valid);
    std::cout << "[PASS] Cross-language TS NOTAPAT1 patch -> C++ streaming patcher + HBC validation\n";

    const std::string ungzipOut = tempDir + "/ungzipped.hbc";
    const auto gzRes = decompressGzipFile(argv[5], ungzipOut);
    assert(gzRes.ok);
    assert(gzRes.sha256 == argv[4]);
    assert(validateHbcFile(ungzipOut, 100).valid);
    std::cout << "[PASS] Cross-language TS gzip -> C++ streaming decompressor\n";
  }
  return 0;
}
