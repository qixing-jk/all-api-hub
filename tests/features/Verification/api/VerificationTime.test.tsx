import { act, fireEvent, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

import { VerificationHistorySummary } from "~/features/Verification/api/VerificationHistorySummary"
import {
  createProfileVerificationHistoryTarget,
  createVerificationHistorySummary,
} from "~/services/verification/verificationResultHistory"
import { render } from "~~/tests/test-utils/render"

afterEach(() => vi.useRealTimers())

it("refreshes verification freshness and provides keyboard access to its exact time", () => {
  vi.useFakeTimers()
  const now = new Date(2026, 10, 28, 14, 30)
  vi.setSystemTime(now)
  const summary = createVerificationHistorySummary({
    target: createProfileVerificationHistoryTarget("profile")!,
    apiType: "openai-compatible",
    verifiedAt: now.getTime() - 300_000,
    results: [
      { id: "models", status: "pass", latencyMs: 100, summary: "Saved" },
    ],
  })
  render(<VerificationHistorySummary summary={summary} />, {
    withThemeProvider: false,
    withUserPreferencesProvider: false,
  })
  expect(screen.getByRole("time")).toHaveTextContent("5 minutes ago")
  act(() => vi.advanceTimersByTime(60_000))
  expect(screen.getByRole("time")).toHaveTextContent("6 minutes ago")
  expect(screen.getByRole("time")).toHaveAttribute("tabindex", "0")
  vi.setSystemTime(new Date(2026, 11, 28))
  fireEvent.focus(window)
  expect(screen.getByRole("time")).toHaveTextContent("a month ago")
})
