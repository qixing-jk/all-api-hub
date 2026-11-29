import type { BrowserContext, Page, Worker } from "@playwright/test"

import type {
  MidcodeSuiteContext,
  MidcodeSuiteOutcome,
} from "../../test-midcode-e2e-live.mjs"

declare const MIDCODE_INVITE_COPY_METHODS: {
  readonly NativeClipboardFulfilled: "native-clipboard-fulfilled"
  readonly ManualCopyDialog: "manual-copy-dialog"
}

export function runMidcodeActionsSuite(
  options: MidcodeSuiteContext,
): Promise<MidcodeSuiteOutcome>
export function withMidcodeRelatedPage<T>(
  context: BrowserContext,
  open: () => Promise<void>,
  verify: (page: Page) => Promise<T>,
  expectedUrl: string,
): Promise<T>
// One RPC dispatch plus passive network and authoritative balance verification.
export function checkMidcodeInvalidRedemption(options: {
  context: BrowserContext
  page: Page
  serviceWorker: Worker
  account: { id: string; accessToken: string }
}): Promise<{ success: boolean; message: string; code?: string }>
export function copyMidcodeInviteLink(options: {
  page: Page
  timeoutMs?: number
}): Promise<{
  link: string
  method: (typeof MIDCODE_INVITE_COPY_METHODS)[keyof typeof MIDCODE_INVITE_COPY_METHODS]
}>
