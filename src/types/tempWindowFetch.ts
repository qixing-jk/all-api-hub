import type { AccountSiteType, SiteType } from "~/constants/siteType"
import type { ApiErrorCode } from "~/services/apiTransport/errors"
import type {
  ApiOperationSemantics,
  ApiTransportRequest,
  BrowserSessionFallback,
} from "~/services/apiTransport/type"
import type {
  ProtectionBypassExecution,
  TempWindowFetchTaskKind,
} from "~/services/protectionBypass/contracts"
import type { AuthTypeEnum } from "~/types/index"
import {
  TURNSTILE_TOKEN_WAIT_STATUSES,
  type CheckinPageActionTriggerResult,
  type TurnstilePreTrigger,
  type TurnstileTokenWaitResult,
} from "~/types/turnstile"
import type { DispatchBoundRequestInit } from "~/utils/browser/requestInitMessage"

export const TEMP_WINDOW_REQUEST_SOURCES = {
  Popup: "popup",
  Options: "options",
  Sidepanel: "sidepanel",
  ContentScript: "content_script",
  Background: "background",
} as const

export type TempWindowRequestSource =
  (typeof TEMP_WINDOW_REQUEST_SOURCES)[keyof typeof TEMP_WINDOW_REQUEST_SOURCES]

/** Checks whether an untrusted value is a supported temp-window request source. */
export function isTempWindowRequestSource(
  value: unknown,
): value is TempWindowRequestSource {
  return Object.values(TEMP_WINDOW_REQUEST_SOURCES).includes(
    value as TempWindowRequestSource,
  )
}

export const TEMP_WINDOW_RESPONSE_TYPES = {
  Json: "json",
  Text: "text",
  ArrayBuffer: "arrayBuffer",
  Blob: "blob",
} as const

export type TempWindowResponseType =
  (typeof TEMP_WINDOW_RESPONSE_TYPES)[keyof typeof TEMP_WINDOW_RESPONSE_TYPES]

/** Cloneable evidence produced at the context that owns the upstream fetch. */
export interface ApiTransportRemoteLifecycleEvidence {
  upstreamRequestDispatched: boolean
  upstreamResponseReceived: boolean
}

/** Process-local callbacks; these must never be copied into runtime messages. */
export interface ApiTransportRemoteLifecycleObserver {
  onDispatch: () => void
  onResponse: () => void
}

/** Only the resulting fingerprint crosses the runtime boundary. */
export interface SavedReadHandoff {
  fingerprint(requestId: string): Promise<string>
  supersede(): never
}

export interface TempWindowFetchParams {
  savedReadFingerprint?: string
  repairFingerprint?: string
  repairRequirementKey?: string
  siteType?: SiteType
  originUrl: string
  fetchUrl: string
  fetchOptions?: RequestInit
  requestId?: string
  responseType?: TempWindowResponseType
  tempWindowRequestSource?: TempWindowRequestSource
  protectionBypassExecution: ProtectionBypassExecution
  tempContextTaskKind?: TempWindowFetchTaskKind
  /** Controlled evidence from the failed primary request, for local history only. */
  fallbackDiagnostic?: { statusCode?: number; code?: ApiErrorCode }
  /** Only for an already admitted read after a direct script challenge. */
  scriptChallengeRead?: boolean
  suppressMinimize?: boolean
  /** Account ID for per-request cookie isolation */
  accountId?: string
  /** Auth type for cookie auth handling */
  authType?: AuthTypeEnum
  /** Per-account session cookie header to merge with WAF cookies */
  cookieAuthSessionCookie?: string
  /** Open the temporary context in an incognito/private window. */
  useIncognito?: boolean
  /** Browser cookie store for a scoped page or for reading injected cookies. */
  cookieStoreId?: string
}

/** Closed provider request used for Octopus' same-origin admin cookie. */
export const OCTOPUS_API_RESOURCE_BINDINGS = {
  ConfigurationTest: "configuration_test",
} as const

export type OctopusApiResourceBinding =
  (typeof OCTOPUS_API_RESOURCE_BINDINGS)[keyof typeof OCTOPUS_API_RESOURCE_BINDINGS]

export interface TempWindowOctopusApiFetchParams {
  originUrl: string
  resourceUsername: string
  fetchUrl: string
  fetchOptions?: RequestInit
  requestId?: string
  responseType?: TempWindowResponseType
  tempWindowRequestSource?: TempWindowRequestSource
  protectionBypassExecution: ProtectionBypassExecution
  resourceBinding?: OctopusApiResourceBinding
}

export const TEMP_WINDOW_TURNSTILE_STATUSES = {
  ...TURNSTILE_TOKEN_WAIT_STATUSES,
  Error: "error",
} as const

export type TempWindowTurnstileStatus =
  (typeof TEMP_WINDOW_TURNSTILE_STATUSES)[keyof typeof TEMP_WINDOW_TURNSTILE_STATUSES]

export interface TempWindowTurnstileMeta {
  provider?: TurnstileTokenWaitResult["provider"]
  /** True when a native dialog verification completed without extension interception. */
  nativeSubmitted?: boolean
  /** Admitted handoff to the verification tab, excluding unavailable receivers. */
  replayDispatchedAt?: number
  status: TempWindowTurnstileStatus
  hasTurnstile: boolean
}

export const TURNSTILE_TOKEN_PLACEMENTS = {
  Query: "query",
  JsonBody: "json-body",
  Header: "header",
} as const

export type TurnstileTokenPlacement =
  (typeof TURNSTILE_TOKEN_PLACEMENTS)[keyof typeof TURNSTILE_TOKEN_PLACEMENTS]

export interface TempWindowTurnstileFetchParams extends TempWindowFetchParams {
  /** False keeps the automatic attempt but stops before prompting the user. */
  allowManualVerification?: boolean
  /** Explore same-site links only when the default page has no check-in target. */
  discoverCheckInPage?: boolean
  /** Previously verified same-origin path; inspect it again before any action. */
  learnedPagePath?: string
  /** Saved account identity required before triggering a signed-in dialog action. */
  expectedUserId?: string
  /** Page URL used to render Turnstile in the temporary context. */
  pageUrl: string
  /**
   * When true, open the temporary context in an incognito/private window.
   *
   * This is useful for sites whose login state is stored in local/session
   * storage, where a normal temp tab may inherit the currently logged-in user
   * and fail to render Turnstile (multi-account scenarios).
   */
  useIncognito?: boolean
  /** Timeout (ms) for Turnstile token wait in the content script. */
  turnstileTimeoutMs?: number
  /** New API can use a same-origin sign-in Cap widget on a signed-out page. */
  allowSignInCap?: boolean
  /** Allow borrowing same-origin ALTCHA proof from a triggered check-in dialog. */
  allowDialogAltcha?: boolean
  /** A regular-context Turnstile attempt following a tokenless incognito Cap. */
  afterSignInCap?: boolean
  /**
   * Token field name (default: `turnstile`); applies to the chosen placement.
   * Header placement requires an explicit valid header name.
   */
  turnstileParamName?: string
  /** Defaults to query; JSON APIs and header-authenticated APIs can opt in. */
  turnstileTokenPlacement?: TurnstileTokenPlacement
  /** Optional pre-trigger used to render the Turnstile widget (best-effort). */
  turnstilePreTrigger?: TurnstilePreTrigger
}

export const TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS = {
  AccountUnavailable: "account_unavailable",
  Clicked: "clicked",
  DayExpired: "day_expired",
  IdentityMissing: "identity_missing",
  IdentityMismatch: "identity_mismatch",
  InvalidRequest: "invalid_request",
  TargetNotFound: "target_not_found",
  Throttled: "throttled",
  TriggerFailed: "trigger_failed",
  VerificationContinuationDisabled: "verification_continuation_disabled",
} as const

export type TempWindowCheckinPageActionReason =
  (typeof TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS)[keyof typeof TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS]

export interface TempWindowPageAccountIdentity {
  userId: string
  /** Final in-page identity rejections carry only the user ID. */
  user?: unknown
  siteTypeHint?: AccountSiteType
}

export interface TempWindowCheckinPageActionParams {
  /** False keeps the automatic attempt but stops before prompting the user. */
  allowManualVerification?: boolean
  /** Wait for an inline challenge before the one native claim click. */
  waitForVerificationBeforeClick?: boolean
  discoverCheckInPage?: boolean
  /** Previously verified same-origin path; inspect it again before any action. */
  learnedPagePath?: string
  originUrl: string
  pageUrl: string
  requestId?: string
  tempWindowRequestSource?: TempWindowRequestSource
  suppressMinimize?: boolean
  siteType: AccountSiteType
  expectedUserId: string
  trigger?: TurnstilePreTrigger
  accountId?: string
  authType?: AuthTypeEnum
  cookieAuthSessionCookie?: string
  cookieStoreId?: string
  protectionBypassExecution: ProtectionBypassExecution
}

export interface TempWindowFetch {
  savedReadSuperseded?: true
  transportLifecycle?: ApiTransportRemoteLifecycleEvidence
  success: boolean
  status?: number
  code?: ApiErrorCode
  /** Error raised within the content script, separate from the HTTP result. */
  localError?: {
    statusCode?: number
    upstreamCode?: string
  }
  headers?: Record<string, string>
  data?: any
  error?: string
}

export interface TempWindowTurnstileFetch extends TempWindowFetch {
  pageUrl?: string
  turnstile: TempWindowTurnstileMeta
}

export interface TempWindowCheckinPageAction {
  /** Actual page used after a uniquely verified default-route fallback. */
  pageUrl?: string
  success: boolean
  reason: TempWindowCheckinPageActionReason
  /** The final action was sent, but its reply did not establish whether it clicked. */
  clickUnconfirmed?: true
  identity?: TempWindowPageAccountIdentity | null
  expectedUserId?: string
  trigger?: CheckinPageActionTriggerResult
  error?: string
  code?: ApiErrorCode
}

export interface TempWindowRenderedTitleResponse {
  success: boolean
  title?: string
  error?: string
  code?: ApiErrorCode
}

export type TempWindowOpenContextResult =
  | { success: true; tabId: number; windowId?: number }
  | { success: false; error: string; code?: ApiErrorCode }

export interface TempWindowRenderedTitleParams {
  originUrl: string
  requestId?: string
  tempWindowRequestSource?: TempWindowRequestSource
  suppressMinimize?: boolean
  protectionBypassExecution: ProtectionBypassExecution
}

export interface TempWindowFallbackAllowlist {
  /** Restrict fallback to an isolated Bearer read challenged by a script document. */
  scriptChallengeReadOnly?: boolean
  statusCodes?: number[]
  codes?: ApiErrorCode[]
}

export type RepairHandoff = (requestId: string) => Promise<{
  repairFingerprint: string
  repairRequirementKey?: string
}>

export interface TempWindowFallbackContext {
  savedRead?: SavedReadHandoff
  repairHandoff?: RepairHandoff
  siteType?: SiteType
  /** A direct-first console request retains this binding for an admitted retry. */
  firefoxCookieBinding?: ApiTransportRequest["firefoxCookieBinding"]
  baseUrl: string
  url: string
  endpoint: string
  fetchOptions: DispatchBoundRequestInit
  /** Explicit effects may forbid replay even when the HTTP method is GET. */
  operationSemantics?: ApiOperationSemantics
  onlyData: boolean
  responseType: TempWindowResponseType
  tempWindowRequestSource?: TempWindowRequestSource
  protectionBypassExecution: ProtectionBypassExecution
  /**
   * Allowlist controlling which `ApiError.statusCode` and/or `ApiError.code` values can trigger temp-window fallback.
   * When provided, this fully overrides the default allowlist: omitted fields default to empty lists.
   */
  tempWindowFallback?: TempWindowFallbackAllowlist
  /** Account ID for per-request cookie isolation */
  accountId?: string
  /** Auth type for cookie auth handling */
  authType: AuthTypeEnum
  /** Per-account session cookie header to merge with WAF cookies */
  cookieAuthSessionCookie?: string
  /** Whether the temp-window fallback should use an incognito/private context. */
  useIncognito?: boolean
  /** Browser cookie store to use when reading cookies for injected requests. */
  cookieStoreId?: string
  /** Skip the primary request and execute directly in the temp context. */
  forceTempWindow?: boolean
  /** Local observer for the remote upstream fetch lifecycle. */
  transportLifecycleObserver?: ApiTransportRemoteLifecycleObserver
  browserSessionFallback?: BrowserSessionFallback
  /** Check local state just before handing the request to the background. */
  beforeHandoff?: () => void
  beforeDispatch?: () => Promise<void>
}
