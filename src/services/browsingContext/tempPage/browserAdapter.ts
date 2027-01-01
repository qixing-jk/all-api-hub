import { RuntimeActionIds } from "~/constants/runtimeActions"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { getAccountCookieCredential } from "~/services/accountSiteDefinitions/cookieSessions"
import { WEIWAN_ORIGINS } from "~/services/accountSiteDefinitions/identifiers"
import { startAbortableTask } from "~/services/apiTransport/abortableTask"
import {
  composeBrowserCookieSession,
  cookieScopeUnavailable,
} from "~/services/apiTransport/cookieOperationSession"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { HTTP_METHODS } from "~/services/apiTransport/httpMethods"
import {
  checkTempContextProtectionGuards,
  ProtectionPageTimeoutError,
  TabLoadTimeoutError,
} from "~/services/browsingContext/tempPage/tempContextProtectionGuards"
import { createDeploymentProbeMemory } from "~/services/core/deploymentProbeMemory"
import {
  DEFAULT_TEMP_CONTEXT_PREFERENCE,
  type TempWindowFallbackPreferences,
} from "~/services/preferences/tempWindowFallbackPreferences"
import { userPreferences } from "~/services/preferences/userPreferences"
import { readAliyunScriptClearance } from "~/services/protectionBypass/aliyunWaf"
import { AuthTypeEnum } from "~/types"
import { isChromium } from "~/utils/browser"
import {
  addAuthMethodHeader,
  AUTH_MODE,
  COOKIE_SESSION_OVERRIDE_HEADER_NAME,
  getCookieHeaderForUrl,
} from "~/utils/browser/cookieHelper"
import { mergeCookieHeaders } from "~/utils/browser/cookieString"
import {
  applyTempWindowCookieRule,
  removeTempWindowDownloadBlockRule,
} from "~/utils/browser/dnrCookieInjector"
import { removeFirefoxTempWindowDownloadBlockRule } from "~/utils/browser/firefoxTempWindowDownloadBlocker"
import { isProtectionBypassFirefoxEnv } from "~/utils/browser/protectionBypass"
import { sendTabMessageWithRetry } from "~/utils/browser/runtimeMessages"
import { executeIsolatedFunction } from "~/utils/browser/scripting"
import { getTab, updateTab } from "~/utils/browser/tabs"
import { getErrorMessage } from "~/utils/core/error"
import { tryParseHttpUrl } from "~/utils/core/urlParsing"
import { t } from "~/utils/i18n/core"

import { type TempContext, type TempContextTabSnapshot } from "./contracts"
import { logger, logTempWindow } from "./diagnostics"

// Chrome's declarativeNetRequest API expects lowercase method names.
const RULE_METHODS = {
  Get: "get",
  Post: "post",
  Delete: "delete",
} as const

/**
 * Removes any download-block rules installed for a temp-context tab.
 */
export async function removeInstalledDownloadBlockRules(
  downloadBlockRuleId: number | null | undefined,
  firefoxDownloadBlockTabId: number | null | undefined,
): Promise<void> {
  await Promise.all([
    downloadBlockRuleId != null
      ? removeTempWindowDownloadBlockRule(downloadBlockRuleId)
      : Promise.resolve(),
    firefoxDownloadBlockTabId != null
      ? removeFirefoxTempWindowDownloadBlockRule(firefoxDownloadBlockTabId)
      : Promise.resolve(),
  ])
}

/** Retry delay when the content script is not ready to receive messages. */
const SHIELD_BYPASS_UI_RETRY_MS = 250

/** Max retry attempts for showing the shield-bypass UI in the temp tab. */
const SHIELD_BYPASS_UI_MAX_RETRIES = 20

/**
 * Best-effort: Ask the content script in the temporary tab/window to show a
 * small prompt so users know the page was opened for protection (shield) bypass.
 */
export async function showShieldBypassUiInTab(meta: {
  tabId: number
  origin: string
  requestId: string
}) {
  for (let attempt = 1; attempt <= SHIELD_BYPASS_UI_MAX_RETRIES; attempt += 1) {
    try {
      await sendTabMessageWithRetry(
        meta.tabId,
        {
          action: RuntimeActionIds.ContentShowShieldBypassUi,
          origin: meta.origin,
          requestId: meta.requestId,
        },
        {
          maxAttempts: 1,
        },
      )
      logTempWindow("shieldBypassUiShown", {
        tabId: meta.tabId,
        requestId: meta.requestId,
        origin: meta.origin,
        attempt,
      })
      return
    } catch (error) {
      // Content script might not be ready yet or page may not allow scripts; ignore.
      if (attempt === SHIELD_BYPASS_UI_MAX_RETRIES) {
        logTempWindow("shieldBypassUiFailed", {
          tabId: meta.tabId,
          requestId: meta.requestId,
          origin: meta.origin,
          error: getErrorMessage(error),
        })
        return
      }
      await new Promise((resolve) =>
        setTimeout(resolve, SHIELD_BYPASS_UI_RETRY_MS),
      )
    }
  }
}

/**
 * Resolve the preferred temporary context mode from user preferences.
 * Preserves valid stored choices and uses the automatic default when the
 * preference snapshot is partial or unavailable.
 */
export async function resolveTempContextPreferenceMode(): Promise<
  TempWindowFallbackPreferences["tempContextMode"]
> {
  try {
    const prefs = await userPreferences.getPreferences()
    const fallback: Partial<TempWindowFallbackPreferences> | undefined =
      prefs.tempWindowFallback
    return fallback?.tempContextMode ?? DEFAULT_TEMP_CONTEXT_PREFERENCE
  } catch {
    return DEFAULT_TEMP_CONTEXT_PREFERENCE
  }
}

/** Recheck page and account scope before reading any browser supplements. */
function resolvePageCredential(
  params: {
    siteType?: string
    originUrl?: string
    url: string
    useIncognito?: boolean
    cookieStoreId?: string
  },
  account?: { site_type?: string; site_url: string } | null,
) {
  const siteType = account?.site_type ?? params.siteType
  const source = account?.site_url ?? params.originUrl
  const credential = getAccountCookieCredential(siteType, source ?? "")
  const target = getAccountCookieCredential(
    params.siteType ?? siteType,
    params.url,
  )
  if (!credential && !target) return
  if (
    !credential ||
    !target ||
    credential.origin !== target.origin ||
    (params.siteType && params.siteType !== siteType) ||
    // A private tab alone cannot scope the browser Cookie query to its store.
    (params.useIncognito && !params.cookieStoreId) ||
    (params.originUrl &&
      tryParseHttpUrl(params.originUrl)?.origin !== credential.origin)
  ) {
    throw cookieScopeUnavailable()
  }
  return credential
}

/**
 * Prepares fetch options for temp-context requests by applying cookie/session overrides when needed.
 */
export async function prepareTempContextFetchOptions(params: {
  tabId: number
  url: string
  rawOptions: RequestInit
  resolvedAuthType?: AuthTypeEnum
  siteType?: string
  originUrl?: string
  useIncognito?: boolean
  accountId?: string
  cookieAuthSessionCookie?: string
  cookieStoreId?: string
  addFirefoxAuthModeHeader?: boolean
  scriptChallengeRead?: boolean
  deferCookiePost?: boolean
}): Promise<{
  ruleIds: number[]
  installCookiePostRule?: () => Promise<number>
  firefoxCookie?: { cookie: string; method: string }
  effectiveFetchOptions: RequestInit
}> {
  const { tabId, url, rawOptions, resolvedAuthType } = params

  const ruleIds = new Set<number>()
  let effectiveFetchOptions: RequestInit = rawOptions
  const explicit =
    resolvedAuthType === AuthTypeEnum.Cookie &&
    typeof params.cookieAuthSessionCookie === "string"
      ? params.cookieAuthSessionCookie.trim()
      : undefined
  const account =
    resolvedAuthType === AuthTypeEnum.Cookie &&
    params.accountId &&
    (!explicit || !params.siteType)
      ? await accountQueries.getAccountById(params.accountId)
      : undefined
  const sessionCookie = explicit || account?.cookieAuth?.sessionCookie

  const firefox = isProtectionBypassFirefoxEnv()
  if (
    params.scriptChallengeRead &&
    resolvedAuthType === AuthTypeEnum.AccessToken &&
    rawOptions.credentials === "omit"
  ) {
    // A browser login may use any cookie name. Never fall through to the
    // browser cookie store when the exact clearance rule is unavailable.
    const method = rawOptions.method?.toLowerCase()
    if (
      (method !== RULE_METHODS.Get && method !== RULE_METHODS.Post) ||
      !/^Bearer \S+$/i.test(
        new Headers(rawOptions.headers).get("authorization") ?? "",
      ) ||
      (!firefox && !isChromium())
    ) {
      return { ruleIds: [], effectiveFetchOptions: rawOptions }
    }
    const cookieHeader = await executeIsolatedFunction(
      tabId,
      readAliyunScriptClearance,
      [new URL(url).origin],
    ).catch(() => undefined)
    if (!cookieHeader) return { ruleIds: [], effectiveFetchOptions: rawOptions }
    if (firefox) {
      return {
        ruleIds: [],
        effectiveFetchOptions: rawOptions,
        firefoxCookie: {
          cookie: cookieHeader,
          method: method.toUpperCase(),
        },
      }
    }
    const ruleId = await applyTempWindowCookieRule({
      tabId,
      url,
      cookieHeader,
      exactRequestMethod: method,
    })
    return {
      ruleIds: ruleId ? [ruleId] : [],
      effectiveFetchOptions: rawOptions,
    }
  }

  // Ordinary Chromium token requests retain the existing Cookie policy.
  if (!firefox && rawOptions.credentials === "omit" && !sessionCookie?.trim()) {
    const cookieHeader = await getCookieHeaderForUrl(url, {
      includeSession: false,
      ...(params.cookieStoreId ? { storeId: params.cookieStoreId } : {}),
    })

    if (cookieHeader) {
      const precheckRuleId = await applyTempWindowCookieRule({
        tabId,
        url,
        cookieHeader,
      })

      if (precheckRuleId) {
        ruleIds.add(precheckRuleId)
        effectiveFetchOptions = {
          ...rawOptions,
          credentials: "include",
        }
      }
    }
  }

  // Only registered deployments can identify browser login fields beyond session.
  if (resolvedAuthType === AuthTypeEnum.Cookie) {
    if (sessionCookie && sessionCookie.trim()) {
      const credential = resolvePageCredential(params, account)
      const mergedCookieHeader = credential
        ? (
            await composeBrowserCookieSession(
              {
                ...credential,
                cookieHeader: sessionCookie,
              },
              new URL(url),
              params.cookieStoreId,
            )
          ).cookieHeader
        : mergeCookieHeaders(
            await getCookieHeaderForUrl(url, {
              includeSession: false,
              ...(params.cookieStoreId
                ? { storeId: params.cookieStoreId }
                : {}),
            }),
            sessionCookie,
          )

      if (firefox && credential) {
        return {
          ruleIds: [],
          effectiveFetchOptions: {
            ...rawOptions,
            credentials: "omit",
            redirect: rawOptions.redirect === "manual" ? "manual" : "error",
          },
          firefoxCookie: {
            cookie: mergedCookieHeader,
            method: (rawOptions.method ?? HTTP_METHODS.Get).toUpperCase(),
          },
        }
      }
      if (!firefox) {
        // Weiwan verifies the saved login for one key write in this tab.
        const method = rawOptions.method?.toLowerCase()
        const weiwanKeyWrite =
          (method === RULE_METHODS.Post || method === RULE_METHODS.Delete) &&
          WEIWAN_ORIGINS.some((origin) =>
            url.startsWith(`${origin}/api/token/`),
          )
        const deferredPost =
          params.deferCookiePost && method === RULE_METHODS.Post
        const install = async () => {
          const id = await applyTempWindowCookieRule({
            tabId,
            url,
            cookieHeader: mergedCookieHeader,
            ...(weiwanKeyWrite || deferredPost
              ? { exactRequestMethod: method }
              : {}),
          })
          if (!id)
            throw new ApiError(
              t("messages:cookieTransport.requestUnavailable"),
              undefined,
              undefined,
              API_ERROR_CODES.COOKIE_REQUEST_UNAVAILABLE,
            )
          return id
        }
        effectiveFetchOptions = { ...rawOptions, credentials: "include" }
        if (deferredPost)
          return {
            ruleIds: [],
            effectiveFetchOptions,
            installCookiePostRule: install,
          }
        ruleIds.add(await install())
      } else {
        // Firefox: pass session cookie bundle through a private header.
        const headers = new Headers(rawOptions.headers ?? {})
        headers.set(COOKIE_SESSION_OVERRIDE_HEADER_NAME, sessionCookie)
        effectiveFetchOptions = {
          ...rawOptions,
          credentials: rawOptions.credentials ?? "include",
          headers: Object.fromEntries(headers.entries()),
        }
      }
    }
  }

  // Firefox cookie interceptor: add auth-mode header so the webRequest layer knows
  // whether to include session cookies for this request.
  if (params.addFirefoxAuthModeHeader && firefox) {
    const mode =
      resolvedAuthType === AuthTypeEnum.Cookie
        ? AUTH_MODE.COOKIE_AUTH_MODE
        : resolvedAuthType === AuthTypeEnum.AccessToken ||
            rawOptions.credentials === "omit"
          ? AUTH_MODE.TOKEN_AUTH_MODE
          : AUTH_MODE.COOKIE_AUTH_MODE

    effectiveFetchOptions = {
      ...effectiveFetchOptions,
      headers: await addAuthMethodHeader(
        effectiveFetchOptions.headers ?? {},
        mode,
      ),
    }
  }

  return { ruleIds: Array.from(ruleIds), effectiveFetchOptions }
}

/**
 * Navigates a temporary context tab and keeps the in-memory URL tracker aligned.
 */
export async function navigateTempContextToPage(
  context: TempContext,
  url: string,
  meta: {
    requestId: string
    origin: string
    signal?: AbortSignal
    allowInteractive?: boolean
  },
) {
  meta.signal?.throwIfAborted()
  const currentTab = await getTempContextTabSnapshot(context.tabId)
  meta.signal?.throwIfAborted()
  if (currentTab?.url === url && currentTab.status === "complete") {
    context.currentUrl = currentTab.url
    return
  }

  if (context.currentUrl !== url || currentTab?.url !== url) {
    await updateTab(context.tabId, { url })
    context.currentUrl = url
  }

  await (meta.allowInteractive
    ? waitForTabDocumentReady(context.tabId, url, {
        ...meta,
        allowLoadedRedirect: true,
      })
    : waitForTabComplete(context.tabId, meta))
  context.currentUrl =
    (await getTempContextTabSnapshot(context.tabId))?.url ?? url
}

/**
 * Reads the live URL/load state for a reusable temp-context tab.
 */
export async function getTempContextTabSnapshot(
  tabId: number,
): Promise<TempContextTabSnapshot | null> {
  try {
    const tab = await getTab(tabId)
    return {
      url: tab.url,
      status: tab.status,
    }
  } catch (error) {
    logger.debug("Unable to inspect temp context tab state", {
      tabId,
      error: getErrorMessage(error),
    })
    return null
  }
}

/** Probe only read-only handlers before reusing a tab; an open tab can have a dead content receiver. */
export async function isTempContextContentReady(
  tabId: number,
  meta: {
    requestId: string
    origin: string
    signal?: AbortSignal
    interactiveUrl?: string
  },
): Promise<boolean> {
  try {
    const guards = await startAbortableTask(
      () =>
        checkTempContextProtectionGuards({ tabId, requestId: meta.requestId }),
      { timeoutMs: 2000, signals: [meta.signal] },
    ).result
    if (
      !guards.cap?.success ||
      !guards.cloudflare?.success ||
      !guards.aliyun?.success
    )
      return false
    if (!guards.passed) {
      await (meta.interactiveUrl
        ? waitForTabDocumentReady(tabId, meta.interactiveUrl, {
            ...meta,
            allowLoadedRedirect: true,
          })
        : waitForTabComplete(tabId, meta))
    }
    return true
  } catch {
    meta.signal?.throwIfAborted()
    return false
  }
}

type ProtectedTabWaitOptions = {
  requestId?: string
  origin?: string
  signal?: AbortSignal
  /** Restore the receiver once, inside the same deadline as the document probes. */
  prepareForProbe?: (signal: AbortSignal) => Promise<void>
  /** Tracks the current document read, protection check and stability check. */
  onProbeActive?: (active: boolean) => void
  /** Report challenges immediately, but only clear them after stable readiness. */
  onVerification?: (required: boolean) => void
  /** Observe a refresh's protection page without admitting an unfinished load. */
  checkProtectionWhileLoading?: boolean
}

const TAB_LOAD_TIMEOUT_MS = 20_000
const DOCUMENT_FALLBACK_BUDGET_MS = 3_000
const admittedDocuments = createDeploymentProbeMemory<{
  url: string
  timeOrigin: number
}>({ ttlMs: 120_000 })

/** Wait for full tab load and clear any protection pages. */
export function waitForTabComplete(
  tabId: number,
  meta?: ProtectedTabWaitOptions,
) {
  return waitForProtectedTab(tabId, meta)
}

/** Wait for a committed target document and clear any protection pages. */
export function waitForTabDocumentReady(
  tabId: number,
  url: string,
  meta?: ProtectedTabWaitOptions & {
    allowLoadedRedirect?: boolean
    /** Probe before subresources finish. With redirects enabled, follow same-origin changes only. */
    probeInteractiveImmediately?: boolean
    timeoutMs?: number
  },
) {
  const target = tryParseHttpUrl(url)
  if (!target) return Promise.reject(new Error("Invalid document URL"))
  return waitForProtectedTab(tabId, meta, {
    target,
    probeInteractiveImmediately: meta?.probeInteractiveImmediately,
    allowLoadedRedirect: meta?.allowLoadedRedirect,
    timeoutMs: meta?.timeoutMs,
  })
}

/** Reads the top-level document's identity after it reaches the required state. */
async function readDocumentTime(
  tabId: number,
  url: string,
  minimumReadyState: "complete" | "interactive",
) {
  try {
    const response = await sendTabMessageWithRetry<{
      url: string
      readyState: string
      timeOrigin: number
    }>(
      tabId,
      { action: RuntimeActionIds.ContentGetDocumentState },
      { frameId: 0, maxAttempts: 1 },
    )
    if (
      response?.url === url &&
      (response.readyState === "complete" ||
        (minimumReadyState === "interactive" &&
          response.readyState === "interactive")) &&
      Number.isFinite(response.timeOrigin)
    )
      return response.timeOrigin
  } catch {
    return undefined
  }
}

/** Share protection checks and timeouts across both readiness modes. */
function waitForProtectedTab(
  tabId: number,
  meta?: ProtectedTabWaitOptions,
  document?: {
    target: URL
    probeInteractiveImmediately?: boolean
    allowLoadedRedirect?: boolean
    timeoutMs?: number
  },
): Promise<void> {
  const loadTimeout = document?.timeoutMs ?? TAB_LOAD_TIMEOUT_MS
  const fallbackAt =
    Date.now() + (document?.probeInteractiveImmediately ? 0 : loadTimeout)
  const documentKey =
    document && meta?.requestId ? `${tabId}:${meta.requestId}` : undefined
  const cached = documentKey ? admittedDocuments.read(documentKey) : undefined
  return new Promise((resolve, reject) => {
    let settled = false
    let verificationRequired = false
    let verificationMatchesOrigin: boolean | undefined
    let preparation: AbortController | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    const finish = (error?: unknown) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      clearTimeout(retry)
      meta?.signal?.removeEventListener("abort", cancel)
      if (error) {
        preparation?.abort()
        reject(error)
      } else {
        resolve()
        meta?.onVerification?.(false)
      }
    }
    const cancel = () => finish(new Error("Temporary page cancelled"))
    const timeout = setTimeout(
      () => {
        meta?.onProbeActive?.(false)
        logTempWindow("waitForTabCompleteTimeout", {
          tabId,
          requestId: meta?.requestId ?? null,
          origin: meta?.origin ?? null,
        })
        finish(
          verificationRequired
            ? new ProtectionPageTimeoutError(
                t("messages:background.pageLoadTimeout"),
                verificationMatchesOrigin,
              )
            : new TabLoadTimeoutError(t("messages:background.pageLoadTimeout")),
        )
      },
      loadTimeout + (document ? DOCUMENT_FALLBACK_BUDGET_MS : 0),
    )

    meta?.signal?.addEventListener("abort", cancel, { once: true })
    if (meta?.signal?.aborted) {
      cancel()
      return
    }

    let attempts = 0
    let lastPassed: boolean | null = null
    let lastCapPassed: boolean | null = null
    let lastCloudflarePassed: boolean | null = null
    let lastAliyunPassed: boolean | null = null
    let lastTabStatus: string | undefined

    logTempWindow("waitForTabCompleteStart", {
      tabId,
      requestId: meta?.requestId ?? null,
      origin: meta?.origin ?? null,
    })

    const scheduleRecheck = (delay: number) => {
      meta?.onProbeActive?.(false)
      if (!settled) retry = setTimeout(checkStatus, delay)
    }

    const checkStatus = async () => {
      if (settled) return
      try {
        if (!attempts && meta?.prepareForProbe) {
          preparation = new AbortController()
          await meta.prepareForProbe(preparation.signal)
          if (settled) return
        }
        meta?.onProbeActive?.(true)
        const tab: browser.tabs.Tab & { pendingUrl?: string } =
          await getTab(tabId)

        if (settled) return
        attempts += 1
        if (tab.status !== lastTabStatus) {
          lastTabStatus = tab.status
          logTempWindow("waitForTabStatus", {
            tabId,
            requestId: meta?.requestId ?? null,
            origin: meta?.origin ?? null,
            status: tab.status,
            attempt: attempts,
          })
        }

        const current = document && tryParseHttpUrl(tab.url)
        const loaded =
          tab.status === "complete" &&
          (!document ||
            (!tab.pendingUrl &&
              (document.allowLoadedRedirect ||
                (document.probeInteractiveImmediately
                  ? current?.href === document.target.href
                  : current?.origin === document.target.origin &&
                    current.pathname === document.target.pathname))))
        const canProbeInteractive =
          document &&
          tab.status === "loading" &&
          !tab.pendingUrl &&
          current &&
          (current.href === document.target.href ||
            (document.probeInteractiveImmediately &&
              document.allowLoadedRedirect &&
              current.origin === document.target.origin)) &&
          (Date.now() >= fallbackAt || cached?.url === current.href)
        const readyState =
          loaded && current
            ? "complete"
            : canProbeInteractive
              ? "interactive"
              : undefined
        const documentTime =
          current && readyState
            ? await readDocumentTime(tabId, current.href, readyState)
            : undefined
        if (settled) return
        const observedDocument =
          current &&
          readyState &&
          documentTime !== undefined &&
          (readyState === "complete" ||
            Date.now() >= fallbackAt ||
            cached?.timeOrigin === documentTime)
            ? ({
                url: current.href,
                readyState,
                timeOrigin: documentTime,
              } as const)
            : undefined
        const checkLoadingProtection =
          !document &&
          meta?.checkProtectionWhileLoading &&
          tab.status === "loading" &&
          !tab.pendingUrl &&
          tryParseHttpUrl(tab.url)?.origin === meta.origin
        if (
          (loaded && !document) ||
          observedDocument ||
          checkLoadingProtection
        ) {
          let capPassed = false
          let cloudflarePassed = false
          let aliyunPassed = false
          let passed = false

          try {
            const result = await checkTempContextProtectionGuards({
              tabId,
              requestId: meta?.requestId,
              expectedOrigin: meta?.origin,
            })
            capPassed = result.capPassed
            cloudflarePassed = result.cloudflarePassed
            aliyunPassed = result.aliyunPassed
            passed = result.passed
            verificationRequired = result.verificationRequired
            verificationMatchesOrigin = result.verificationMatchesOrigin
            if (!settled && verificationRequired) meta?.onVerification?.(true)
          } catch (error) {
            logger.warn("Guard checks via content script failed", error)
          }

          if (settled) return

          if (
            lastPassed !== passed ||
            lastCapPassed !== capPassed ||
            lastCloudflarePassed !== cloudflarePassed ||
            lastAliyunPassed !== aliyunPassed
          ) {
            lastPassed = passed
            lastCapPassed = capPassed
            lastCloudflarePassed = cloudflarePassed
            lastAliyunPassed = aliyunPassed
            logTempWindow("protectionGuardCheck", {
              tabId,
              requestId: meta?.requestId ?? null,
              origin: meta?.origin ?? null,
              passed,
              capPassed,
              cloudflarePassed,
              aliyunPassed,
              attempt: attempts,
            })
          }
          if (passed && !checkLoadingProtection) {
            if (observedDocument) {
              retry = setTimeout(async () => {
                try {
                  const latest: browser.tabs.Tab & { pendingUrl?: string } =
                    await getTab(tabId)
                  if (
                    latest.url === observedDocument.url &&
                    latest.status === tab.status &&
                    !latest.pendingUrl &&
                    (await readDocumentTime(
                      tabId,
                      observedDocument.url,
                      observedDocument.readyState,
                    )) === observedDocument.timeOrigin
                  ) {
                    if (settled) return
                    if (
                      observedDocument.readyState === "interactive" &&
                      documentKey
                    )
                      admittedDocuments.remember(documentKey, {
                        url: observedDocument.url,
                        timeOrigin: observedDocument.timeOrigin,
                      })
                    finish()
                    return
                  }
                } catch {
                  // Recheck under the normal timeout if the document was replaced.
                }
                meta?.onProbeActive?.(false)
                void checkStatus()
              }, 500)
            } else {
              clearTimeout(timeout)
              retry = setTimeout(() => finish(), 500)
            }
          } else {
            // Protection or the remaining page load still needs to clear.
            scheduleRecheck(500)
          }
        } else {
          // 页面未完全加载，继续轮询
          scheduleRecheck(100)
        }
      } catch (error) {
        if (settled) return
        clearTimeout(timeout)
        logTempWindow("waitForTabCompleteError", {
          tabId,
          requestId: meta?.requestId ?? null,
          origin: meta?.origin ?? null,
          error: getErrorMessage(error),
        })
        finish(error)
      }
    }

    checkStatus()
  })
}
