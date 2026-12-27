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

it.each([
  ["claimable", false],
  ["confirmed", false],
  ["restricted", false],
  ["confirmed", true],
  ["restricted", true],
] as const)(
  "only expires stale %s Infistar observations on resume (refreshed before focus: %s)",
  async (state, refreshed) => {
    vi.useFakeTimers({ toFake: ["Date"] })
    onTestFinished(() => {
      vi.useRealTimers()
      vi.restoreAllMocks()
    })
    vi.setSystemTime(Date.parse("2026-12-31T15:59:59Z"))
    const checkIn = infistarCheckIn("autoCheckin:methods.infistar.checked")
    const status =
      checkIn.methodKnowledge.methods["infistar:daily-checkin"]?.status
    if (status?.outcome !== "known") throw new Error("Missing fixture status")
    if (state !== "restricted") {
      status.availability = "enabled"
      delete status.availabilityMessage
      if (state === "claimable") status.today = "not_checked"
    }
    const account = buildSiteAccount({
      id: "reward",
      site_type: SITE_TYPES.NEW_API,
      site_url: "https://infistar.cc",
      checkIn,
    })
    vi.spyOn(accountQueries, "getAllAccounts").mockResolvedValue([account])
    const { result } = renderHook(() => useAutoCheckinStatusWorkspace(true))
    const rows = () => result.current.status?.accountsSnapshot
    await waitFor(() =>
      expect(rows()?.[0]?.isCheckedInToday).toBe(state !== "claimable"),
    )
    if (state === "confirmed")
      expect(rows()?.[0]?.skipReason).toBe("already_checked_today")
    vi.setSystemTime(Date.parse("2026-12-31T16:00:00Z"))
    if (refreshed) {
      status.evidence = { source: "probe", observedAt: Date.now() }
      await act(async () => {
        await result.current.loadStatus()
      })
    }
    act(() => {
      window.dispatchEvent(new Event("focus"))
    })
    expect(rows()?.[0]).toMatchObject({
      isCheckedInToday: refreshed ? true : undefined,
      lastResult: { status: "success" },
    })
    expect(rows()?.[0]?.skipMessage).toEqual(
      refreshed ? status.availabilityMessage : undefined,
    )
    expect(rows()?.[0]?.skipReason).toBe(
      state === "restricted"
        ? "method_disabled"
        : refreshed
          ? "already_checked_today"
          : undefined,
    )
    expect(rows()?.[1]?.isCheckedInToday).toBe(true)
  },
)
