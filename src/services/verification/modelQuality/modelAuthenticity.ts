import type { ProductAnalyticsErrorCategory } from "~/services/productAnalytics/contracts"

import type {
  ApiVerificationApiType,
  ApiVerificationRequestProfile,
} from "../aiApiVerification/types"
import type {
  FINGERPRINT_STATUSES,
  IDENTITY_COMPLETION_ERRORS,
  IDENTITY_REASONS,
  IDENTITY_SERVER_ERROR,
  IDENTITY_VERDICTS,
} from "./identityConstants"

export type IdentityTarget = {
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

/** One request in a batch with failures. Kept only for the current run. */
export type IdentityExchange = {
  sample: number
  latencyMs: number
  failed: boolean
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
