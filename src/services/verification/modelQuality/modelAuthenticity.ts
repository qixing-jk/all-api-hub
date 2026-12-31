import type { ProductAnalyticsErrorCategory } from "~/services/productAnalytics/contracts"

import type {
  ApiVerificationApiType,
  ApiVerificationRequestProfile,
} from "../aiApiVerification/types"
import {
  FINGERPRINT_STATUSES,
  type IDENTITY_COMPLETION_ERRORS,
  type IDENTITY_MODES,
  type IDENTITY_REASONS,
  type IDENTITY_SERVER_ERROR,
  type IDENTITY_VERDICTS,
} from "./identityConstants"

export type IdentityTarget = {
  mode?: (typeof IDENTITY_MODES)[keyof typeof IDENTITY_MODES]
  baseUrl: string
  apiType: ApiVerificationApiType
  apiKey: string
  modelId: string
  requestHeaders?: Record<string, string>
  requestProfile?: ApiVerificationRequestProfile
  requestProfileEnhanced?: boolean
  abortSignal?: AbortSignal
}

export type FingerprintResult = {
  version?: string
  status: (typeof FINGERPRINT_STATUSES)[keyof typeof FINGERPRINT_STATUSES]
  candidate?: string
  ranking?: string[]
}

/** One sampled request. Kept only for the current run, including usable replies. */
export type IdentityExchange = {
  sample: number
  latencyMs: number
  /** The transport or the completion failed, whatever the HTTP status. */
  failed: boolean
  /** The reply met the sampling requirement, independent of `failed`. */
  valid: boolean
  message: string
  input: { method: "POST"; url: string; body: unknown }
  output: { status?: number; body?: unknown; error?: string }
}

export type IdentityReport = {
  verdict: (typeof IDENTITY_VERDICTS)[keyof typeof IDENTITY_VERDICTS]
  reason?: (typeof IDENTITY_REASONS)[keyof typeof IDENTITY_REASONS]
  candidate?: string
  valid: number
  ids: { model?: string; hidden?: boolean; count: number; match: boolean }[]
  errorCategory?:
    | ProductAnalyticsErrorCategory
    | typeof IDENTITY_SERVER_ERROR
    | (typeof IDENTITY_COMPLETION_ERRORS)[keyof typeof IDENTITY_COMPLETION_ERRORS]
  requests?: IdentityExchange[]
  dubias: FingerprintResult
  modelTrace: FingerprintResult
}
export type IdentityRunner = (
  target: IdentityTarget,
  onProgress?: (completed: number) => void,
) => Promise<IdentityReport>

/** Missing libraries and failed scorers both limit cross-checking. */
export function getFingerprintAvailability(report: IdentityReport) {
  const dubias = report.dubias.status !== FINGERPRINT_STATUSES.Unavailable
  const modelTrace =
    report.modelTrace.status !== FINGERPRINT_STATUSES.Unavailable
  return { available: dubias || modelTrace, single: dubias !== modelTrace }
}
