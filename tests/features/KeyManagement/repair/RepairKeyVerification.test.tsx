import { expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { RepairKeyVerification } from "~/features/KeyManagement/repair/RepairKeyVerification"
import enKeyManagement from "~/locales/en/keyManagement.json"
import * as inventory from "~/services/accounts/keys/accountKeyResourceInventory"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "~~/tests/test-utils/render"

it.each(["Personal", ""])(
  "shows only public details when verifying scope '%s'",
  async (displayName) => {
    const i18n = await createResourceTestI18n({
      en: { keyManagement: enKeyManagement },
    })
    const account = buildDisplaySiteData()
    const read = vi
      .spyOn(inventory, "fetchDisplayAccountKeyResourceInventory")
      .mockResolvedValue({
        scope: {
          scopeKey: "default",
          routeKey: "default",
          displayName,
          isDefault: true,
        },
        items: ["Existing Key", ""].map((name, index) => ({
          ref: {
            accountId: account.id,
            siteType: account.siteType,
            scopeKey: "default",
            resourceId: String(index),
          },
          status: "enabled",
          displayName: name,
          maskedLabel: "masked",
          fields: [],
          actions: { canUpdate: false, canDelete: false },
        })),
      })
    try {
      render(<RepairKeyVerification account={account} t={i18n.t} />)
      fireEvent.click(
        await screen.findByRole("button", { name: "Refresh Key List" }),
      )
      const status = await screen.findByRole("status")
      expect(status).toHaveTextContent(
        displayName ? "Personal · 2 keys read" : "2 keys read",
      )
      expect(status).toHaveTextContent("Existing Key")
      expect(status).toHaveTextContent("Unnamed key")
      expect(status).not.toHaveTextContent("masked")
      expect(read).toHaveBeenCalledOnce()
    } finally {
      read.mockRestore()
    }
  },
)

it("aborts a pending verification when its account disappears", async () => {
  const read = vi
    .spyOn(inventory, "fetchDisplayAccountKeyResourceInventory")
    .mockImplementation(() => new Promise<never>(() => {}))
  try {
    const i18n = await createResourceTestI18n({
      en: { keyManagement: enKeyManagement },
    })
    const view = render(
      <RepairKeyVerification account={buildDisplaySiteData()} t={i18n.t} />,
    )
    fireEvent.click(
      await screen.findByRole("button", { name: "Refresh Key List" }),
    )
    await waitFor(() => expect(read).toHaveBeenCalledOnce())
    await act(async () => view.unmount())
    expect(read.mock.calls[0]?.[1]?.signal?.aborted).toBe(true)
  } finally {
    read.mockRestore()
  }
})

it("allows another read-only verification after the ten-minute guard stops a stalled request", async () => {
  const i18n = await createResourceTestI18n({
    en: { keyManagement: enKeyManagement },
  })
  const account = buildDisplaySiteData({
    siteType: SITE_TYPES.NEW_API,
    baseUrl: "https://verify.example.invalid",
  })
  const pending = createDeferred<Response>()

  const fetch = vi.spyOn(globalThis, "fetch").mockReturnValue(pending.promise)
  try {
    render(<RepairKeyVerification account={account} t={i18n.t} />)
    const refresh = await screen.findByRole("button", {
      name: "Refresh Key List",
    })
    vi.useFakeTimers()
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
