import { renderHook, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { useRepairVerificationAccounts } from "~/features/KeyManagement/repair/useRepairVerificationAccounts"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { ACCOUNT_KEY_RESOURCE_FAILURE_CODES } from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  ACCOUNT_KEY_REPAIR_OUTCOMES,
  type AccountKeyRepairAccountResult,
} from "~/types/accountKeyAutoProvisioning"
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
    accountName: account.name,
    siteType: account.siteType,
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
    site_type: account.siteType,
  })
  vi.spyOn(accountQueries, "getEnabledAccounts").mockResolvedValue([saved])
  const { result: lookup, rerender } = renderHook(
    (pageAccount) =>
      useRepairVerificationAccounts(true, [pageAccount], [result]),
    { initialProps: account },
  )
  await waitFor(() => expect(lookup.current(result)).toBe(account))
  rerender({ ...account, baseUrl: "https://moved.example.com" })
  expect(lookup.current(result)).toBeUndefined()
  rerender({ ...account, siteType: SITE_TYPES.VELOERA })
  expect(lookup.current(result)).toBeUndefined()
})
