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
  selectedStoreId?: string,
) {
  const site = tryParseHttpUrl(siteUrl)
  if (!site) throw new Error("INVALID_SITE_TAB_URL")
  const { origin, protocol, hostname } = site
  const current = (await getCurrentTab()) ?? (await getActiveTab())
  // A sidebar's active tab can change containers while its draft stays open.
  const cookieStoreId = selectedStoreId ?? current?.cookieStoreId
  const tabs = await queryTabs({ url: `${protocol}//${hostname}/*` })
  const candidates = tabs.filter(
    (tab) =>
      tab.id != null &&
      tryParseHttpUrl(tab.url)?.origin === origin &&
      tab.incognito === (current?.incognito ?? false) &&
      (!cookieStoreId || tab.cookieStoreId === cookieStoreId),
  )
  // A detection tab can outlive its request and close during the user's retry.
  const matching =
    scope === "user" ? await excludeInternalTabs(candidates) : candidates
  const tab =
    matching.find((tab) => tab.id === preferredTabId) ??
    matching.find((tab) => tab.active && tab.windowId === current?.windowId) ??
    matching.find((tab) => tab.windowId === current?.windowId) ??
    matching[0]
  return { origin, current, tab, cookieStoreId }
}

/** Reuse the matching tab or open the site in the invoking window and container. */
export async function resolveOrCreateSiteTab(
  siteUrl: string,
  preferredTabId?: number,
  selectedStoreId?: string,
  signal?: AbortSignal,
) {
  const { origin, current, tab, cookieStoreId } = await findMatchingSiteTab(
    siteUrl,
    preferredTabId,
    "user",
    selectedStoreId,
  )
  if (tab?.id != null)
    return {
      tabId: tab.id,
      origin,
      existing: true,
      cookieStoreId: tab.cookieStoreId,
    }
  signal?.throwIfAborted()
  const created = await createTab(origin, true, {
    windowId: current?.windowId,
    cookieStoreId,
  })
  if (
    created?.id == null ||
    (cookieStoreId && created.cookieStoreId !== cookieStoreId)
  )
    throw new Error("SITE_TAB_UNAVAILABLE")
  return {
    tabId: created.id,
    origin,
    existing: false,
    cookieStoreId: created.cookieStoreId,
  }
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
export async function focusSiteTab(
  siteUrl: string,
  preferredTabId?: number,
  selectedStoreId?: string,
  signal?: AbortSignal,
) {
  const { tabId, origin, existing } = await resolveOrCreateSiteTab(
    siteUrl,
    preferredTabId,
    selectedStoreId,
    signal,
  )
  if (existing) await focusTab(await assertSiteTabOrigin(tabId, origin), signal)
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

/** Wait for the new navigation, then wait for its content handlers to be ready. */
export async function reloadSiteTabByIdAndWait(
  tabId: number,
  origin: string,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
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
    signal?.throwIfAborted()
    await reloadTab(tabId)
    await runAbortableTask(() => started, {
      timeoutMs: RELOAD_START_TIMEOUT_MS,
      signals: signal ? [signal] : undefined,
    })
  } finally {
    stopWatching()
  }
  await waitForSiteTabReady(tabId, origin, signal)
}

type ReloadSiteTabOptions = {
  siteUrl: string
  preferredTabId?: number
  cookieStoreId?: string
  createIfMissing?: boolean
  signal?: AbortSignal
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
  cookieStoreId,
  createIfMissing = false,
  signal,
  mapWaitError,
}: ReloadSiteTabOptions): Promise<number | null> {
  const wait = async (tabId: number, origin: string, existing: boolean) => {
    try {
      signal?.throwIfAborted()
      if (existing) await reloadSiteTabByIdAndWait(tabId, origin, signal)
      else await waitForSiteTabReady(tabId, origin, signal)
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
      cookieStoreId,
      signal,
    )
    return wait(tabId, origin, existing)
  }

  const { origin, tab } = await findMatchingSiteTab(
    siteUrl,
    preferredTabId,
    "all",
    cookieStoreId,
  )
  if (tab?.id == null) return null
  return wait(tab.id, origin, true)
}
