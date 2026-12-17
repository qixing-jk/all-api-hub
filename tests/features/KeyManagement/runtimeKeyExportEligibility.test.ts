import { describe, expect, it, onTestFinished, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { isBatchSelectableEntry } from "~/features/KeyManagement/runtimeKeyExportEligibility"
import type { KeyManagementEntry } from "~/features/KeyManagement/types"
import { buildAccountKeyResourceRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { resolveDisplayAccountRuntimeKeySecret } from "~/services/accounts/utils/apiServiceRequest"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"

const account = buildDisplaySiteData({
  id: "account-1",
  name: "Requesty",
  siteType: SITE_TYPES.REQUESTY,
  token: "rqsty-account-credential",
})

const entry = (inference: boolean, secret = ""): KeyManagementEntry => ({
  id: "entry",
  runtimeKey: buildAccountKeyResourceRuntimeKey(account, {
    ref: {
      accountId: account.id,
      siteType: SITE_TYPES.REQUESTY,
      scopeKey: "default",
      resourceId: inference ? "plain" : "manage",
    },
    label: "key",
    secret,
    inference,
  }),
  uiState: {},
})

describe("key export eligibility", () => {
  it("exports an active hidden Qulink key only with usable local plaintext and without a provider request", async () => {
    const siteType = SITE_TYPES.QULINK
    const site = buildDisplaySiteData({
      siteType,
      baseUrl: "https://qulink.cyou",
    })
    const local = "sk-local-plaintext"
    const hidden = (
      secret: string,
      status: "active" | "inactive" = "active",
    ) => ({
      id: "points",
      runtimeKey: buildAccountKeyResourceRuntimeKey(site, {
        ref: {
          siteType,
          accountId: site.id,
          scopeKey: "account",
          resourceId: "free:1",
        },
        label: "Studio",
        secretAvailable: false,
        status,
        secret,
      }),
      uiState: {},
    })
    expect(isBatchSelectableEntry(hidden(""))).toBe(false)
    expect(isBatchSelectableEntry(hidden("sk-••••text"))).toBe(false)
    expect(isBatchSelectableEntry(hidden(local, "inactive"))).toBe(false)
    const linked = hidden(local)
    expect(isBatchSelectableEntry(linked)).toBe(true)
    const payload = vi
      .spyOn(newApiFamilyRequests, "payload")
      .mockRejectedValue(new Error("unexpected provider request"))
    onTestFinished(() => payload.mockRestore())
    await expect(
      resolveDisplayAccountRuntimeKeySecret(site, linked.runtimeKey),
    ).resolves.toMatchObject({ secret: local })
    expect(payload).not.toHaveBeenCalled()
  })

  it("never exports a management key, even with a resolved secret", () => {
    expect(isBatchSelectableEntry(entry(false, "rqsty-manage"))).toBe(false)
  })

  it("exports an inference key once its secret is available", () => {
    expect(isBatchSelectableEntry(entry(true, "rqsty-inference"))).toBe(true)
  })

  it("withholds an inference key whose secret is not available", () => {
    expect(isBatchSelectableEntry(entry(true))).toBe(false)
  })
})
