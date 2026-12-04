import { describe, expect, it, vi } from "vitest"

import {
  ensureDevBridgeInstallationId,
  projectDomain,
  readBridgeDomain,
  readRawBridgeAccount,
  readRawBridgeAccounts,
  resolveRawBridgeAccountId,
} from "~/services/devBridge/data"

const {
  getAllAccountsOrThrow,
  getLocalStorageValues,
  setLocalStorage,
  getManifest,
  sanitizeLogDetails,
} = vi.hoisted(() => ({
  getAllAccountsOrThrow: vi.fn(),
  getLocalStorageValues: vi.fn(),
  setLocalStorage: vi.fn(),
  getManifest: vi.fn(() => ({})),
  sanitizeLogDetails: vi.fn((value: unknown) => value),
}))

vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: { getAllAccountsOrThrow },
}))

vi.mock("~/utils/browser/storage", () => ({
  getLocalStorageValues,
  setLocalStorage,
}))

vi.mock("~/utils/browser/runtime", () => ({ getManifest }))

vi.mock("~/utils/core/logger", () => ({ sanitizeLogDetails }))

describe("bridge data projection", () => {
  it("projects masked accounts defensively when URLs and fields are malformed", () => {
    expect(
      projectDomain(
        "accounts",
        [
          { site_type: "new-api", site_url: "not a URL" },
          { site_url: "ftp://example.test/path", disabled: true },
        ],
        "masked",
      ),
    ).toEqual([
      {
        ref: 1,
        siteType: "new-api",
        disabled: false,
        requestsToday: 0,
        origin: null,
      },
      {
        ref: 2,
        siteType: undefined,
        disabled: true,
        requestsToday: 0,
        origin: "ftp://example.test",
      },
    ])
    expect(projectDomain("accounts", { id: "unexpected" }, "redacted")).toEqual(
      [],
    )
  })

  it("recursively redacts object and array values without altering non-web strings", () => {
    expect(
      projectDomain(
        "configs",
        {
          apiKey: "secret",
          nested: [
            { password: "private", safe: "visible" },
            "https://user:pass@example.test/path",
            "data:text/plain,visible",
          ],
        },
        "redacted",
      ),
    ).toEqual({
      nested: [{ safe: "visible" }, "[masked-url]", "data:text/plain,visible"],
    })
    expect(projectDomain("configs", "https://example.test", "masked")).toBe(
      "[masked-url]",
    )
    expect(projectDomain("configs", null, "redacted")).toBeNull()
    expect(projectDomain("configs", 12, "redacted")).toBe(12)
  })

  it.each([
    ["configs", { channel: { apiKey: "hidden", name: "safe" } }],
    [
      "preferences",
      { user_preferences: { theme: "dark", password: "hidden" } },
    ],
    [
      "diagnostics",
      { logHistory_v1: [{ message: "safe", authorization: "hidden" }] },
    ],
  ] as const)(
    "reads the %s domain through its owning store",
    async (scope, value) => {
      getLocalStorageValues.mockResolvedValue(value)
      sanitizeLogDetails.mockImplementation((input) => input)
      const result = await readBridgeDomain(scope, "redacted")
      expect(result).toBeDefined()
      expect(JSON.stringify(result)).not.toContain("hidden")
      expect(getLocalStorageValues).toHaveBeenCalled()
    },
  )

  it("reads runtime details using a shared installation id and browser manifest", async () => {
    getManifest.mockReturnValue({ browser_specific_settings: { gecko: {} } })
    getLocalStorageValues.mockResolvedValue({})

    const runtime = await readBridgeDomain("runtime", "redacted")

    expect(runtime).toMatchObject({ browser: "firefox" })
    expect(typeof (runtime as { installationId: string }).installationId).toBe(
      "string",
    )
  })

  it("reads account snapshots from the account store", async () => {
    getAllAccountsOrThrow.mockResolvedValueOnce([
      {
        site_type: "new-api",
        site_url: "https://api.example.test/",
        account_info: { today_requests_count: 4 },
      },
    ])

    await expect(readBridgeDomain("accounts", "masked")).resolves.toEqual([
      {
        ref: 1,
        siteType: "new-api",
        disabled: false,
        requestsToday: 4,
        origin: "https://api.example.test",
      },
    ])
  })

  it("uses the Chromium runtime label when the manifest has no Gecko settings", async () => {
    getManifest.mockReturnValue({})
    getLocalStorageValues.mockResolvedValue({})

    await expect(
      readBridgeDomain("runtime", "redacted"),
    ).resolves.toMatchObject({
      browser: "chromium",
    })
  })

  it("lists only raw-access accounts with usable identifiers and origins", async () => {
    getAllAccountsOrThrow.mockResolvedValueOnce([
      {
        id: "one",
        site_type: "new-api",
        site_url: "https://api.example.test/x",
      },
      { id: "two", site_url: "not a URL" },
      { id: "", site_url: "https://ignored.test" },
      { site_url: "https://ignored.test" },
    ])

    expect(await readRawBridgeAccounts()).toEqual([
      {
        ref: 1,
        accountId: "one",
        siteType: "new-api",
        origin: "https://api.example.test",
      },
      { ref: 2, accountId: "two" },
    ])
    getAllAccountsOrThrow.mockResolvedValueOnce(null)
    await expect(readRawBridgeAccounts()).resolves.toEqual([])
  })

  it("rejects invalid account references and absent raw account identities", async () => {
    await expect(resolveRawBridgeAccountId(0)).resolves.toBeNull()
    await expect(resolveRawBridgeAccountId(Number.NaN)).resolves.toBeNull()
    getAllAccountsOrThrow.mockResolvedValueOnce({ malformed: true })
    await expect(resolveRawBridgeAccountId(1)).resolves.toBeNull()
    getAllAccountsOrThrow.mockResolvedValueOnce([{ id: "" }])
    await expect(resolveRawBridgeAccountId(1)).resolves.toBeNull()
    await expect(readRawBridgeAccount("")).resolves.toBeNull()
    getAllAccountsOrThrow.mockResolvedValueOnce(null)
    await expect(readRawBridgeAccount("missing")).resolves.toBeNull()
    getAllAccountsOrThrow.mockResolvedValueOnce([{ id: "other" }])
    await expect(readRawBridgeAccount("missing")).resolves.toBeNull()
  })

  it("reuses a valid installation ID without writing", async () => {
    const existing = "a8e9d5a2-77da-4222-a8ef-5bfbc561d6e6"
    getLocalStorageValues.mockResolvedValue({
      devBridge_installation_v1: existing,
    })

    await expect(ensureDevBridgeInstallationId()).resolves.toBe(existing)
    expect(setLocalStorage).not.toHaveBeenCalled()
  })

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
