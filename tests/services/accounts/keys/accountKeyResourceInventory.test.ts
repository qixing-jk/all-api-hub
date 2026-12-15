import { describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { fetchDisplayAccountKeyResourceInventory } from "~/services/accounts/keys/accountKeyResourceInventory"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { AuthTypeEnum } from "~/types"

vi.mock("~/services/apiAdapters/registry", () => ({
  getSiteTypeCapabilities: vi.fn(),
}))

describe("fetchDisplayAccountKeyResourceInventory", () => {
  const account = {
    id: "account-example",
    name: "Example account",
    siteType: SITE_TYPES.NEW_API,
    baseUrl: "https://example.invalid",
    authType: AuthTypeEnum.AccessToken,
    userId: "user-example",
    token: "token-example",
  }

  it("rejects accounts without a native key-resource capability", async () => {
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: account.siteType,
    })
    await expect(
      fetchDisplayAccountKeyResourceInventory(account),
    ).rejects.toThrow("Account key resource inventory is not supported")
  })

  it("keeps credentials on the request and forwards cancellation to native reads", async () => {
    const signal = new AbortController().signal
    const failure = new Error("inventory unavailable")
    const open = vi.fn().mockRejectedValue(failure)
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: account.siteType,
      account: { keyResourceManagement: { open } },
    })

    await expect(
      fetchDisplayAccountKeyResourceInventory(account, { signal }),
    ).rejects.toBe(failure)
    expect(open).toHaveBeenCalledExactlyOnceWith(
      {
        account: {
          id: account.id,
          name: account.name,
          siteType: account.siteType,
        },
        request: expect.objectContaining({
          auth: expect.objectContaining({ accessToken: account.token }),
          protectionBypassExecution: expect.objectContaining({
            kind: "automatic",
            feature: "key_management",
          }),
          abortSignal: signal,
        }),
      },
      { signal },
    )
  })
})
