import type { BrowserContext, Page, Worker } from "@playwright/test"

export const MIDCODE_SITE_ORIGIN: string
export interface MidcodeSavedAccount {
  id: string
  siteName: string
  userId: string
  username: string
  accessToken: string
  quota: number
  exchangeRate: number
  updatedAt: number
}
export function readMidcodeAccounts(
  worker: Worker,
): Promise<MidcodeSavedAccount[]>
interface RouteOptions {
  serviceWorker: Pick<Worker, "evaluate">
  account: { accessToken: string }
  endpoint: string
}
export function readMidcodeRoute(
  options: RouteOptions,
): Promise<{ status: number; body: unknown; text: string }>
export function writeMidcodeRoute(
  options: RouteOptions & { method: string; body?: unknown },
): Promise<{ status: number; body: unknown; text: string }>
export function openMidcodeKeyPage(options: {
  context: BrowserContext
  extensionId: string
  accountId: string
  viewport?: { width: number; height: number }
}): Promise<Page>
export function midcodeKeyRow(
  page: Page,
  id: string | number,
): ReturnType<Page["locator"]>
export function captureStep(
  page: Page,
  directory: string,
  name: string,
  target?: Page | ReturnType<Page["locator"]>,
): Promise<string>
