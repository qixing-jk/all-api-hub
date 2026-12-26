import { act, renderHook, waitFor } from "@testing-library/react"
import { expect, it, onTestFinished, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { useAutoCheckinStatusWorkspace } from "~/features/AutoCheckin/workspace/useAutoCheckinStatusWorkspace"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { infistarCheckIn } from "~~/tests/test-utils/infistar"

vi.mock("~/services/checkin/autoCheckin/messaging", () => ({
  sendAutoCheckinMessage: async () => ({
    success: true,
    data: {
      accountsSnapshot: [
        { accountId: "reward", lastResult: { status: "success" } },
        { accountId: "other", isCheckedInToday: true },
      ],
    },
  }),
}))

it("expires the Infistar observation on resume without rewriting the last run or other rows", async () => {
  vi.useFakeTimers({ toFake: ["Date"] })
  onTestFinished(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })
  vi.setSystemTime(Date.parse("2026-12-31T15:59:59Z"))
  const account = buildSiteAccount({
    id: "reward",
    site_type: SITE_TYPES.NEW_API,
    site_url: "https://infistar.cc",
    checkIn: infistarCheckIn("autoCheckin:methods.infistar.checked"),
  })
  vi.spyOn(accountQueries, "getAllAccounts").mockResolvedValue([account])
  const { result } = renderHook(() => useAutoCheckinStatusWorkspace(true))
  const rows = () => result.current.status?.accountsSnapshot
  await waitFor(() => expect(rows()?.[0]?.isCheckedInToday).toBe(true))
  act(() => {
    vi.setSystemTime(Date.parse("2026-12-31T16:00:00Z"))
    window.dispatchEvent(new Event("focus"))
  })
  expect(rows()?.[0]).toMatchObject({
    skipMessage: undefined,
    isCheckedInToday: undefined,
    lastResult: { status: "success" },
  })
  expect(rows()?.[1]?.isCheckedInToday).toBe(true)
})
