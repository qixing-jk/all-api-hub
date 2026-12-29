import type { AccountSiteType } from "~/constants/siteType"
import type { ConsoleCookieBinding } from "~/services/accountSiteDefinitions/accountCookies"
import type { DeferredAbortDeadline } from "~/services/apiTransport/abortableTask"
import type { CookieRequestSession } from "~/services/apiTransport/headerOverrides"
import type { RequestScheduling } from "~/services/apiTransport/requestScheduling"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import { type AuthTypeEnum } from "~/types"
import type {
  RepairHandoff,
  SavedReadHandoff,
  TempWindowFallbackAllowlist,
  TempWindowRequestSource,
  TempWindowResponseType,
} from "~/types/tempWindowFetch"
import type { DispatchBoundRequestInit } from "~/utils/browser/requestInitMessage"

export interface ApiResponse<T = any> {
  success: boolean
  data: T
  message: string
}

/** Serializable HTTP result shared by every extension fetch context. */
export interface ApiTransportResponse<T = unknown> {
  ok: boolean
  status: number
  headers: Readonly<Record<string, string>>
  body: T
}

export type ApiResponseErrorKind = "business" | "http"

export interface DecodedApiResponseError {
  kind: ApiResponseErrorKind
  message?: string
  upstreamCode?: string
  /** True for local HTTP fallback copy that cannot establish a site rejection. */
  unattributedMessage?: boolean
}

/**
 * Interprets one provider response without performing disclosure or redaction.
 * Implementations must be total for unknown bodies and return null when the
 * response does not match their protocol, or mark a local HTTP fallback message
 * as unattributed.
 */
export type ApiResponseErrorDecoder = (
  response: ApiTransportResponse<unknown>,
  context: { endpoint: string },
) => DecodedApiResponseError | null

export interface AuthConfig {
  /** 认证类型: cookie | access_token | none */
  authType: AuthTypeEnum
  /** Cookie string used as a fallback when browser cookie injection is unavailable. */
  cookie?: string
  /** Access token used by token/access-token authentication. */
  accessToken?: string
  /** User ID used by cookie auth and compatible site headers. */
  userId?: number | string
  /** Sub2API refresh token, used by extension-managed sessions. */
  refreshToken?: string
  /** Sub2API access-token expiry timestamp in milliseconds since epoch. */
  tokenExpiresAt?: number
}

export const API_TRANSPORT_FETCH_CONTEXT_KINDS = {
  CURRENT_TAB: "current-tab",
  BROWSER_CONTEXT: "browser-context",
} as const

export const API_SERVICE_FETCH_CONTEXT_KINDS = API_TRANSPORT_FETCH_CONTEXT_KINDS

export const API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES = {
  Allow: "allow",
  Forbid: "forbid",
} as const

export type ApiTransportCurrentTabFallbackMode =
  (typeof API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES)[keyof typeof API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES]

/** Browser session partition shared by tab reads and temporary contexts. */
export type ApiTransportBrowserFetchContext = {
  incognito?: boolean
  cookieStoreId?: string
}

/** Opaque read handle for credentials kept in one content document. */
export type ApiTransportBrowserSessionBinding = { id: string; userId: string }

export type ApiTransportFetchContext =
  | (ApiTransportBrowserFetchContext & {
      kind: typeof API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB
      tabId: number
      origin: string
      browserSession?: ApiTransportBrowserSessionBinding
      /** Report when a read fails as the bound top-level document exits. */
      reportPageHide?: boolean
    })
  | (ApiTransportBrowserFetchContext & {
      kind: typeof API_TRANSPORT_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT
    })
// Legacy alias still imported by src/ and tests/ during the transport migration.
// New code should use ApiTransportFetchContext directly.
export type ApiServiceFetchContext = ApiTransportFetchContext

export const API_AUTH_TOKEN_MODES = {
  Bearer: "bearer",
  Raw: "raw",
} as const

export type ApiAuthTokenMode =
  (typeof API_AUTH_TOKEN_MODES)[keyof typeof API_AUTH_TOKEN_MODES]

/**
 * Builds a log-safe summary of a fetch context without exposing cookie-store values.
 */
export function summarizeApiTransportFetchContext(
  fetchContext: ApiTransportFetchContext | undefined,
) {
  if (!fetchContext) return undefined

  return {
    kind: fetchContext.kind,
    incognito: fetchContext.incognito === true,
    hasCookieStoreId: Boolean(fetchContext.cookieStoreId),
    ...(fetchContext.kind === API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB
      ? {
          tabId: fetchContext.tabId,
          origin: fetchContext.origin,
        }
      : {}),
  }
}

export const summarizeApiServiceFetchContext = summarizeApiTransportFetchContext

export interface ApiTransportRequestObserver {
  onDispatch(): void
  onResponse(): void
  /**
   * An admitted read succeeded with this recovered Cookie. Generation is the
   * process-local recovery order, assigned before the retry starts.
   */
  onCookieRecovered?(cookie: string, generation: number): void
  /** Provider protocol confirmed one mutating request succeeded, before any follow-up. */
  onMutationAccepted?(): void
  /** Clears pre-handler evidence before a bounded recovered mutation attempt. */
  onPreHandlerUnauthorized?(): void
}

export const API_DIRECT_REQUEST_REASONS = {
  Passive: "passive",
  CallerManaged: "caller_managed",
  CredentialIsolation: "credential_isolation",
  ProviderProtocol: "provider_protocol",
} as const

export type ApiDirectRequestReason =
  (typeof API_DIRECT_REQUEST_REASONS)[keyof typeof API_DIRECT_REQUEST_REASONS]

/** Absence of invocation intent must be an explicit choice, never an omitted field. */
export type ApiTransportRecovery =
  | {
      protectionBypassExecution: ProtectionBypassExecution
      directRequestReason?: never
    }
  | {
      protectionBypassExecution?: undefined
      directRequestReason: ApiDirectRequestReason
    }

export const API_OPERATION_SEMANTICS = {
  Read: "read",
  Mutation: "mutation",
} as const

export type ApiOperationSemantics =
  (typeof API_OPERATION_SEMANTICS)[keyof typeof API_OPERATION_SEMANTICS]

export type ApiTransportRequest = ApiTransportRequestFields &
  ApiTransportRecovery

export interface ApiTransportRequestFields {
  /** Known account/managed site type used to select a client request budget. */
  siteType?: AccountSiteType
  /**
   * Second static credential for providers whose console splits capabilities
   * across credential classes (for example key management vs. billing).
   * Never a substitute for `auth.accessToken`.
   */
  aimlApiKey?: string
  /** Explicit private credentials: direct transport only, with no ambient Cookie fallback. */
  cookieSession?: CookieRequestSession
  /** A challenged Firefox request must keep the same deployment and browser profile. */
  firefoxCookieBinding?: ConsoleCookieBinding & {
    siteType: AccountSiteType
    storeId?: string
    incognito?: boolean
  }
  /** Credential-owned headers applied last by the extension transport. */
  requestHeaders?: Record<string, string>
  requestScheduling?: RequestScheduling
  auth: AuthConfig
  baseUrl: string
  /** Management API address; `baseUrl` remains the browser session address. */
  managementApiBaseUrl?: string
  data?: Record<string, any>
  accountId?: string
  /** Explicit account operation admission; passive probes leave this unset. */
  allowAccountCredentialRecovery?: boolean
  abortSignal?: AbortSignal
  /** Maximum dispatched request duration; limiter queue time is excluded. */
  requestTimeoutMs?: number
  /** Shared process-local deadline for one higher-level account operation. */
  abortDeadline?: DeferredAbortDeadline
  cookieAuthSessionCookie?: string
  fetchContext?: ApiTransportFetchContext
  /** Controls whether a failed current-tab dispatch may fall back to extension fetch. */
  currentTabFallback?: ApiTransportCurrentTabFallbackMode
  /** Originating extension surface for temporary-window presentation policy. */
  tempWindowRequestSource?: TempWindowRequestSource
  /** Force the request through the protected temporary context from the start. */
  forceTempWindow?: boolean
  /**
   * Only a local outer lease for the actual origin authorizes nested dispatch.
   * Legacy serializable flags have no effect.
   */
  bypassSiteRequestLimit?: boolean | (() => string)
  /** Local check on site admission and before sending or handing off a request. */
  isRequestCurrent?: () => boolean
  /** Process-local operation guard for each dispatch, including queued follow-up reads. */
  beforeDispatch?: (() => Promise<void>) & { savedRead?: SavedReadHandoff }
  /** Local admission for writes only, after any inventory reads and site scheduling. */
  beforeMutationDispatch?: (() => Promise<void>) & {
    repairHandoff?: RepairHandoff
  }
  /** Process-local lifecycle evidence; callbacks must never cross extension messaging. */
  observer?: ApiTransportRequestObserver
  /** Process-local HTTP lifecycle, independent of adapter-specific mutation evidence. */
  fetchObserver?: {
    onDispatch(): void
    /** The dispatched fetch received a response or finished without one. */
    onSettled(): void
  }
}

export type ApiServiceRequest = ApiTransportRequest

export interface BrowserSessionFallback {
  /** A readback may authorize replay only until an absolute dispatch deadline. */
  shouldReplayMutation?: () => Promise<boolean | { dispatchDeadlineAt: number }>
  /**
   * Opts a server-deduplicated mutation into one retry on a recognized challenge.
   * Revalidates the operation immediately before browser dispatch.
   */
  beforeMutationReplay?: () => Promise<void>
}

export interface FetchApiOptions {
  endpoint: string
  /** Retain the saved Bearer token when a same-origin HTTPS fallback uses browser cookies. */
  browserSessionFallback?: BrowserSessionFallback
  /** Process-local guard run immediately before local fetch or browser handoff. */
  beforeDispatch?: () => Promise<void>
  /**
   * Mutation prohibits ordinary replay. Read opts POST and text API reads into
   * same-origin HTTPS Bearer recovery for verified direct script challenges.
   * It never authorizes replay after an ambiguous POST dispatch.
   */
  operationSemantics?: ApiOperationSemantics
  options?: DispatchBoundRequestInit
  responseType?: TempWindowResponseType
  tempWindowFallback?: TempWindowFallbackAllowlist
  currentTabTransport?: "prefer" | "disabled"
  authTokenMode?: ApiAuthTokenMode
  /** Process-local provider decoder; it never crosses extension messaging. */
  errorResponseDecoder?: ApiResponseErrorDecoder
  /** Inspect an isolated snapshot before decoding, excluding direct cross-origin redirects. */
  onParsedResponse?: (response: Readonly<ApiTransportResponse>) => void
}

export interface OpenAIAuthParams {
  beforeDispatch?: () => Promise<void>
  requestHeaders?: Record<string, string>
  requestScheduling?: RequestScheduling
  baseUrl: string
  apiKey: string
  abortSignal?: AbortSignal
}

export type UpstreamModelItem = {
  id: string
  object: "model"
  created: number
  owned_by: string
}

export type UpstreamModelList = UpstreamModelItem[]
