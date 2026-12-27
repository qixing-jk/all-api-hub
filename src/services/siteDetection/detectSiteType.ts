import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import { isAnyRouterConsole } from "~/services/accountSiteDefinitions/deployments"
import {
  getAccountSiteCompatUserIdHeaderRules,
  getAccountSiteDomainRules,
  getAccountSiteTitleRules,
} from "~/services/accountSiteOnboarding/registry"
import { readPublicSiteStatus } from "~/services/apiService/newApiFamily/default/accountBootstrap"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { detectsPmplan } from "~/services/apiService/pmplan/detection"
import { SUB2API_AUTH_ME_ENDPOINT } from "~/services/apiService/sub2api/type"
import {
  composeAbortSignals,
  createDeferredAbortDeadline,
  runAbortableTask,
} from "~/services/apiTransport/abortableTask"
import { ApiError } from "~/services/apiTransport/errors"
import {
  publicProbeScheduling,
  readPublicProbe,
} from "~/services/apiTransport/publicProbe"
import { bindApiTransportRequest } from "~/services/apiTransport/recovery"
import { reportRemoteRateLimit } from "~/services/apiTransport/remoteRateLimit"
import { fetchApi } from "~/services/apiTransport/request"
import type { RequestScheduling } from "~/services/apiTransport/requestScheduling"
import {
  getSiteCooldown,
  SiteRequestDeferred,
  withSiteApiRequestTask,
} from "~/services/apiTransport/siteRequestLimiter"
import {
  API_DIRECT_REQUEST_REASONS,
  type ApiTransportResponse,
} from "~/services/apiTransport/type"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import {
  canUseTempWindowFetch,
  tempWindowFetch,
} from "~/utils/browser/tempWindowFetch"
import { safeRandomUUID } from "~/utils/core/identifier"
import { createLogger } from "~/utils/core/logger"

/** Local-only controls travel with the existing attempt guard across detection sources. */
type ProbeGuard = (() => boolean) & {
  probeSignal?: AbortSignal
  probeScheduling?: RequestScheduling
}
const logger = createLogger("DetectSiteType")
const COMPAT_USER_ID_HEADER_MESSAGE_RULES =
  getAccountSiteCompatUserIdHeaderRules().map(({ headerName, siteType }) => ({
    siteType,
    regex: new RegExp(
      headerName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/-/g, "[-_ ]?"),
      "i",
    ),
  }))
const VOAPI_V2_USER_INFO_ENDPOINT = "/api/user/info"
const PUBLIC_PROBE_TIMEOUT_MS = 5_000

/** A confirmed refusal came from a dispatched browser read. */
class TitleRateLimitError extends Error {
  readonly dispatched = true
  readonly statusCode = 429
  constructor(readonly retryAt?: number) {
    super("HTTP 429")
  }
}

/**
 * Fetch the raw HTML title from the site root.
 *
 * not get final title after js execution, because some sites may change title after load, but we want the original one for better site type detection accuracy.
 */
export const fetchSiteOriginalTitle = async (
  url: string,
  protectionBypassExecution?: ProtectionBypassExecution,
  signal?: AbortSignal,
  scheduling = publicProbeScheduling,
) => {
  const parseTitle = (html: string) => {
    const match = html.match(/<title>(.*?)<\/title>/i) // simple, case-insensitive title extract
    return match ? match[1] : ""
  }

  const fetchUrl = new URL("/", url).toString()
  const tempRequestId = safeRandomUUID(`fetch-title-${fetchUrl}`)

  // 尝试临时上下文获取标题，确保通过 WAF/盾后读取真实页面内容
  try {
    if (protectionBypassExecution && (await canUseTempWindowFetch())) {
      signal?.throwIfAborted()
      const tempResult = await withSiteApiRequestTask(
        fetchUrl,
        async () => {
          const result = await tempWindowFetch({
            originUrl: fetchUrl,
            fetchUrl,
            responseType: "text",
            fetchOptions: {
              credentials: "include",
              cache: "no-store",
            },
            requestId: tempRequestId,
            protectionBypassExecution,
          })

          if (reportRemoteRateLimit(fetchUrl, result))
            throw new TitleRateLimitError(getSiteCooldown(fetchUrl))
          return result
        },
        signal,
        scheduling,
      )
      if (tempResult?.success && typeof tempResult.data === "string") {
        const title = parseTitle(tempResult.data)
        logger.debug("原始 document title (temp context)", { title })
        return title
      }
    }
  } catch (error) {
    if (
      error instanceof SiteRequestDeferred ||
      error instanceof TitleRateLimitError
    )
      throw error
    logger.warn("temp context title fetch failed, fallback", error)
  }

  // 临时上下文失败则直接 fetch，可能拿到缓存或被 WAF 误拦截，但总比没有数据好
  signal?.throwIfAborted()
  const html = await fetchApi<string>(
    bindApiTransportRequest(
      {
        baseUrl: url,
        auth: { authType: AuthTypeEnum.None },
        abortSignal: signal,
        requestScheduling: scheduling,
        protectionBypassExecution,
      },
      API_DIRECT_REQUEST_REASONS.CallerManaged,
    ),
    {
      endpoint: "/",
      responseType: "text",
      options: {
        cache: "no-store",
      },
    },
    true,
  )
  const title = parseTitle(html)
  logger.debug("原始 document title (direct fetch)", { title })
  return title
}

/**
 * Matches one piece of detection text (page title, public site name, or upstream
 * auth message) against the registered title rules.
 */
function matchAccountSiteTitleRules(text: string): AccountSiteType {
  for (const rule of getAccountSiteTitleRules()) {
    if (rule.regex.test(text)) {
      return rule.name
    }
  }

  return SITE_TYPES.UNKNOWN
}

/**
 * Resolves the first detection text that identifies a registered site type,
 * in the order the caller ranked them.
 */
function matchFirstIdentifyingText(
  ...texts: (string | undefined)[]
): AccountSiteType {
  for (const text of texts) {
    if (text === undefined) continue

    const matchedType = matchAccountSiteTitleRules(text)
    if (matchedType !== SITE_TYPES.UNKNOWN) {
      return matchedType
    }
  }

  return SITE_TYPES.UNKNOWN
}

/**
 * Runs ordered matching against an API error message:
 * 1. Known site-specific compat user-id header markers from upstream auth errors
 * 2. Legacy Cookie probes also match the full text against title rules.
 */
function detectAccountSiteTypeFromApiErrorMessage(
  message: string,
  authType: AuthTypeEnum.Cookie | AuthTypeEnum.None,
): AccountSiteType {
  const normalizedMessage = message.trim()
  if (!normalizedMessage) {
    return SITE_TYPES.UNKNOWN
  }

  for (const knownRule of COMPAT_USER_ID_HEADER_MESSAGE_RULES) {
    if (knownRule.regex.test(normalizedMessage)) {
      return knownRule.siteType
    }
  }

  return authType === AuthTypeEnum.Cookie
    ? matchAccountSiteTitleRules(normalizedMessage)
    : SITE_TYPES.UNKNOWN
}

/** Branded forks can share this header, so more specific protocol evidence wins. */
function hasNewApiSignature({ headers, body }: ApiTransportResponse): boolean {
  return Boolean(
    headers["x-new-api-version"]?.trim() &&
    isJsonObject(body) &&
    ((body.success === true && isJsonObject(body.data)) ||
      (body.success === false && typeof body.message === "string")),
  )
}

/** Check the existing identity probe even when a signed-in console returns no auth error. */
async function detectNewApiFamilySiteType(
  url: string,
  {
    statusIdentifiesNewApi,
    authType,
    isCurrent,
    protectionBypassExecution,
    deferNewApi,
    signal,
  }: {
    statusIdentifiesNewApi: boolean
    authType: AuthTypeEnum.Cookie | AuthTypeEnum.None
    isCurrent?: ProbeGuard
    protectionBypassExecution?: ProtectionBypassExecution
    deferNewApi?: () => void
    signal?: AbortSignal
  },
): Promise<AccountSiteType> {
  let identifiesNewApi = statusIdentifiesNewApi
  let observedIdentity = false
  // The anonymous probe must not wait out a long origin cooldown after a 429.
  const deadline =
    authType === AuthTypeEnum.None
      ? createDeferredAbortDeadline(PUBLIC_PROBE_TIMEOUT_MS)
      : undefined
  const combined = composeAbortSignals([signal, deadline?.signal])
  deadline?.start()
  try {
    await newApiFamilyRequests.data<unknown>(
      bindApiTransportRequest(
        {
          baseUrl: url,
          auth: { authType },
          abortSignal: combined.signal,
          requestScheduling:
            isCurrent?.probeScheduling ?? publicProbeScheduling,
          protectionBypassExecution,
          ...(isCurrent ? { isRequestCurrent: isCurrent } : {}),
        },
        API_DIRECT_REQUEST_REASONS.CallerManaged,
      ),
      {
        endpoint: "/api/user/self",
        onParsedResponse: (response) => {
          observedIdentity = true
          identifiesNewApi ||= hasNewApiSignature(response)
        },
        options: {
          cache: "no-store",
        },
      },
    )
  } catch (error) {
    if (error instanceof ApiError) {
      // Anonymous hints require protocol evidence and a provider-decoded message.
      if (
        authType === AuthTypeEnum.Cookie ||
        (observedIdentity && identifiesNewApi && !error.unattributedMessage)
      ) {
        const matched = detectAccountSiteTypeFromApiErrorMessage(
          error.message,
          authType,
        )
        if (matched !== SITE_TYPES.UNKNOWN) return matched
      }
    } else if (!statusIdentifiesNewApi) {
      throw error
    }
  } finally {
    combined.dispose()
    deadline?.dispose()
  }
  if (!identifiesNewApi) return SITE_TYPES.UNKNOWN
  if (!deferNewApi) return SITE_TYPES.NEW_API
  deferNewApi()
  return SITE_TYPES.UNKNOWN
}

/**
 * Returns whether a parsed response body is a plain JSON object.
 */
function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Probe Sub2API's JWT identity endpoint without opening a browser context.
 *
 * Source: https://github.com/Wei-Shaw/sub2api
 * `/api/v1/auth/me` is protected by JWT middleware; without Authorization,
 * upstream returns HTTP 401 with the exact `{ code: "UNAUTHORIZED", message:
 * "Authorization header is required" }` envelope. Do not generalize from
 * arbitrary error codes.
 */
async function detectSub2ApiFromAuthEndpoint(
  url: string,
  signal?: AbortSignal,
  scheduling = publicProbeScheduling,
): Promise<AccountSiteType> {
  try {
    return await readPublicProbe(
      new URL(SUB2API_AUTH_ME_ENDPOINT, url),
      {
        signal,
        method: "GET",
        cache: "no-store",
        credentials: "omit",
      },
      async (response): Promise<AccountSiteType> => {
        const contentType = response.headers.get("content-type") || ""
        if (!/\bjson\b/i.test(contentType)) {
          return SITE_TYPES.UNKNOWN
        }

        const responseBody = (await response.json()) as unknown
        const hasSub2ApiAuthFailureEnvelope =
          response.status === 401 &&
          isJsonObject(responseBody) &&
          responseBody.code === "UNAUTHORIZED" &&
          responseBody.message === "Authorization header is required" &&
          Object.keys(responseBody).length === 2
        if (hasSub2ApiAuthFailureEnvelope) {
          return SITE_TYPES.SUB2API
        }
        return SITE_TYPES.UNKNOWN
      },
      scheduling,
      PUBLIC_PROBE_TIMEOUT_MS,
    )
  } catch (error) {
    logger.debug("Sub2API auth endpoint probe failed", { url, error })
  }

  return SITE_TYPES.UNKNOWN
}

/**
 * VoAPI v2 exposes a public account-info endpoint whose successful data includes
 * distinctive balance fields. Unauthenticated auth errors are generic across
 * many APIs, so they are not sufficient evidence to classify a white-label site.
 *
 * Source: https://github.com/VoAPI/VoAPI and observed `/api/user/info`
 * contract: raw JWT auth and `{ code, data, msg }` envelope with account balance
 * fields on success.
 */
async function detectVoApiV2FromProtectedEndpoint(
  url: string,
  signal?: AbortSignal,
  scheduling = publicProbeScheduling,
): Promise<AccountSiteType> {
  try {
    return await readPublicProbe(
      new URL(VOAPI_V2_USER_INFO_ENDPOINT, url),
      {
        signal,
        method: "GET",
        cache: "no-store",
        credentials: "omit",
      },
      async (response): Promise<AccountSiteType> => {
        const contentType = response.headers.get("content-type") || ""
        if (!/\bjson\b/i.test(contentType)) {
          return SITE_TYPES.UNKNOWN
        }

        const responseBody = (await response.json()) as unknown
        if (!isJsonObject(responseBody)) {
          return SITE_TYPES.UNKNOWN
        }

        const code = responseBody.code
        const hasAccountInfoEnvelope =
          response.ok &&
          code === 0 &&
          isJsonObject(responseBody.data) &&
          ("basicBalance" in responseBody.data ||
            "bindBalance" in responseBody.data)

        if (hasAccountInfoEnvelope) {
          return SITE_TYPES.VO_API_V2
        }
        return SITE_TYPES.UNKNOWN
      },
      scheduling,
      PUBLIC_PROBE_TIMEOUT_MS,
    )
  } catch (error) {
    logger.debug("VoAPI v2 protected endpoint probe failed", { url, error })
  }

  return SITE_TYPES.UNKNOWN
}

/**
 * Public status fields that only RixAPI deployments report.
 *
 * RixAPI is a closed-source New API fork that keeps its licence state in the
 * public status payload, so these fields identify the backend regardless of the
 * operator's own brand. They are the only structural signal available for
 * white-label deployments: the shell title carries the operator's name, and a
 * logged-in deployment answers `/api/user/self` without an auth error, so neither
 * the title rules nor the compat-header error fallback can classify them.
 *
 * Source: https://github.com/RixAPI/Rix-API. Observed 2026-09-26 on
 * https://platform.ephone.ai (RixAPI 6.5.17, all three fields) and on the vendor
 * demo https://platform.rixapi.com (all three fields).
 */
const RIX_API_STATUS_SIGNATURE_FIELDS = [
  "rix_version_message",
  "rixapi_license_type",
  "rix_license_enabled",
] as const

// Observed on the Shell demo, APIyi and LaoZhang. The boolean indicates a
// feature setting. Its presence identifies the protocol even when disabled.
const SHELL_API_STATUS_MARKER = "ShellApiLogOptimizerEnabled"
const SHELL_API_STATUS_AUXILIARY_FIELDS = [
  "CustomThemeConfig",
  "CustomDarkThemeConfig",
  "CustomAppList",
] as const

/**
 * Some branded consoles (e.g. SheApi) omit X-New-Api-Version. Match the
 * combination of New API console settings, independent of feature enablement.
 * https://github.com/QuantumNous/new-api/blob/669d774976369e986f03b6e24fff1042f6f94832/controller/misc.go
 */
function hasNewApiConsoleSettings(status: Record<string, unknown>): boolean {
  return (
    typeof status.HeaderNavModules === "string" &&
    typeof status.SidebarModulesAdmin === "string" &&
    typeof status.quota_display_type === "string" &&
    typeof status.checkin_enabled === "boolean"
  )
}

interface PublicSiteStatusSignals {
  /** Only an observed API response can replace a failed title lookup. */
  canRecoverTitle?: boolean
  /** Operator-configured brand, used by the shared title rules. */
  systemName?: string
  /** Whether the deployment reports the RixAPI licence signature. */
  identifiesRixApi: boolean
  identifiesShellApi: boolean
  identifiesNewApi: boolean
  shellAuxiliaryFields?: string[]
}

const NO_STATUS_SIGNALS: PublicSiteStatusSignals = {
  identifiesRixApi: false,
  identifiesShellApi: false,
  identifiesNewApi: false,
}

/**
 * Reads the public status signals used for site-type detection.
 *
 * Each attempt reads all signals from the origin's New API-family status
 * endpoint. Title detection still runs when the status is unavailable.
 * The bypass policy decides whether to use the caller's bypass context.
 */
async function fetchPublicSiteStatusSignals(
  url: string,
  protectionBypassExecution?: ProtectionBypassExecution,
  isCurrent?: ProbeGuard,
  signal?: AbortSignal,
): Promise<PublicSiteStatusSignals> {
  const fallback = { ...NO_STATUS_SIGNALS }

  const readSignals = async (attempt?: ProtectionBypassExecution) => {
    let observedStatus = false
    const siteStatus = await readPublicSiteStatus(
      bindApiTransportRequest(
        {
          baseUrl: new URL("/", url).toString(),
          auth: { authType: AuthTypeEnum.None },
          requestTimeoutMs: PUBLIC_PROBE_TIMEOUT_MS,
          abortSignal: signal,
          requestScheduling:
            isCurrent?.probeScheduling ?? publicProbeScheduling,
          ...(attempt ? { protectionBypassExecution: attempt } : {}),
        },
        API_DIRECT_REQUEST_REASONS.CallerManaged,
      ),
      (response) => {
        observedStatus = true
        // A signed error can identify the protocol even when decoding throws.
        fallback.identifiesNewApi ||= hasNewApiSignature(response)
      },
    )
    if (!siteStatus) return fallback

    const systemName =
      typeof siteStatus.system_name === "string" &&
      siteStatus.system_name.trim()
        ? siteStatus.system_name
        : undefined

    const identifiesShellApi =
      Object.hasOwn(siteStatus, SHELL_API_STATUS_MARKER) &&
      typeof siteStatus[SHELL_API_STATUS_MARKER] === "boolean"

    return {
      ...(systemName ? { systemName } : {}),
      canRecoverTitle: observedStatus,
      identifiesNewApi:
        fallback.identifiesNewApi ||
        (observedStatus && hasNewApiConsoleSettings(siteStatus)),
      identifiesRixApi: RIX_API_STATUS_SIGNATURE_FIELDS.some((field) =>
        Object.hasOwn(siteStatus, field),
      ),
      identifiesShellApi,
      ...(identifiesShellApi && {
        shellAuxiliaryFields: SHELL_API_STATUS_AUXILIARY_FIELDS.filter(
          (field) =>
            Object.hasOwn(siteStatus, field) &&
            typeof siteStatus[field] === "string",
        ),
      }),
    }
  }

  // Detection outcomes are the first thing a site-support report needs, and this
  // probe is otherwise invisible outside the network panel.
  const logSignals = (signals: PublicSiteStatusSignals) => {
    logger.info("public site status signals", {
      url,
      systemName: signals.systemName,
      identifiesNewApi: signals.identifiesNewApi,
      identifiesRixApi: signals.identifiesRixApi,
      identifiesShellApi: signals.identifiesShellApi,
      shellAuxiliaryFields: signals.shellAuxiliaryFields,
    })
    return signals
  }

  try {
    return logSignals(await readSignals(protectionBypassExecution))
  } catch (error) {
    logger.debug("public site status probe failed", { url, error })
  }

  if (
    getSiteCooldown(url) ||
    !protectionBypassExecution ||
    signal?.aborted ||
    isCurrent?.() === false
  )
    return fallback

  // A shielded attempt needs a browser context that some deployments never let
  // load, and a plain read is enough for this public endpoint.
  try {
    return logSignals(await readSignals())
  } catch (error) {
    logger.warn("public site status probe failed without bypass", {
      url,
      error,
    })
    return fallback
  }
}

/**
 * detectAccountSiteTypeFromDomain parses the URL hostname and compares it
 * case-insensitively against account-site domain rules. It returns the matched
 * AccountSiteType rule name, or SITE_TYPES.UNKNOWN when parsing fails or no
 * domain rule matches.
 */
function detectAccountSiteTypeFromDomain(url: string): AccountSiteType {
  try {
    const hostname = new URL(url).hostname.toLowerCase()
    const matchedRule = getAccountSiteDomainRules().find((rule) =>
      rule.hostnames.some((allowedHostname) => allowedHostname === hostname),
    )
    return matchedRule?.name ?? SITE_TYPES.UNKNOWN
  } catch {
    return SITE_TYPES.UNKNOWN
  }
}

interface ExistingTabRecovery {
  /** Retain a generic signature for the existing tab's authorized retry. */
  deferNewApi?: () => void
  /** Consulted only after checking more specific or conflicting signals. */
  priorNewApiSignature?: boolean
}

/** A second pass with usable evidence must not wait out a shared origin cooldown. */
export async function getAccountSiteType(
  url: string,
  protectionBypassExecution?: ProtectionBypassExecution,
  isCurrent?: ProbeGuard,
  recovery?: ExistingTabRecovery,
): Promise<AccountSiteType> {
  if (!recovery?.priorNewApiSignature)
    return classifyAccountSite(
      url,
      protectionBypassExecution,
      isCurrent,
      recovery,
      isCurrent?.probeSignal,
    )

  const deadline = createDeferredAbortDeadline(PUBLIC_PROBE_TIMEOUT_MS)
  deadline.start()
  const combined = composeAbortSignals([
    deadline.signal,
    isCurrent?.probeSignal,
  ])
  try {
    const result = await classifyAccountSite(
      url,
      protectionBypassExecution,
      isCurrent,
      recovery,
      combined.signal,
    )
    return isCurrent?.() === false ? SITE_TYPES.UNKNOWN : result
  } finally {
    combined.dispose()
    deadline.dispose()
  }
}

/** Keep the retry's abort signal local to the requests that can still be cancelled. */
async function classifyAccountSite(
  url: string,
  protectionBypassExecution?: ProtectionBypassExecution,
  isCurrent?: ProbeGuard,
  recovery?: ExistingTabRecovery,
  signal?: AbortSignal,
): Promise<AccountSiteType> {
  if (isAnyRouterConsole(url)) return SITE_TYPES.NEW_API

  const domainSiteType = detectAccountSiteTypeFromDomain(url)
  if (domainSiteType !== SITE_TYPES.UNKNOWN) {
    return domainSiteType
  }

  // Expire only unfinished probes. Completed signals still participate in the
  // same precedence and conflict checks, even if a browser message never returns.
  const probe = <T>(read: () => Promise<T>, fallback?: T): Promise<T> => {
    if (!signal) return read()
    return runAbortableTask(read, { signals: [signal] }).catch((error) => {
      if (signal.aborted && fallback !== undefined) return fallback
      throw error
    })
  }
  const scheduling = isCurrent?.probeScheduling ?? publicProbeScheduling
  const statusRead = probe(
    () =>
      fetchPublicSiteStatusSignals(
        url,
        protectionBypassExecution,
        isCurrent,
        signal,
      ),
    NO_STATUS_SIGNALS,
  )
  const pmplanRead = probe(() => detectsPmplan(url, signal, scheduling), false)
  const voApiV2SiteType = await probe(
    () => detectVoApiV2FromProtectedEndpoint(url, signal, scheduling),
    SITE_TYPES.UNKNOWN,
  )
  if (isCurrent?.() === false) return SITE_TYPES.UNKNOWN
  const protectedSiteType =
    voApiV2SiteType !== SITE_TYPES.UNKNOWN
      ? voApiV2SiteType
      : await probe(
          () => detectSub2ApiFromAuthEndpoint(url, signal, scheduling),
          SITE_TYPES.UNKNOWN,
        )

  const isPmplan = await pmplanRead
  if (isCurrent?.() === false) return SITE_TYPES.UNKNOWN
  if (isPmplan) {
    const status = await statusRead
    return protectedSiteType !== SITE_TYPES.UNKNOWN ||
      status.identifiesShellApi ||
      status.identifiesRixApi
      ? SITE_TYPES.UNKNOWN
      : SITE_TYPES.PMPLAN
  }

  if (protectedSiteType !== SITE_TYPES.UNKNOWN) {
    return (await statusRead).identifiesShellApi
      ? SITE_TYPES.UNKNOWN
      : protectedSiteType
  }

  const [title, publicSiteStatus] = await Promise.all([
    probe(() =>
      fetchSiteOriginalTitle(
        url,
        protectionBypassExecution,
        signal,
        scheduling,
      ),
    ).then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    ),
    statusRead,
  ])

  if (isCurrent?.() === false) return SITE_TYPES.UNKNOWN
  // Preserve the existing title and Shell paths. A redirected status body
  // cannot supply new evidence when the original site's title failed.
  const needsRecovery = "error" in title && !publicSiteStatus.identifiesShellApi
  const useStatusBody = !needsRecovery || publicSiteStatus.canRecoverTitle
  if (useStatusBody && publicSiteStatus.identifiesRixApi) {
    return publicSiteStatus.identifiesShellApi
      ? SITE_TYPES.UNKNOWN
      : SITE_TYPES.RIX_API
  }

  const identifyingTextSiteType = matchFirstIdentifyingText(
    // Neither the version header nor console settings prove the operator's chosen brand.
    needsRecovery ? undefined : publicSiteStatus.systemName,
    "value" in title ? title.value : undefined,
  )
  if (publicSiteStatus.identifiesShellApi) {
    return identifyingTextSiteType === SITE_TYPES.LAOZHANG
      ? identifyingTextSiteType
      : SITE_TYPES.SHELL_API
  }

  if (identifyingTextSiteType !== SITE_TYPES.UNKNOWN) {
    return identifyingTextSiteType
  }

  const retryAt = getSiteCooldown(url)
  if (retryAt) {
    if (publicSiteStatus.identifiesNewApi || recovery?.priorNewApiSignature)
      return SITE_TYPES.NEW_API
    throw new SiteRequestDeferred(retryAt)
  }
  // Let the reusable-tab caller try its authorized title lookup before
  // committing to a generic signature. Only the final pass probes identity.
  if ("error" in title && recovery?.deferNewApi) {
    if (publicSiteStatus.identifiesNewApi) recovery.deferNewApi()
    return SITE_TYPES.UNKNOWN
  }
  const statusIdentifiesNewApi =
    publicSiteStatus.identifiesNewApi || recovery?.priorNewApiSignature === true
  const identity = probe(
    () =>
      detectNewApiFamilySiteType(url, {
        statusIdentifiesNewApi,
        authType: "value" in title ? AuthTypeEnum.Cookie : AuthTypeEnum.None,
        isCurrent,
        protectionBypassExecution:
          "value" in title ? protectionBypassExecution : undefined,
        deferNewApi: recovery?.deferNewApi,
        signal,
      }),
    statusIdentifiesNewApi ? SITE_TYPES.NEW_API : SITE_TYPES.UNKNOWN,
  )
  if ("value" in title) return identity
  const siteType = await identity.catch(() => SITE_TYPES.UNKNOWN)
  if (siteType === SITE_TYPES.UNKNOWN) throw title.error
  return siteType
}
