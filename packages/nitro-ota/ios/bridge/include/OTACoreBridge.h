#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
  bool isOTA;
  char releaseId[160];
  char launchAssetPath[1024];
} NitroOTABootResult;

typedef struct {
  bool found;
  int32_t scale;
  char filePath[1024];
} NitroOTABitmapResult;

void NitroOTA_InstallReloadCallback(void (*callback)(void));
bool NitroOTA_HasBinaryIdentity(void);
NitroOTABootResult NitroOTA_ResolveBootRelease(bool countAttempt);
void NitroOTA_WillBootEmbedded(void);
bool NitroOTA_NotifyForegroundLaunch(const char* releaseId);
NitroOTABootResult NitroOTA_RecordLaunchFailure(const char* releaseId);
bool NitroOTA_IsLaunchUnconfirmed(const char* releaseId);
NitroOTABitmapResult NitroOTA_ResolveRunningImage(const char* name, int32_t displayScale);
bool NitroOTA_HasRunningImage(const char* name);
bool NitroOTA_ResolveRunningFont(const char* name, char* outPath, size_t outPathSize);

#ifdef __cplusplus
}
#endif
