import {
  AUTO_DETECT_FAILURE_REASONS,
  type AutoDetectFailureReason,
} from "~/constants/autoDetect"
import { CHECK_IN_DISCOVERY_DECISION_OUTCOMES } from "~/constants/checkIn"
import type { AccountSiteType } from "~/constants/siteType"
import type { AccountAutoDetectRecoveryData } from "~/services/accounts/autoDetect/recovery"
import { createPersistedSiteAccount } from "~/services/accounts/editing/accountDefaults"
import { getSiteName } from "~/services/accounts/identity/siteName"
import type { AccountBootstrapFacts } from "~/services/apiAdapters/contracts/accountBootstrap"
import type {
  AccountCompletionAdapterResult,
  AccountCompletionHelpers,
  AccountCompletionRuntimeContext,
} from "~/services/apiAdapters/contracts/accountCompletion"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { bindApiTransportRequest } from "~/services/apiTransport/recovery"
import {
  API_DIRECT_REQUEST_REASONS,
  API_SERVICE_FETCH_CONTEXT_KINDS,
} from "~/services/apiTransport/type"
import type {
  ApiServiceFetchContext,
  ApiServiceRequest,
} from "~/services/apiTransport/type"
import {
  createCompatibilityCheckInConfig,
  getNewAccountAutomaticExecutionDefault,
} from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { discoverCheckInMethods } from "~/services/checkin/autoCheckin/discovery/discovery"
import { mergeCheckInDiscoveryResults } from "~/services/checkin/autoCheckin/domain"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import type { AutoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers/registry"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"

import {
  AutoDetectCompletionError,
  type AutoDetectCompletionData,
  type AutoDetectCompletionRequest,
  type DetectedAccountIdentity,
} from "./types"

const COORDINATED_DISCOVERY_GRACE_PERIOD_MS = 3_500

export { AutoDetectCompletionError }

const logger = createLogger("AccountAutoDetectCompletion")

/**
 * Resolves the most specific auto-detect completion reason available for analytics.
 */
export function getAutoDetectCompletionFailureReason(
  error: unknown,
): AutoDetectFailureReason {
  return error instanceof AutoDetectCompletionError
    ? error.reason
    : AUTO_DETECT_FAILURE_REASONS.UnexpectedException
}

/**
 * Keeps only auto-detect fetch contexts that are safe to reuse in service calls.
 */
function getAutoDetectFetchContext(
  detected: DetectedAccountIdentity,
): ApiServiceFetchContext | undefined {
  const fetchContext = detected.fetchContext
  if (fetchContext?.kind === API_SERVICE_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT) {
    return fetchContext
  }

  if (fetchContext?.kind === API_SERVICE_FETCH_CONTEXT_KINDS.CURRENT_TAB) {
    if (
      typeof fetchContext.tabId === "number" &&
      typeof fetchContext.origin === "string" &&
      fetchContext.origin.trim()
    ) {
      return fetchContext
    }
  }

  if (fetchContext?.incognito === true || fetchContext?.cookieStoreId) {
    return fetchContext
  }

  return undefined
}

/**
 * Builds the shared service request shape used by completion probes.
 */
function createAutoDetectApiRequest(params: {
  baseUrl: string
  auth: ApiServiceRequest["auth"]
  cookieAuthSessionCookie?: string
  fetchContext?: ApiServiceFetchContext
  protectionBypassExecution?: ProtectionBypassExecution
}): ApiServiceRequest {
  return bindApiTransportRequest(
    {
      baseUrl: params.baseUrl,
      auth: params.auth,
      ...(params.cookieAuthSessionCookie
        ? { cookieAuthSessionCookie: params.cookieAuthSessionCookie }
        : {}),
      ...(params.fetchContext ? { fetchContext: params.fetchContext } : {}),
      ...(params.protectionBypassExecution
        ? { protectionBypassExecution: params.protectionBypassExecution }
        : {}),
    },
    API_DIRECT_REQUEST_REASONS.CallerManaged,
  )
}

/**
 * Normalizes optional service and detected string fields.
 */
function trimString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

/**
 * Creates the persisted check-in shape used by auto-detected accounts.
 */
function createInitialCheckInConfig(input: {
  supported: boolean
  siteType: AccountSiteType
  siteUrl: string
  automaticExecutionEnabled?: boolean
}) {
  return createCompatibilityCheckInConfig({
    siteType: input.siteType,
    supported: input.supported,
    automaticExecutionEnabled:
      input.automaticExecutionEnabled ??
      getNewAccountAutomaticExecutionDefault(input.siteType, input.siteUrl),
    customCheckIn: {
      url: "",
      redeemUrl: "",
      openRedeemWithCheckIn: true,
      isCheckedInToday: false,
    },
  })
}

const createMissingAccountCompletionCapabilityError = (siteType: string) =>
  new Error(`accountCompletion is not implemented for ${siteType}`)

const createCompletionError = (
  reason: AutoDetectFailureReason,
  cause: unknown,
) => new AutoDetectCompletionError(reason, cause)

const createAccountCompletionHelpers = (params: {
  url: string
  siteType: AccountSiteType
  onRecoveryData?: (data: AccountAutoDetectRecoveryData) => void
}): AccountCompletionHelpers => ({
  createServiceRequest(input: {
    baseUrl: string
    auth: ApiServiceRequest["auth"]
    context: AccountCompletionRuntimeContext
  }) {
    return createAutoDetectApiRequest({
      baseUrl: input.baseUrl,
      auth: input.auth,
      cookieAuthSessionCookie: input.context.cookieAuthSessionCookie,
      fetchContext: input.context.fetchContext,
      protectionBypassExecution: input.context.protectionBypassExecution,
    })
  },
  fetchSiteName(bootstrapFacts: AccountBootstrapFacts | null) {
    return getSiteName(params.url, params.siteType, bootstrapFacts)
  },
  createCompletionError,
  trimString,
  createInitialCheckInConfig(input) {
    return createInitialCheckInConfig({
      ...input,
      siteType: params.siteType,
      siteUrl: params.url,
    })
  },
  handleCheckInSupportFetchFailure(error: unknown) {
    logger.warn("Auto-detect check-in support probe failed", {
      siteType: params.siteType,
      error: getErrorMessage(error),
    })
    return false as const
  },
  captureRecoveryData(data) {
    params.onRecoveryData?.(data)
  },
})

/**
 * Completes a detected identity with service-backed token, status, and defaults.
 */
export async function completeAutoDetectedAccount(
  request: AutoDetectCompletionRequest,
  options?: {
    coordinatedGracePeriodMs?: number
    registry?: AutoCheckinMethodRegistry
  },
): Promise<AutoDetectCompletionData> {
  const {
    url,
    requestedAuthType,
    cookieAuthSessionCookie,
    detected,
    autoDetectContext,
    protectionBypassExecution,
  } = request
  const { siteType } = detected
  const autoDetectFetchContext = getAutoDetectFetchContext(detected)
  const completionContext: AccountCompletionRuntimeContext = {
    ...(cookieAuthSessionCookie ? { cookieAuthSessionCookie } : {}),
    ...(autoDetectFetchContext ? { fetchContext: autoDetectFetchContext } : {}),
    ...(protectionBypassExecution ? { protectionBypassExecution } : {}),
  }
  const accountCompletion =
    getSiteTypeCapabilities(siteType).account?.completion
  if (!accountCompletion) {
    throw new AutoDetectCompletionError(
      AUTO_DETECT_FAILURE_REASONS.UnexpectedException,
      createMissingAccountCompletionCapabilityError(siteType),
    )
  }

  const earlyUserId = trimString(detected.userId)
  const earlyAccessToken = trimString(
    detected.accessToken ?? request.existingAccessToken,
  )
  const earlyHasAuth = Boolean(
    earlyAccessToken ||
    cookieAuthSessionCookie ||
    requestedAuthType === AuthTypeEnum.Cookie ||
    requestedAuthType === AuthTypeEnum.None,
  )
  const registry = options?.registry ?? autoCheckinMethodRegistry
  const candidateMethodIds = registry
    .getCandidates(siteType, url, requestedAuthType)
    .map(({ id }) => id)
  const canProbeEarly =
    candidateMethodIds.length > 0 && Boolean(earlyUserId) && earlyHasAuth

  const earlyAbortController = new AbortController()
  const startedAt = Date.now()
  const gracePeriodMs =
    options?.coordinatedGracePeriodMs ?? COORDINATED_DISCOVERY_GRACE_PERIOD_MS
  const earlyAuthType =
    requestedAuthType ??
    (earlyAccessToken ? AuthTypeEnum.AccessToken : AuthTypeEnum.None)

  const initialCheckIn = createInitialCheckInConfig({
    supported: false,
    siteType,
    siteUrl: url,
  })

  const earlyDiscoveryPromise = canProbeEarly
    ? discoverCheckInMethods({
        account: createPersistedSiteAccount({
          id: `auto-detect:${earlyUserId}`,
          now: startedAt,
          account: {
            site_name: "",
            site_url: url,
            site_type: siteType,
            exchange_rate: 0,
            account_info: {
              id: earlyUserId,
              access_token: earlyAccessToken,
              username: "",
              quota: 0,
              today_prompt_tokens: 0,
              today_completion_tokens: 0,
              today_quota_consumption: 0,
              today_requests_count: 0,
              today_income: 0,
            },
            authType: earlyAuthType,
            ...(cookieAuthSessionCookie
              ? { cookieAuth: { sessionCookie: cookieAuthSessionCookie } }
              : {}),
            checkIn: initialCheckIn,
            health: { status: SiteHealthStatus.Unknown },
            notes: "",
            tagIds: [],
            disabled: false,
            excludeFromTotalBalance: false,
            excludeFromTodayIncome: false,
            last_sync_time: 0,
          },
        }),
        config: initialCheckIn,
        request: createAutoDetectApiRequest({
          baseUrl: url,
          auth: {
            authType: earlyAuthType,
            userId: earlyUserId,
            accessToken: earlyAccessToken,
          },
          cookieAuthSessionCookie,
          fetchContext: completionContext.fetchContext,
          protectionBypassExecution:
            completionContext.protectionBypassExecution,
        }),
        registry,
        signal: earlyAbortController.signal,
        observedAt: startedAt,
      }).catch((error) => {
        logger.warn("Early check-in discovery error", {
          error: getErrorMessage(error),
        })
        return null
      })
    : null

  let completed: AccountCompletionAdapterResult
  try {
    completed = await accountCompletion.complete(
      {
        url,
        requestedAuthType,
        ...(request.existingAccessToken
          ? { existingAccessToken: request.existingAccessToken }
          : {}),
        ...(request.loadSavedAccessTokens
          ? { loadSavedAccessTokens: request.loadSavedAccessTokens }
          : {}),
        detected,
        autoDetectContext,
        context: completionContext,
      },
      createAccountCompletionHelpers({
        url,
        siteType,
        onRecoveryData: request.onRecoveryData,
      }),
    )
  } catch (error) {
    if (canProbeEarly) {
      earlyAbortController.abort()
    }
    throw error
  }

  request.onRecoveryData?.(completed)

  const elapsedMs = Date.now() - startedAt
  const remainingGraceMs = Math.max(0, gracePeriodMs - elapsedMs)

  const credentialsMatch =
    canProbeEarly &&
    trimString(completed.userId) === earlyUserId &&
    trimString(completed.accessToken) === earlyAccessToken &&
    (!cookieAuthSessionCookie || completed.authType === earlyAuthType)

  let completedWithDiscovery: AccountCompletionAdapterResult

  if (credentialsMatch && earlyDiscoveryPromise) {
    let discoveryResult: Awaited<typeof earlyDiscoveryPromise>
    if (remainingGraceMs > 0) {
      let graceTimer: ReturnType<typeof setTimeout> | undefined
      try {
        discoveryResult = await Promise.race([
          earlyDiscoveryPromise,
          new Promise<null>((resolve) => {
            graceTimer = setTimeout(() => {
              earlyAbortController.abort()
              resolve(null)
            }, remainingGraceMs)
          }),
        ])
      } finally {
        if (graceTimer) clearTimeout(graceTimer)
      }
    } else {
      earlyAbortController.abort()
      discoveryResult = await Promise.race([
        earlyDiscoveryPromise,
        Promise.resolve(null),
      ])
    }

    if (discoveryResult) {
      const automaticExecutionEnabled =
        discoveryResult.decision.outcome ===
        CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unsupported
          ? false
          : completed.checkIn.automaticExecutionEnabled
      completedWithDiscovery = {
        ...completed,
        checkIn: {
          ...mergeCheckInDiscoveryResults({
            config: completed.checkIn,
            candidateMethodIds,
            detections: discoveryResult.detections,
            statuses: discoveryResult.statuses,
            completedAt: startedAt,
          }),
          automaticExecutionEnabled,
        },
      }
    } else {
      completedWithDiscovery = completed
    }
  } else {
    if (canProbeEarly) {
      earlyAbortController.abort()
    }

    if (candidateMethodIds.length > 0 && remainingGraceMs > 0) {
      completedWithDiscovery = await discoverCompletedCheckIn({
        url,
        siteType,
        completed,
        cookieAuthSessionCookie,
        registry,
        deadlineMs: remainingGraceMs,
        request: createAutoDetectApiRequest({
          baseUrl: url,
          auth: {
            authType: completed.authType,
            userId: completed.userId,
            accessToken: completed.accessToken,
          },
          cookieAuthSessionCookie,
          fetchContext: completionContext.fetchContext,
          protectionBypassExecution:
            completionContext.protectionBypassExecution,
        }),
      })
    } else {
      completedWithDiscovery = completed
    }
  }

  return {
    ...completedWithDiscovery,
    siteType,
    ...(autoDetectFetchContext ? { fetchContext: autoDetectFetchContext } : {}),
    autoDetectContext,
  }
}

/** Runs bounded check-in discovery against the completed account draft. */
export async function discoverCompletedCheckIn(params: {
  url: string
  siteType: AccountSiteType
  completed: AccountCompletionAdapterResult
  cookieAuthSessionCookie?: string
  request?: ApiServiceRequest
  registry?: AutoCheckinMethodRegistry
  observedAt?: number
  perAdapterTimeoutMs?: number
  deadlineMs?: number
}): Promise<AccountCompletionAdapterResult> {
  const account = createPersistedSiteAccount({
    id: `auto-detect:${params.completed.userId}`,
    now: Date.now(),
    account: {
      site_name: params.completed.siteName,
      site_url: params.url,
      site_type: params.siteType,
      exchange_rate: params.completed.exchangeRate ?? 0,
      account_info: {
        id: params.completed.userId,
        access_token: params.completed.accessToken,
        username: params.completed.username,
        quota: 0,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
      authType: params.completed.authType,
      ...(params.cookieAuthSessionCookie
        ? { cookieAuth: { sessionCookie: params.cookieAuthSessionCookie } }
        : {}),
      login: params.completed.login,
      checkIn: params.completed.checkIn,
      health: { status: SiteHealthStatus.Unknown },
      notes: "",
      tagIds: [],
      disabled: false,
      excludeFromTotalBalance: false,
      excludeFromTodayIncome: false,
      last_sync_time: 0,
    },
  })
  const discovery = await discoverCheckInMethods({
    account,
    config: params.completed.checkIn,
    request: params.request,
    registry: params.registry,
    observedAt: params.observedAt,
    perAdapterTimeoutMs: params.perAdapterTimeoutMs,
    deadlineMs: params.deadlineMs,
  })
  const automaticExecutionEnabled =
    discovery.decision.outcome ===
    CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unsupported
      ? false
      : discovery.config.automaticExecutionEnabled
  return {
    ...params.completed,
    checkIn: {
      ...discovery.config,
      automaticExecutionEnabled,
    },
  }
}
