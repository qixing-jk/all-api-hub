import { describe, expect, it, vi } from "vitest"

import {
  ensureDevBridgeInstallationId,
  projectDomain,
  readRawBridgeAccount,
  resolveRawBridgeAccountId,
} from "~/services/devBridge/data"

const { getAllAccountsOrThrow, getLocalStorageValues, setLocalStorage } =
  vi.hoisted(() => ({
    getAllAccountsOrThrow: vi.fn(),
    getLocalStorageValues: vi.fn(),
    setLocalStorage: vi.fn(),
  }))

vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: { getAllAccountsOrThrow },
}))

vi.mock("~/utils/browser/storage", () => ({
  getLocalStorageValues,
  setLocalStorage,
}))

describe("bridge data projection", () => {
  it("shares one locked installation ID across concurrent initializers", async () => {
    let stored: Record<string, unknown> = {}
    getLocalStorageValues.mockImplementation(async () => stored)
    setLocalStorage.mockImplementation(async (values) => {
      stored = { ...stored, ...values }
    })

    const [first, second] = await Promise.all([
      ensureDevBridgeInstallationId(),
      ensureDevBridgeInstallationId(),
    ])

    expect(first).toBe(second)
    expect(stored).toMatchObject({ devBridge_installation_v1: first })
  })

  it("exports only allowlisted account fields and removes credentials and identity by default", () => {
    const accounts = [
      {
        id: "local-id",
        site_type: "new-api",
        site_url: "https://user:password@example.com/?token=secret",
        site_name: "private-name",
        account_info: {
          id: "user-id",
          username: "private-user",
          access_token: "secret-token",
          today_requests_count: 7,
        },
        cookieAuth: { sessionCookie: "cookie-secret" },
        unknownSecret: "future-secret",
      },
    ]
    const result = projectDomain("accounts", accounts, "redacted")
    expect(result).toEqual([
      { ref: 1, siteType: "new-api", disabled: false, requestsToday: 7 },
    ])
    expect(JSON.stringify(result)).not.toMatch(
      /secret|private|local-id|example/,
    )
    expect(projectDomain("accounts", accounts, "masked")).toEqual([
      {
        ref: 1,
        siteType: "new-api",
        disabled: false,
        requestsToday: 7,
        origin: "https://example.com",
      },
    ])
  })

  it("keeps raw authorization tied to the selected account when an earlier account is deleted", async () => {
    const accountA = { id: "stable-a", site_type: "new-api" }
    const accountB = { id: "stable-b", site_type: "sub2api" }
    const accountC = { id: "stable-c", site_type: "done-hub" }
    getAllAccountsOrThrow
      .mockResolvedValueOnce([accountA, accountB, accountC])
      .mockResolvedValueOnce([accountB, accountC])
      .mockResolvedValueOnce([accountB, accountC])

    const selectedAccountId = await resolveRawBridgeAccountId(2)
    const staleReferenceNowPointsTo = await resolveRawBridgeAccountId(2)
    const selectedAccountAfterDeletion = await readRawBridgeAccount(
      selectedAccountId!,
    )

    expect(selectedAccountId).toBe("stable-b")
    expect(staleReferenceNowPointsTo).toBe("stable-c")
    expect(selectedAccountAfterDeletion).toBe(accountB)
  })
})
