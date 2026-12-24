#pragma once

#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

// The caller writes the manifest into staging first. For an already installed
// bundle, pass a null staging path to select it again without replacing it.
bool nitroBundleActivate(const char* folder, const char* id, const char* staging);

#ifdef __cplusplus
}
#endif
