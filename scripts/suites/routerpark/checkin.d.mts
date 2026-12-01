import type { BrowserContext, Page, Worker } from "@playwright/test"

export function runRouterParkCheckIn(options: {
  config: { execute: boolean }
  context: BrowserContext
  extensionId: string
  serviceWorker: Worker
  accountId: string
  site: Page
  capture?: (name: string, page: Page) => Promise<unknown>
}): Promise<{
  "checkin.discovery": "passed"
  "checkin.status": "passed"
  "checkin.grant"?: "passed"
  "checkin.grant.reward"?: "passed"
  "checkin.grant.readback"?: "passed"
  noGrant?: true
  blocked?: string
}>
