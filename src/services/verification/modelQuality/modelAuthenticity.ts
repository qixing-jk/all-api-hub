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

export type IdentityErrorCategory =
  | ProductAnalyticsErrorCategory
  | typeof IDENTITY_SERVER_ERROR
  | (typeof IDENTITY_COMPLETION_ERRORS)[keyof typeof IDENTITY_COMPLETION_ERRORS]

/** One numeric challenge; prompt and count identify a sample slot across retries. */
export type IdentityChallenge = {
  prompt: string
  expected_count: number
}

/** Redacted wire model observation for one received reply. */
export type IdentityResponseIdentity = {
  model?: string
  hidden?: boolean
  match: boolean
  /** Ordinal emitted by older retry snapshots. */
  group?: number
  /** Batch-scoped opaque equality evidence, retained only on retry slots. */
  equalityKey?: string
}

/**
 * One slot of the sampled batch. Retained on an incomplete report so a retry
 * can resend only the unusable slots and merge the existing usable replies.
 */
export type IdentitySlot = {
  /** 1-based row number, stable across retries. */
  sample: number
  challenge: IdentityChallenge
  valid: boolean
  received: boolean
  /** Usable reply text; empty when the reply cannot be scored. */
  text: string
  identity?: IdentityResponseIdentity
  errorCategory?: IdentityErrorCategory
}

/** Re-run only the listed failed or unusable samples of a previous incomplete batch. */
export type IdentityRetry = {
  /** 1-based sample numbers to dispatch again. */
  samples: number[]
  /** Previous slot state for the whole batch. */
  slots: IdentitySlot[]
  /** Previous request rows kept for slots that are not dispatched again. */
  requests: IdentityExchange[]
  /** In-memory libraries used by the retained report, never persisted or sent upstream. */
  referenceBanks?: ("dubias" | "modelTrace")[]
}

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
  /** Complete an incomplete previous batch by re-running only its unusable samples. */
  retry?: IdentityRetry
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
  errorCategory?: IdentityErrorCategory
  /** Every dispatched exchange of an incomplete batch, in sample order. */
  requests?: IdentityExchange[]
  /** Retained slot state of an incomplete batch; omitted once every reply is usable. */
  slots?: IdentitySlot[]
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
