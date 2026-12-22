import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { useRepairVerificationAccounts } from "~/features/KeyManagement/repair/useRepairVerificationAccounts"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { ACCOUNT_KEY_RESOURCE_FAILURE_CODES } from "~/services/apiAdapters/contracts/accountKeyResource"
import { ACCOUNT_STORAGE_KEYS } from "~/services/core/storageKeys"
import {
  ACCOUNT_KEY_REPAIR_OUTCOMES,
  type AccountKeyRepairAccountResult,
} from "~/types/accountKeyAutoProvisioning"
import * as storage from "~/utils/browser/storage"
import { createDeferred } from "~~/tests/test-utils/deferred"
import {
  buildDisplaySiteData,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"

afterEach(() => {
  vi.restoreAllMocks()
})

it("requires the page account to match the timed-out site even when the saved account matches", async () => {
  const account = buildDisplaySiteData({
    siteType: SITE_TYPES.NEW_API,
    baseUrl: "https://EXAMPLE.com:443/api/",
  })
  const result: AccountKeyRepairAccountResult = {
    accountId: account.id,
    userId: account.userId,
    accountName: account.name,
    siteType: account.siteType,
    siteUrlPath: "/api",
    siteUrlOrigin: "https://example.com",
    timedOut: true,
    outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Failed,
    failure: {
      code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
    },
    requirementResults: [],
    createdRefs: [],
    invalidResources: [],
    renameResults: [],
    finishedAt: 1,
  }
  const saved = buildSiteAccount({
    id: account.id,
    site_url: "https://example.com/api",
    site_type: account.siteType,
  })
  const subscribe = vi.spyOn(storage, "onStorageChanged")
  const read = vi
    .spyOn(accountQueries, "getEnabledAccounts")
    .mockResolvedValue([saved])
  const { result: lookup, rerender } = renderHook(
    (pageAccount) =>
      useRepairVerificationAccounts(true, [pageAccount], [result]),
    { initialProps: account },
  )
  await waitFor(() => expect(lookup.current(result)).toBe(account))
  expect(lookup.current({ ...result, siteUrlPath: undefined })).toBeUndefined()
  expect(lookup.current({ ...result, userId: undefined })).toBeUndefined()
  const changed = subscribe.mock.calls[0]![0]
  const changes = { [ACCOUNT_STORAGE_KEYS.ACCOUNTS]: {} }
  changed(changes, "sync")
  changed({}, "local")
  expect(read).toHaveBeenCalledOnce()
  const slow = createDeferred<(typeof saved)[]>()
  read
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValueOnce([
      { ...saved, account_info: { ...saved.account_info, id: "replacement" } },
    ])
  await act(async () => {
    changed(changes, "local")
    changed(changes, "local")
  })
  expect(lookup.current(result)).toBeUndefined()
  await act(async () => slow.resolve([saved]))
  expect(lookup.current(result)).toBeUndefined()
  await act(async () => changed(changes, "local"))
  expect(lookup.current(result)).toBe(account)
  rerender({ ...account, baseUrl: account.baseUrl + "/other" })
  expect(lookup.current(result)).toBeUndefined()
  rerender({ ...account, baseUrl: "invalid" })
  expect(lookup.current(result)).toBeUndefined()
  rerender({ ...account, userId: "" })
  expect(lookup.current(result)).toBeUndefined()
  rerender({ ...account, userId: "replacement" })
  expect(lookup.current(result)).toBeUndefined()
  rerender({ ...account, baseUrl: "https://moved.example.com" })
  expect(lookup.current(result)).toBeUndefined()
  rerender({ ...account, siteType: SITE_TYPES.VELOERA })
  expect(lookup.current(result)).toBeUndefined()
})
