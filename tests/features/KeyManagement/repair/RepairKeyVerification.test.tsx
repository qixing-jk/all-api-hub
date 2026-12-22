import { act, fireEvent, render, screen } from "@testing-library/react"
import { expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { RepairKeyVerification } from "~/features/KeyManagement/repair/RepairKeyVerification"
import enKeyManagement from "~/locales/en/keyManagement.json"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"

it("allows another read-only verification after the ten-minute guard stops a stalled request", async () => {
  const i18n = await createResourceTestI18n({
    en: { keyManagement: enKeyManagement },
  })
  const account = buildDisplaySiteData({
    siteType: SITE_TYPES.NEW_API,
    baseUrl: "https://verify.example.invalid",
  })
  vi.useFakeTimers()
  const pending = createDeferred<Response>()

  const fetch = vi.spyOn(globalThis, "fetch").mockReturnValue(pending.promise)
  try {
    render(<RepairKeyVerification account={account} t={i18n.t} />)
    const refresh = screen.getByRole("button", { name: "Refresh Key List" })
    fireEvent.click(refresh)
    await vi.dynamicImportSettled()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenCalledOnce()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(599_999)
      expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true)
    expect(screen.getByRole("alert")).toBeVisible()
    expect(refresh).toBeEnabled()
    expect(fetch).toHaveBeenCalledOnce()
    expect(fetch.mock.calls[0]?.[1]?.method ?? "GET").toBe("GET")
  } finally {
    pending.resolve(Response.json({ success: true, data: [] }))
    vi.restoreAllMocks()
    vi.useRealTimers()
  }
})
