#pragma once

#include <stdbool.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

// Callers own a private root, the metadata format and the rules for choosing a bundle.
// Only pass app-owned paths. A downloaded identifier must be a single path component.
bool nitroBundleValidName(const char* name);
bool nitroBundleCreateDirectory(const char* path);
bool nitroBundleIsFile(const char* path);
void nitroBundleClearStaging(const char* directory);

// Publish a fully written file or directory on the same volume. Never replace
// mapped content. Callers serialize publication and handle duplicate IDs.
bool nitroBundlePublish(const char* staging, const char* destination);

// Replace mutable metadata only. Readers see either the old or the complete new file.
bool nitroBundleWrite(const char* path, const void* bytes, size_t length);

#ifdef __cplusplus
}
#endif
