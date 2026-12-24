#pragma once

#include <NitroOTA/OTAPatcher.hpp>
#include <NitroOTA/OTAStore.hpp>
#include <memory>
#include <string>

namespace margelo::nitro::ota {

/// Returns the process-wide OTAStore singleton (initializing lazily via platform hooks if needed).
OTAStore& sharedOTAStore();

/// Initializes the shared OTAStore with an explicit storage directory and native binary identity.
void initializeOTAStore(const std::string& storageRoot, const OTABinaryIdentity& identity);

/// Platform hook: returns the default backup-excluded storage directory on iOS/Android.
std::string platformDefaultStorageDirectory();

/// Platform hook: reads the native binary's embedded `fingerprint.json` identity if present.
OTABinaryIdentity platformReadBinaryIdentity();

/// Platform hook: opens a zero-copy or file-backed reader for the binary's embedded `.hbc` bundle.
std::unique_ptr<RandomAccessReader> platformOpenEmbeddedBaseReader();

/// Platform hook: triggers a runtime reload on the host UI thread (used on unconfirmed boot error).
void platformRequestReload();

} // namespace margelo::nitro::ota
