import type { BrowserContext, Page, Worker } from "@playwright/test"
import { expect } from "@playwright/test"

import { OPTIONS_OVERVIEW_TEST_IDS } from "~/features/OptionsOverview/testIds"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import { getExtensionServiceWorker } from "~~/e2e/utils/extension"

/**
 * Detect whether a page URL is an options page carrying the permissions
 * onboarding query flag.
 */
function isPermissionOnboardingPage(page: Page): boolean {
  try {
    const url = new URL(page.url())
    return url.searchParams.get("onboarding") === "permissions"
  } catch {
    return false
  }
}

/**
 * Resolve the MV3 service worker, waiting briefly if the extension just started.
 */
export async function getServiceWorker(
  context: BrowserContext,
): Promise<Worker> {
  return await getExtensionServiceWorker(context)
}

export const COOKIE_OVERRIDE_SCOPES = {
  Tab: "tab",
  Extension: "extension",
} as const

/** Playwright intercepts a routed request before Chromium applies tab-scoped DNR rules. */
export function readTempWindowCookieOverrides(worker: Worker, url: string) {
  return readCookieOverrides(worker, url, COOKIE_OVERRIDE_SCOPES.Tab)
}

/** Check the selected Cookie while routing a synthetic browser request before DNR dispatch. */
export function readCookieOverrides(
  worker: Worker,
  url: string,
  scope: (typeof COOKIE_OVERRIDE_SCOPES)[keyof typeof COOKIE_OVERRIDE_SCOPES],
) {
  return worker.evaluate(
    async ({ url, tabScoped }) => {
      const rules = await chrome.declarativeNetRequest.getSessionRules()
      return rules
        .filter(
          ({ condition }) =>
            (tabScoped
              ? condition.tabIds?.length === 1
              : condition.initiatorDomains?.includes(chrome.runtime.id)) &&
            condition.regexFilter &&
            new RegExp(condition.regexFilter).test(url),
        )
        .flatMap(({ action }) => action.requestHeaders ?? [])
        .filter(
          ({ header, operation }) =>
            header.toLowerCase() === "cookie" && operation === "set",
        )
        .map(({ value }) => value ?? "")
    },
    { url, tabScoped: scope === COOKIE_OVERRIDE_SCOPES.Tab },
  )
}

/**
 * Persist a Plasmo-backed local-storage value from inside the service worker.
 *
 * Pass `options.lock` to write under the same Web Lock the background services
 * use for their read-modify-write cycles on this key (see
 * `withExtensionStorageWriteLock`). A plain write bypasses that lock, so a
 * cycle that read the value before the write can land after it and silently
 * discard it. Seeding under the lock keeps the seed ordered with those cycles.
 */
export async function setPlasmoStorageValue(
  serviceWorker: Worker,
  key: string,
  value: unknown,
  options?: {
    lock?: string
    /** Worker event emitted after this write has submitted its lock request. */
    lockRequestEvent?: string
  },
) {
  const serialized = JSON.stringify(value)
  await serviceWorker.evaluate(
    async ({ storageKey, storageValue, storageLockName, lockRequestEvent }) => {
      const chromeApi = (globalThis as any).chrome
      const lockManager = (globalThis as any).navigator?.locks

      const write = async () => {
        await new Promise<void>((resolve, reject) => {
          chromeApi.storage.local.set(
            {
              [storageKey]: storageValue,
            },
            () => {
              const error = chromeApi.runtime?.lastError
              if (error) {
                reject(new Error(error.message))
                return
              }
              resolve()
            },
          )
        })
      }

      if (storageLockName && typeof lockManager?.request === "function") {
        const pending = lockManager.request(
          storageLockName,
          { mode: "exclusive" },
          write,
        )
        if (lockRequestEvent) {
          globalThis.dispatchEvent(new Event(lockRequestEvent))
        }
        await pending
        return
      }

      await write()
    },
    {
      storageKey: key,
      storageValue: serialized,
      storageLockName: options?.lock,
      lockRequestEvent: options?.lockRequestEvent,
    },
  )
}

/**
 * Remove a raw key from chrome.storage.local inside the service worker context.
 */
export async function removePlasmoStorageKey(
  serviceWorker: Worker,
  key: string,
) {
  await serviceWorker.evaluate(async (storageKey) => {
    const chromeApi = (globalThis as any).chrome
    await new Promise<void>((resolve, reject) => {
      chromeApi.storage.local.remove(storageKey, () => {
        const error = chromeApi.runtime?.lastError
        if (error) {
          reject(new Error(error.message))
          return
        }
        resolve()
      })
    })
  }, key)
}

/**
 * Read a raw value from chrome.storage.local without local deserialization.
 */
export async function getPlasmoStorageRawValue<T>(
  serviceWorker: Pick<Worker, "evaluate">,
  key: string,
): Promise<T> {
  return await serviceWorker.evaluate(async (storageKey) => {
    const chromeApi = (globalThis as any).chrome
    return await new Promise<T>((resolve, reject) => {
      chromeApi.storage.local.get(storageKey, (stored: Record<string, T>) => {
        const error = chromeApi.runtime?.lastError
        if (error) {
          reject(new Error(error.message))
          return
        }
        const entry = Object.entries(stored).find(
          ([storedKey]) => storedKey === storageKey,
        )
        // The worker cannot reach the test helper, and an absent key reads as undefined.
        resolve(entry ? entry[1] : (undefined as T))
      })
    })
  }, key)
}

export function normalizePlasmoStorageJsonValue<T>(raw: unknown): T | null {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T
    } catch {
      return null
    }
  }

  if (raw === null || typeof raw === "undefined") {
    return null
  }

  return raw as T
}

/**
 * Read and JSON-normalize a Plasmo-backed storage value.
 */
export async function getPlasmoStorageJsonValue<T>(
  serviceWorker: Pick<Worker, "evaluate">,
  key: string,
): Promise<T | null> {
  const raw = await getPlasmoStorageRawValue<unknown>(serviceWorker, key)
  return normalizePlasmoStorageJsonValue<T>(raw)
}

/**
 * Read JSON-normalized user preferences from extension local storage.
 */
export async function getStoredUserPreferences(
  serviceWorker: Worker,
): Promise<Record<string, unknown>> {
  return (
    (await getPlasmoStorageJsonValue<Record<string, unknown>>(
      serviceWorker,
      STORAGE_KEYS.USER_PREFERENCES,
    )) ?? {}
  )
}

export async function expectPlasmoStorageJsonValueToBecome<T, V>(
  serviceWorker: Worker,
  key: string,
  selectValue: (value: T | null) => V,
  expectedValue: V,
  timeout = 30_000,
) {
  await expect
    .poll(
      async () =>
        selectValue(await getPlasmoStorageJsonValue<T>(serviceWorker, key)),
      { timeout },
    )
    .toBe(expectedValue)
}

async function getManifestPermissionsField(
  page: Page,
  field: "permissions" | "optional_permissions",
): Promise<string[]> {
  return await page.evaluate((field) => {
    const chromeApi = (
      globalThis as typeof globalThis & { chrome?: typeof chrome }
    ).chrome

    if (!chromeApi?.runtime?.getManifest) {
      throw new Error("chrome.runtime.getManifest is unavailable")
    }

    return [...(chromeApi.runtime.getManifest()[field] ?? [])]
  }, field)
}

/**
 * Read required permissions declared by the built extension manifest.
 */
export async function getManifestRequiredPermissions(
  page: Page,
): Promise<string[]> {
  return await getManifestPermissionsField(page, "permissions")
}

/**
 * Read optional permissions declared by the built extension manifest.
 */
export async function getManifestOptionalPermissions(
  page: Page,
): Promise<string[]> {
  return await getManifestPermissionsField(page, "optional_permissions")
}

/**
 * Check whether a specific extension optional permission is currently granted.
 */
export async function hasOptionalPermission(
  page: Page,
  permission: string,
): Promise<boolean> {
  return await page.evaluate(async (permission) => {
    const chromeApi = (
      globalThis as typeof globalThis & { chrome?: typeof chrome }
    ).chrome

    if (!chromeApi?.permissions) {
      throw new Error("chrome.permissions is unavailable in extension context")
    }

    return await chromeApi.permissions.contains({
      permissions: [permission],
    })
  }, permission)
}

/**
 * Request optional permissions from the extension page and verify the browser
 * actually grants each requested permission.
 */
export async function requestAndExpectOptionalPermissions(
  page: Page,
  permissions: string[],
) {
  if (permissions.length === 0) {
    return
  }

  const granted = await page.evaluate(async (permissions) => {
    const chromeApi = (
      globalThis as typeof globalThis & { chrome?: typeof chrome }
    ).chrome

    if (!chromeApi?.permissions) {
      throw new Error("chrome.permissions is unavailable in extension context")
    }

    return await chromeApi.permissions.request({ permissions })
  }, permissions)

  expect(granted).toBe(true)

  for (const permission of permissions) {
    await expect
      .poll(() => hasOptionalPermission(page, permission), {
        message: `${permission} permission should be granted`,
      })
      .toBe(true)
  }
}

/**
 * Close every page in the context except the one the test actively drives.
 */
export async function closeOtherPages(
  context: BrowserContext,
  keepPage?: Page,
): Promise<void> {
  await Promise.allSettled(
    context
      .pages()
      .filter((existingPage) => existingPage !== keepPage)
      .map((existingPage) => existingPage.close()),
  )
}

/** Release extra extension views before the fixture closes its active context. */
export async function closeExtensionViews(context: BrowserContext, page: Page) {
  // Release extension workers before closing sibling views in older Chromium.
  const session = await context.newCDPSession(page)
  try {
    await session.send("ServiceWorker.enable")
    await session.send("ServiceWorker.stopAllWorkers")
  } finally {
    await session.detach()
  }
  // Keep the final view alive until context.close() owns browser shutdown.
  await closeOtherPages(context, page)
}

/**
 * Assert that the first-install permission onboarding dialog is not present.
 */
export async function expectPermissionOnboardingHidden(page: Page) {
  await expect
    .poll(() => isPermissionOnboardingPage(page), {
      message: "Permission onboarding query param should not be present",
    })
    .toBe(false)

  await expect(
    page.getByTestId(OPTIONS_OVERVIEW_TEST_IDS.permissionOnboardingDialog),
  ).toHaveCount(0)
}

/**
 * Lets Playwright attach before an extension-created window navigates to a
 * routed site fixture. Chromium can otherwise bypass interception on its first
 * navigation and accidentally load the live site. Only the next exact URL is held.
 */
export async function holdExtensionWindowNavigation(
  context: BrowserContext,
  worker: Pick<Worker, "evaluate">,
  url: string,
) {
  const existingPages = new Set(context.pages())
  await worker.evaluate((targetUrl) => {
    const chromeApi = (globalThis as any).chrome
    const create = chromeApi.windows.create.bind(chromeApi.windows)
    chromeApi.windows.create = async (options: Record<string, unknown>) => {
      if (options.url !== targetUrl) return create(options)
      chromeApi.windows.create = create
      const opened = await create({ ...options, url: "about:blank" })
      await new Promise<void>((resolve) => {
        ;(globalThis as any).__releaseFixtureNavigation = resolve
      })
      delete (globalThis as any).__releaseFixtureNavigation
      const tab = await chromeApi.tabs.update(opened.tabs[0].id, {
        url: targetUrl,
      })
      return { ...opened, tabs: [tab] }
    }
  }, url)
  return async () => {
    await expect
      .poll(() =>
        worker.evaluate(
          () =>
            typeof (globalThis as any).__releaseFixtureNavigation ===
            "function",
        ),
      )
      .toBe(true)
    await expect
      .poll(() => context.pages().some((page) => !existingPages.has(page)))
      .toBe(true)
    await worker.evaluate(() =>
      (globalThis as any).__releaseFixtureNavigation(),
    )
  }
}

/** Let Playwright intercept the initial document of a tab opened by extension UI. */
export async function holdExtensionTabNavigation(
  context: BrowserContext,
  targetUrl: string,
) {
  const openedTabs = new WeakMap<Page, Promise<Page>>()
  await context.exposeBinding(
    "__testTabNavigation",
    async ({ page }, phase: "prepare" | "attached") => {
      if (phase === "prepare") {
        const opened = context.waitForEvent("page")
        // Context teardown may reject this if tab creation itself fails.
        void opened.catch(() => {})
        openedTabs.set(page, opened)
        return
      }
      const opened = openedTabs.get(page)
      if (!opened) throw new Error("Extension tab navigation was not prepared")
      await opened
      openedTabs.delete(page)
    },
  )
  await context.addInitScript((url) => {
    const scope = globalThis as any
    const tabs = scope.chrome?.tabs
    if (!tabs?.create) return
    const create = tabs.create.bind(tabs)
    tabs.create = async (options: Record<string, unknown>) => {
      if (options.url !== url) return create(options)
      await scope.__testTabNavigation("prepare")
      const opened = await create({ ...options, url: "about:blank" })
      await scope.__testTabNavigation("attached")
      return tabs.update(opened.id, { url: options.url })
    }
  }, targetUrl)
}
