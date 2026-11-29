import type { Page } from "@playwright/test"

import type { SiteAccount } from "../../../src/types"
import type {
  MidcodeSuiteContext,
  MidcodeSuiteOutcome,
} from "../../test-midcode-e2e-live.mjs"

export const ONBOARDING_CASES: string[]
export function withMidcodeConsoleSessionAbsent<T>(
  sitePage: Page,
  work: () => Promise<T>,
): Promise<T>
export function withMidcodeUiAccount<T>(
  options: Omit<MidcodeSuiteContext, "repoRoot">,
  work: (
    account: SiteAccount | undefined,
    outcome: MidcodeSuiteOutcome,
  ) => Promise<T>,
): Promise<T>
export function runMidcodeDetectSuite(
  options: MidcodeSuiteContext,
): Promise<MidcodeSuiteOutcome>
