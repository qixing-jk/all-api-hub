import {
  API_CHECK_OPEN_TRIGGERS,
  type ApiCheckOpenModalDetail,
} from "~/features/WebAiApiCheck/content/events"
import type { ProductAnalyticsActionInsights } from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SOURCE_KINDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
  type ProductAnalyticsResult,
  type ProductAnalyticsSourceKind,
} from "~/services/productAnalytics/contracts"
import {
  API_VERIFICATION_PROBE_STATUSES,
  type ApiVerificationApiType,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification"

export const contentApiCheckAnalyticsScope = {
  featureId: PRODUCT_ANALYTICS_FEATURE_IDS.WebAiApiCheck,
  surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.ContentApiCheckModal,
  entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Content,
} as const

/**
 * Classifies the modal opening source without carrying page content.
 */
export function getApiCheckSourceKind(
  trigger: ApiCheckOpenModalDetail["trigger"],
): ProductAnalyticsSourceKind {
  if (trigger === API_CHECK_OPEN_TRIGGERS.AutoDetect)
    return PRODUCT_ANALYTICS_SOURCE_KINDS.Auto
  return PRODUCT_ANALYTICS_SOURCE_KINDS.ContextMenu
}

/**
 * Classifies in-modal actions separately from modal launch sources.
 */
export function getApiCheckActionSourceKind(
  trigger: ApiCheckOpenModalDetail["trigger"],
): ProductAnalyticsSourceKind {
  return trigger === API_CHECK_OPEN_TRIGGERS.AutoDetect
    ? PRODUCT_ANALYTICS_SOURCE_KINDS.Auto
    : PRODUCT_ANALYTICS_SOURCE_KINDS.Manual
}

/**
 * Adds common safe dimensions to API check action completions.
 */
export function buildApiCheckAnalyticsInsights(
  apiType: ApiVerificationApiType,
  trigger: ApiCheckOpenModalDetail["trigger"],
  insights: ProductAnalyticsActionInsights = {},
): ProductAnalyticsActionInsights {
  return {
    sourceKind: getApiCheckActionSourceKind(trigger),
    apiType,
    ...insights,
  }
}

/**
 * Converts probe status into a fixed analytics completion result.
 */
export function getProbeAnalyticsResult(
  result: ApiVerificationProbeResult | undefined,
): ProductAnalyticsResult {
  if (!result) return PRODUCT_ANALYTICS_RESULTS.Failure
  if (result.status === API_VERIFICATION_PROBE_STATUSES.Pass) {
    return PRODUCT_ANALYTICS_RESULTS.Success
  }
  if (result.status === API_VERIFICATION_PROBE_STATUSES.Unsupported) {
    return PRODUCT_ANALYTICS_RESULTS.Skipped
  }
  return PRODUCT_ANALYTICS_RESULTS.Failure
}
