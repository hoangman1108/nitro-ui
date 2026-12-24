export {
  OTANative,
  type NativeOTAReleaseAssetInput,
  type NativeOTAReleaseInput,
  type NativeOTAState,
} from './specs/OTANative.nitro'
export { computeRolloutBucket } from './catalogCrypto'
export { CallstackOTADriver, type CallstackOTADriverConfig } from './callstackDriver'
export { OTA, OTAClient, type OTAClientConfig } from './otaClient'
export { useOTA, type OTAStatus, type UseOTAOptions, type UseOTAResult } from './useOTA'
export type {
  OTAAssetPlan,
  OTACheckContext,
  OTAInstallResult,
  OTALaunchAssetPlan,
  OTANativeBridge,
  OTAPatchAlgorithm,
  OTAPatchCandidate,
  OTAPlatform,
  OTATelemetryEvent,
  UpdateDriver,
  UpdatePlan,
} from './types'
