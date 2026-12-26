import { act, renderHook, waitFor } from "@testing-library/react"
import { expect, it, vi } from "vitest"

import { useLoginCheckInResult } from "~/features/AccountManagement/components/AccountDialog/login/useLoginCheckInResult"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import type { AutoCheckinStatus } from "~/types/autoCheckin"
import { createDeferred } from "~~/tests/test-utils/deferred"

vi.mock("~/services/checkin/autoCheckin/storage", () => ({
  autoCheckinStorage: { getStatus: vi.fn() },
}))

it.each(["resolve", "reject"])(
  "ignores a late result after switching accounts (%s)",
  async (outcome) => {
    const pending = createDeferred<AutoCheckinStatus>()
    const current = {
      accountId: "next",
      accountName: "Next",
      status: "failed",
      timestamp: 2,
    } as const
    vi.mocked(autoCheckinStorage.getStatus)
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue({ perAccount: { next: current } })
    const { result, rerender } = renderHook(
      (id: string) => useLoginCheckInResult(id),
      { initialProps: "previous" },
    )
    rerender("next")
    await waitFor(() => expect(result.current).toEqual(current))
    await act(async () => {
      if (outcome === "resolve") pending.resolve({})
      else pending.reject(new Error("old account unavailable"))
    })
    expect(result.current).toEqual(current)
  },
)
