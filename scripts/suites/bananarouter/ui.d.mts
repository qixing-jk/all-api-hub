import type {
  APIRequestContext,
  BrowserContext,
  Locator,
  Page,
  Worker,
} from "@playwright/test"

export function runBananarouterUiTest(options: {
  context: BrowserContext
  extensionId: string
  serviceWorker: Worker
  /** Extension page the runner prepared; the suite navigates it. */
  ui: Page
  /** Console tab used for current-tab detection and session reads. */
  site: Page
  /** Verified console identity id. */
  userId: string
  /** Console bearer the extension must acquire and save. */
  consoleToken: string
  /** Fails when a saved account already exists for this identity. */
  ensureNoSavedAccount: (userId: string) => Promise<void>
  /** Save through the dialog, run the scoped checks, then remove only this run's account. */
  withAccount: (
    dialog: import("@playwright/test").Locator,
    work: (saved: {
      id: string
      site_type: string
      authType?: string
      account_info?: { id?: string; access_token?: string }
      checkIn?: { automaticExecutionEnabled?: boolean }
    }) => Promise<void>,
  ) => Promise<void>
  evidenceDir: string
  capture: (
    name: string,
    target?: Page | import("@playwright/test").Locator,
  ) => Promise<void>
  check: (name: string, detail?: Record<string, unknown>) => void
}): Promise<void>

export function createBananaRouterConsoleClient(
  request: Pick<APIRequestContext, "get" | "delete">,
  consoleToken: string,
): {
  siteGet(endpoint: string, timeout?: number): Promise<unknown>
  deleteToken(id: number, timeout: number): Promise<void>
}
export function refreshBananaRouterBalance(
  ui: Page,
  row: Locator,
  readAccount: () => Promise<Record<string, unknown> | undefined>,
): Promise<number>
