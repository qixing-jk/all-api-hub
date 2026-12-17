import { expect, it, onTestFinished, vi } from "vitest"

import { useKiloCodeTokenInventory } from "~/features/KiloCodeExport/hooks/useKiloCodeTokenInventory"
import { buildAccountKeyResourceRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import * as requests from "~/services/accounts/utils/apiServiceRequest"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"
import { act, renderHook, waitFor } from "~~/tests/test-utils/render"

it("keeps inaccessible resources in the inventory but only selects exportable keys, including on refresh", async () => {
  const site = buildDisplaySiteData({ siteType: "qulink" })
  const input = {
    isOpen: true,
    displayById: new Map([[site.id, site]]),
    accountById: new Map(),
    selectedSiteIds: [site.id],
  }
  const key = (resourceId: string, secretAvailable: boolean) =>
    buildAccountKeyResourceRuntimeKey(site, {
      ref: {
        siteType: site.siteType,
        accountId: site.id,
        scopeKey: "account",
        resourceId,
      },
      label: resourceId,
      secret: "",
      status: "active",
      secretAvailable,
    })
  const hidden = key("free:1", false)
  const visible = key("free:2", true)
  const fetch = vi
    .spyOn(requests, "fetchDisplayAccountRuntimeKeys")
    .mockResolvedValueOnce([hidden, visible])
    .mockResolvedValueOnce([key("free:1", true), key("free:2", false)])
    .mockResolvedValueOnce([hidden, key("free:2", false)])
  onTestFinished(() => fetch.mockRestore())
  const { result } = renderHook(() => useKiloCodeTokenInventory(input))
  await waitFor(() =>
    expect(result.current.getTokenInventory(site.id).tokens).toHaveLength(2),
  )
  expect(result.current.selectedTokenIdsBySite[site.id]).toEqual([visible.id])
  await act(async () => {
    await result.current.loadTokensForSite(site.id)
  })
  expect(result.current.selectedTokenIdsBySite[site.id] ?? []).toEqual([])
  await act(async () => {
    await result.current.loadTokensForSite(site.id)
  })
  expect(result.current.selectedTokenIdsBySite[site.id] ?? []).toEqual([])
  expect(result.current.getTokenInventory(site.id).tokens).toHaveLength(2)
})
