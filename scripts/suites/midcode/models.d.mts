import type { Locator, Page } from "@playwright/test"

import type {
  MidcodeSuiteContext,
  MidcodeSuiteOutcome,
} from "../../test-midcode-e2e-live.mjs"

export function runMidcodeModelsSuite(
  options: MidcodeSuiteContext,
): Promise<MidcodeSuiteOutcome>
export function matchesMidcodePublishedAmounts(
  rendered: string,
  published: readonly string[],
  billingType?: string,
): boolean
export function findMidcodeModelRow(
  page: Page,
  channel: { routing_model: string; name?: string },
  options?: { timeoutMs?: number },
): Promise<Locator>
