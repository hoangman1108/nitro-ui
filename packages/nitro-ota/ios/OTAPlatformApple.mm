#include <NitroOTA/OTAPlatform.hpp>
#include <OTACoreBridge.h>

#import <Foundation/Foundation.h>
#include <atomic>
#include <cstring>

namespace margelo::nitro::ota {

namespace {

std::atomic<void (*)(void)> gReloadCallback{nullptr};

bool copyCString(char* destination, std::size_t capacity, const std::string& source) {
  if (capacity == 0 || source.size() >= capacity) {
    if (capacity > 0) destination[0] = '\0';
    return false;
  }
  std::memcpy(destination, source.data(), source.size());
  destination[source.size()] = '\0';
  return true;
}

NitroOTABootResult toBridgeResult(const OTABootSelection& selection) {
  NitroOTABootResult result{};
  if (!selection.isOTA) return result;
  if (!copyCString(result.releaseId, sizeof(result.releaseId), selection.releaseId) ||
      !copyCString(result.launchAssetPath, sizeof(result.launchAssetPath), selection.launchAssetPath)) {
    return NitroOTABootResult{};
  }
  result.isOTA = true;
  return result;
}

} // namespace

std::string platformDefaultStorageDirectory() {
  @autoreleasepool {
    NSFileManager* fm = [NSFileManager defaultManager];
    NSURL* appSupport = [[fm URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask] firstObject];
    if (appSupport == nil) return "";
    NSURL* otaDir = [appSupport URLByAppendingPathComponent:@"NitroOTA" isDirectory:YES];
    NSError* error = nil;
    [fm createDirectoryAtURL:otaDir withIntermediateDirectories:YES attributes:nil error:&error];
    // Exclude OTA store from iCloud/iTunes backup and allow background reads after first unlock.
    [otaDir setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:nil];
    [otaDir setResourceValue:NSURLFileProtectionCompleteUntilFirstUserAuthentication
                      forKey:NSURLFileProtectionKey
                       error:nil];
    return std::string(otaDir.path.UTF8String ?: "");
  }
}

OTABinaryIdentity platformReadBinaryIdentity() {
  OTABinaryIdentity identity;
  @autoreleasepool {
    NSURL* url = [[NSBundle mainBundle] URLForResource:@"fingerprint" withExtension:@"json"];
    if (url == nil) return identity;
    NSData* data = [NSData dataWithContentsOfURL:url];
    if (data == nil) return identity;
    id json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    if (![json isKindOfClass:[NSDictionary class]]) return identity;
    NSDictionary* dict = (NSDictionary*)json;
    if ([dict[@"embeddedBuildId"] isKindOfClass:[NSString class]]) {
      identity.embeddedBuildId = [dict[@"embeddedBuildId"] UTF8String];
    }
    if ([dict[@"embeddedBaseSha256"] isKindOfClass:[NSString class]]) {
      identity.embeddedBaseSha256 = [dict[@"embeddedBaseSha256"] UTF8String];
    }
    if ([dict[@"builtAt"] isKindOfClass:[NSString class]]) {
      identity.embeddedBuiltAt = [dict[@"builtAt"] UTF8String];
    }
    if ([dict[@"fingerprint"] isKindOfClass:[NSString class]]) {
      identity.fingerprint = [dict[@"fingerprint"] UTF8String];
    }
    if ([dict[@"frameworkId"] isKindOfClass:[NSString class]]) {
      identity.frameworkId = [dict[@"frameworkId"] UTF8String];
    }
    if ([dict[@"channel"] isKindOfClass:[NSString class]]) {
      identity.channel = [dict[@"channel"] UTF8String];
    }
    NSNumber* version = dict[@"hbcVersion"];
    if (![version isKindOfClass:[NSNumber class]] || CFGetTypeID((__bridge CFTypeRef)version) == CFBooleanGetTypeID()) {
      return {};
    }
    const double hbcVersion = version.doubleValue;
    if (hbcVersion <= 0 || hbcVersion > INT32_MAX || hbcVersion != version.intValue) return {};
    identity.hbcVersion = version.unsignedIntValue;

    NSArray* names = dict[@"embeddedAssetNames"];
    if (![names isKindOfClass:[NSArray class]]) return {};
    identity.embeddedAssetNames.reserve(names.count);
    for (NSString* name in names) {
      if (![name isKindOfClass:[NSString class]]) return {};
      identity.embeddedAssetNames.emplace_back(name.UTF8String);
    }
  }
  return identity;
}

std::unique_ptr<RandomAccessReader> platformOpenEmbeddedBaseReader() {
  @autoreleasepool {
    NSURL* url = [[NSBundle mainBundle] URLForResource:@"main" withExtension:@"hbc"];
    if (url == nil) return nullptr;
    auto reader = std::make_unique<FileRandomAccessReader>(std::string(url.path.UTF8String ?: ""));
    if (!reader->isOpen()) return nullptr;
    return reader;
  }
}

void platformRequestReload() {
  auto callback = gReloadCallback.load(std::memory_order_acquire);
  if (callback != nullptr) {
    dispatch_async(dispatch_get_main_queue(), ^{
      callback();
    });
  }
}

} // namespace margelo::nitro::ota

extern "C" {

void NitroOTA_InstallReloadCallback(void (*callback)(void)) {
  margelo::nitro::ota::gReloadCallback.store(callback, std::memory_order_release);
}

bool NitroOTA_HasBinaryIdentity(void) {
  try {
    const auto identity = margelo::nitro::ota::platformReadBinaryIdentity();
    return identity.isValid();
  } catch (...) {
    return false;
  }
}

NitroOTABootResult NitroOTA_ResolveBootRelease(bool countAttempt) {
  try {
    return margelo::nitro::ota::toBridgeResult(
        margelo::nitro::ota::sharedOTAStore().resolveBootRelease(countAttempt));
  } catch (...) {
    return NitroOTABootResult{};
  }
}

void NitroOTA_WillBootEmbedded(void) {
  margelo::nitro::ota::sharedOTAStore().willBootEmbedded();
}

bool NitroOTA_NotifyForegroundLaunch(const char* releaseId) {
  if (releaseId == nullptr) return false;
  try {
    return margelo::nitro::ota::sharedOTAStore().notifyForegroundLaunch(releaseId);
  } catch (...) {
    return false;
  }
}

NitroOTABootResult NitroOTA_RecordLaunchFailure(const char* releaseId) {
  try {
    return margelo::nitro::ota::toBridgeResult(
        margelo::nitro::ota::sharedOTAStore().recordLaunchFailure(releaseId != nullptr ? releaseId : ""));
  } catch (...) {
    return NitroOTABootResult{};
  }
}

bool NitroOTA_IsLaunchUnconfirmed(const char* releaseId) {
  if (releaseId == nullptr) return false;
  try {
    return margelo::nitro::ota::sharedOTAStore().isLaunchUnconfirmed(releaseId);
  } catch (...) {
    return false;
  }
}

NitroOTABitmapResult NitroOTA_ResolveRunningImage(const char* name, int32_t displayScale) {
  NitroOTABitmapResult out{};
  if (name == nullptr) return out;
  try {
    const auto found = margelo::nitro::ota::sharedOTAStore().resolveRunningImage(name, displayScale);
    if (!found.has_value()) return out;
    if (!margelo::nitro::ota::copyCString(out.filePath, sizeof(out.filePath), found->filePath)) {
      return NitroOTABitmapResult{};
    }
    out.found = true;
    out.scale = found->scale;
    return out;
  } catch (...) {
    return NitroOTABitmapResult{};
  }
}

bool NitroOTA_HasRunningImage(const char* name) {
  if (name == nullptr) return false;
  try {
    return margelo::nitro::ota::sharedOTAStore().hasRunningImage(name);
  } catch (...) {
    return false;
  }
}

bool NitroOTA_ResolveRunningFont(const char* name, char* outPath, size_t outPathSize) {
  if (name == nullptr || outPath == nullptr || outPathSize == 0) return false;
  try {
    const auto found = margelo::nitro::ota::sharedOTAStore().resolveRunningFont(name);
    if (!found.has_value()) return false;
    return margelo::nitro::ota::copyCString(outPath, outPathSize, *found);
  } catch (...) {
    return false;
  }
}

} // extern "C"
