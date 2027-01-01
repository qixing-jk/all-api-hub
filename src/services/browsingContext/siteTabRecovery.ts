import { runAbortableTask } from "~/services/apiTransport/abortableTask"
import { excludeInternalTabs } from "~/services/browsingContext/internalTabs"
import {
  createTab,
  focusTab,
  getActiveTab,
  getCurrentTab,
  getTab,
  onTabUpdated,
  queryTabs,
  reloadTab,
} from "~/utils/browser/tabs"
import { tryParseHttpUrl } from "~/utils/core/urlParsing"

export const SITE_TAB_REINJECT_RETRY_OPTIONS = {
  maxAttempts: 3,
  delayMs: 150,
} as const
const RELOAD_START_TIMEOUT_MS = 5000

/** Find an exact-origin tab within the invoking browser context. */
export async function findMatchingSiteTab(
  siteUrl: string,
  preferredTabId?: number,
  scope: "all" | "user" = "all",
) {
  const site = tryParseHttpUrl(siteUrl)
  if (!site) throw new Error("INVALID_SITE_TAB_URL")
  const { origin, protocol, hostname } = site
  const current = (await getCurrentTab()) ?? (await getActiveTab())
  const tabs = await queryTabs({ url: `${protocol}//${hostname}/*` })
  const candidates = tabs.filter(
    (tab) =>
      tab.id != null &&
      tryParseHttpUrl(tab.url)?.origin === origin &&
      tab.incognito === (current?.incognito ?? false) &&
      (!current?.cookieStoreId || tab.cookieStoreId === current.cookieStoreId),
  )
  // A detection tab can outlive its request and close during the user's retry.
  const matching =
    scope === "user" ? await excludeInternalTabs(candidates) : candidates
  const tab =
    matching.find((tab) => tab.id === preferredTabId) ??
    matching.find((tab) => tab.active && tab.windowId === current?.windowId) ??
    matching.find((tab) => tab.windowId === current?.windowId) ??
    matching[0]
  return { origin, current, tab }
}

/** Reuse the matching tab or open the site in the invoking window and container. */
export async function resolveOrCreateSiteTab(
  siteUrl: string,
  preferredTabId?: number,
) {
  const { origin, current, tab } = await findMatchingSiteTab(
    siteUrl,
    preferredTabId,
    "user",
  )
  if (tab?.id != null) return { tabId: tab.id, origin, existing: true }
  const created = await createTab(origin, true, {
    windowId: current?.windowId,
    cookieStoreId: current?.cookieStoreId,
  })
  if (created?.id == null) throw new Error("SITE_TAB_UNAVAILABLE")
  return { tabId: created.id, origin, existing: false }
}

/** Recheck tab ownership immediately before acting and after navigation. */
export async function assertSiteTabOrigin(
  tabId: number,
  expectedOrigin: string,
) {
  const tab = await getTab(tabId)
  if (tryParseHttpUrl(tab.url)?.origin !== expectedOrigin)
    throw new Error("SITE_TAB_ORIGIN_CHANGED")
  // tryParseHttpUrl accepts only strings, so a matching tab has a URL.
  return tab as typeof tab & { url: string }
}

/** Open or focus the exact site so the user can restore its session. */
export async function focusSiteTab(siteUrl: string, preferredTabId?: number) {
  const { tabId, origin, existing } = await resolveOrCreateSiteTab(
    siteUrl,
    preferredTabId,
  )
  if (existing) await focusTab(await assertSiteTabOrigin(tabId, origin))
}

/** Wait for site readiness and confirm that navigation stayed on the requested origin. */
export async function waitForSiteTabReady(
  tabId: number,
  origin: string,
  signal?: AbortSignal,
  interactive?: {
    url: string
    prepareForProbe: (signal: AbortSignal) => Promise<void>
  },
) {
  const adapter = await import("./tempPage/browserAdapter")
  if (interactive)
    await adapter.waitForTabDocumentReady(tabId, interactive.url, {
      origin,
      signal,
      prepareForProbe: interactive.prepareForProbe,
      probeInteractiveImmediately: true,
      allowLoadedRedirect: true,
    })
  else await adapter.waitForTabComplete(tabId, { origin, signal })
  await assertSiteTabOrigin(tabId, origin)
}

/** Wait for a user-requested site reload while observing protection during load. */
export async function waitForSiteTabReadyWithProtectionChecks(
  tabId: number,
  origin: string,
  signal?: AbortSignal,
) {
  const adapter = await import("./tempPage/browserAdapter")
  await adapter.waitForTabComplete(tabId, {
    origin,
    signal,
    checkProtectionWhileLoading: true,
  })
  await assertSiteTabOrigin(tabId, origin)
}

/** Wait for the new navigation, then wait for its content handlers to be ready. */
export async function reloadSiteTabByIdAndWait(
  tabId: number,
  origin: string,
  waitForReady = waitForSiteTabReady,
) {
  const tab = await assertSiteTabOrigin(tabId, origin)
  let markReloadStarted: () => void = () => undefined
  const started = new Promise<void>((resolve) => {
    markReloadStarted = resolve
  })
  const stopWatching = onTabUpdated((updatedId, change) => {
    if (
      updatedId === tabId &&
      (change.status === "loading" ||
        (tab.status === "loading" && change.status === "complete"))
    )
      markReloadStarted()
  })
  try {
    // Subscribe before reload so a fast transition cannot be missed. A tab
    // already loading may report only the next completion.
    await reloadTab(tabId)
    await runAbortableTask(() => started, {
      timeoutMs: RELOAD_START_TIMEOUT_MS,
    })
  } finally {
    stopWatching()
  }
  await waitForReady(tabId, origin)
}

type ReloadSiteTabOptions = {
  siteUrl: string
  preferredTabId?: number
  createIfMissing?: boolean
  /** Override readiness for callers that need protection checks during load. */
  waitForReady?: (tabId: number, origin: string) => Promise<void>
  /** Translate wait failures using the actual target, which can differ from the preferred tab. */
  mapWaitError?: (
    error: unknown,
    tabId: number,
    origin: string,
  ) => Error | Promise<Error>
}

/** Reload the matching site tab, optionally opening a fresh tab if it is missing. */
export function reloadSiteTabAndWait(
  options: ReloadSiteTabOptions & { createIfMissing: true },
): Promise<number>
export function reloadSiteTabAndWait(
  options: ReloadSiteTabOptions,
): Promise<number | null>
export async function reloadSiteTabAndWait({
  siteUrl,
  preferredTabId,
  createIfMissing = false,
  waitForReady = waitForSiteTabReady,
  mapWaitError,
}: ReloadSiteTabOptions): Promise<number | null> {
  const wait = async (tabId: number, origin: string, existing: boolean) => {
    try {
      if (existing) await reloadSiteTabByIdAndWait(tabId, origin, waitForReady)
      else await waitForReady(tabId, origin)
    } catch (error) {
      if (mapWaitError) throw await mapWaitError(error, tabId, origin)
      throw error
    }
    return tabId
  }
  if (createIfMissing) {
    const { tabId, origin, existing } = await resolveOrCreateSiteTab(
      siteUrl,
      preferredTabId,
    )
    return wait(tabId, origin, existing)
  }

  const { origin, tab } = await findMatchingSiteTab(siteUrl, preferredTabId)
  if (tab?.id == null) return null
  return wait(tab.id, origin, true)
}
