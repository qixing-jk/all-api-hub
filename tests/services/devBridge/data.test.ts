import { describe, expect, it, vi } from "vitest"

import {
  BRIDGE_REDACTION,
  DEV_BRIDGE_ACCESS_KEY,
  DEV_BRIDGE_INSTALLATION_KEY,
} from "~/services/devBridge/contracts"
import {
  ensureDevBridgeInstallationId,
  projectDomain,
  readBridgeDomain,
  readGrantIdentity,
  readRawBridgeAccount,
  readRawBridgeAccounts,
  readRawBridgeSelection,
  resolveRawBridgeAccountId,
} from "~/services/devBridge/data"

const {
  getTagStore,
  getAllAccountsOrThrow,
  getAccountsWithOrderOrThrow,
  getLocalStorageValues,
  setLocalStorage,
  getManifest,
  sanitizeLogDetails,
} = vi.hoisted(() => ({
  getTagStore: vi.fn(async () => ({ tagsById: { tag: { name: "Personal" } } })),
  getAllAccountsOrThrow: vi.fn(),
  getAccountsWithOrderOrThrow: vi.fn(),
  getLocalStorageValues: vi.fn(),
  setLocalStorage: vi.fn(),
  getManifest: vi.fn(() => ({})),
  sanitizeLogDetails: vi.fn((value: unknown) => value),
}))

vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: { getAllAccountsOrThrow, getAccountsWithOrderOrThrow },
}))

vi.mock("~/services/tags/tagStorage", () => ({
  tagStorage: { getTagStore },
}))
vi.mock("~/utils/browser/storage", () => ({
  getLocalStorageValues,
  setLocalStorage,
}))

vi.mock("~/utils/browser/runtime", () => ({ getManifest }))

vi.mock("~/utils/core/logger", () => ({ sanitizeLogDetails }))

describe("bridge data projection", () => {
  it("still flags missing credentials when tag storage is unavailable", async () => {
    getTagStore.mockRejectedValueOnce(new Error("offline"))
    getAllAccountsOrThrow.mockResolvedValueOnce([
      {
        id: "token",
        tagIds: ["tag"],
        authType: "access_token",
        account_info: {},
      },
      { id: "cookie", authType: "cookie" },
      { id: "none", authType: "none" },
    ])
    const options = await readRawBridgeAccounts()
    expect(options.map((a) => a.accountId)).toEqual(["token", "cookie", "none"])
    for (const option of options) {
      expect(option.tags).toBeUndefined()
      expect(option.missingCredential).toBe(true)
    }
  })

  it("does not bind grants without an installation and a password verifier", async () => {
    getLocalStorageValues
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ [DEV_BRIDGE_INSTALLATION_KEY]: "installed" })
    expect(await readGrantIdentity()).toBeNull()
    expect(await readGrantIdentity()).toBeNull()
  })

  it("binds consent to this installation, verifier and ordered account identities, independent of refreshes", async () => {
    const stored = {
      [DEV_BRIDGE_INSTALLATION_KEY]: "a8e9d5a2-77da-4222-a8ef-5bfbc561d6e6",
      [DEV_BRIDGE_ACCESS_KEY]: {
        salt: "a".repeat(32),
        verifier: "b".repeat(64),
        iterations: 210000,
      },
    }
    getLocalStorageValues.mockResolvedValue(stored)
    const account = {
      id: "one",
      site_type: "kimi-open-platform",
      site_url: "https://site.test",
      account_info: { id: "17", today_requests_count: 1 },
    }
    const second = { ...account, id: "two" }
    getAllAccountsOrThrow.mockResolvedValue([account, second])
    getAccountsWithOrderOrThrow.mockImplementation(async () => ({
      accounts: await getAllAccountsOrThrow(),
      orderedAccountIds: ["one", "two"],
    }))
    const binding = await readGrantIdentity()
    expect(binding).toMatch(/^[0-9a-f]{64}$/)
    getAccountsWithOrderOrThrow.mockResolvedValueOnce({
      accounts: [account, second],
      orderedAccountIds: ["two", "one"],
    })
    expect(await readGrantIdentity()).not.toBe(binding)
    expect(await resolveRawBridgeAccountId(1)).toBe("one")
    getAccountsWithOrderOrThrow.mockResolvedValueOnce({
      accounts: [account, second],
      orderedAccountIds: ["one", "bookmark", "two"],
    })
    expect(await readGrantIdentity()).toBe(binding)
    account.account_info.today_requests_count++
    expect(await readGrantIdentity()).toBe(binding)
    for (const changed of [
      [
        { ...account, kimiOpenPlatformAuth: { organizationId: "other-org" } },
        second,
      ],
      [second, account],
      [account],
      [account, second, { ...account, id: "three" }],
      [{ ...account, site_url: "https://other.test" }, second],
      [{ ...account, account_info: { id: "18" } }, second],
    ]) {
      getAllAccountsOrThrow.mockResolvedValueOnce(changed)
      expect(await readGrantIdentity()).not.toBe(binding)
    }
    stored[DEV_BRIDGE_ACCESS_KEY].salt = "c".repeat(32)
    expect(await readGrantIdentity()).not.toBe(binding)
    stored[DEV_BRIDGE_ACCESS_KEY].salt = "a".repeat(32)
    stored[DEV_BRIDGE_INSTALLATION_KEY] = "b8e9d5a2-77da-4222-a8ef-5bfbc561d6e6"
    expect(await readGrantIdentity()).not.toBe(binding)
  })

  it("binds the options and grant identity to one account snapshot even when the local ID is reused", async () => {
    getLocalStorageValues.mockResolvedValue({
      [DEV_BRIDGE_INSTALLATION_KEY]: "a8e9d5a2-77da-4222-a8ef-5bfbc561d6e6",
      [DEV_BRIDGE_ACCESS_KEY]: {
        salt: "a".repeat(32),
        verifier: "b".repeat(64),
        iterations: 210000,
      },
    })
    const account = {
      id: "same",
      site_type: "new-api",
      site_url: "https://a.test",
      site_name: "Fixture",
      tagIds: ["tag", "deleted"],
      notes: "only for options",
      authType: "access_token",
      account_info: {
        id: 17,
        username: "alice",
        access_token: "fixture-secret",
      },
      cookieAuth: { sessionCookie: "private" },
    }
    const original = { accounts: [account], orderedAccountIds: ["same"] }
    const replacement = {
      accounts: [{ ...account, account_info: { id: 18 } }],
      orderedAccountIds: ["same"],
    }
    getAccountsWithOrderOrThrow
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce(replacement)
    const identity = await readGrantIdentity()
    const options = await readRawBridgeSelection()
    expect(options).toEqual({
      accounts: [
        {
          ref: 1,
          accountId: "same",
          siteName: "Fixture",
          tags: ["Personal"],
          username: "alice",
          siteUserId: "17",
          authType: "access_token",
          notes: "only for options",
          siteType: "new-api",
          origin: "https://a.test",
        },
      ],
      selectionIdentity: identity,
    })
    expect((await readRawBridgeSelection()).selectionIdentity).not.toBe(
      options.selectionIdentity,
    )
  })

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
    [
      "configs",
      {
        channel_resource_configs: {
          channel: { apiKey: "hidden", name: "safe" },
        },
      },
    ],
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

  it.each(Object.values(BRIDGE_REDACTION))(
    "decodes stored JSON before %s projection and removes current and legacy credentials",
    async (redaction) => {
      sanitizeLogDetails.mockImplementation((input) => input)
      const preferences = {
        theme: "dark",
        webdav: {
          password: "hidden",
          backupEncryptionPassword: "hidden",
          githubGist: { token: "hidden" },
        },
        newApi: { adminToken: "hidden", baseUrl: "https://private.test" },
        newApiAdminToken: "hidden",
        gptLoad: { managementKey: "hidden" },
        magpie: { webKey: "hidden" },
        cliProxyApi: { adminToken: "hidden" },
        claudeCodeRouter: { apiKey: "hidden" },
      }
      getLocalStorageValues.mockResolvedValue({
        user_preferences: JSON.stringify(preferences),
        channel_resource_configs: JSON.stringify({
          entries: [{ adminToken: "hidden", name: "safe" }],
        }),
        logHistory_v1: JSON.stringify({
          version: 1,
          entries: [{ message: "safe", password: "hidden" }],
        }),
      })
      const prefs = await readBridgeDomain("preferences", redaction)
      expect(prefs).toMatchObject({
        theme: "dark",
        newApi: { baseUrl: "[masked-url]" },
      })
      expect(JSON.stringify(prefs)).not.toContain("hidden")
      expect(await readBridgeDomain("configs", redaction)).toEqual({
        channel_resource_configs: { entries: [{ name: "safe" }] },
      })
      expect(await readBridgeDomain("diagnostics", redaction)).toEqual({
        version: 1,
        entries: [{ message: "safe" }],
      })
      for (const malformed of [
        '{"password":"hidden"',
        JSON.stringify("hidden"),
      ]) {
        getLocalStorageValues.mockResolvedValueOnce({
          user_preferences: malformed,
        })
        expect(await readBridgeDomain("preferences", redaction)).toBeNull()
      }
    },
  )

  it.each(Object.values(BRIDGE_REDACTION))(
    "omits standalone notification webhook keys from %s preferences JSON",
    async (redaction) => {
      getLocalStorageValues.mockResolvedValueOnce({
        user_preferences: JSON.stringify({
          taskNotifications: {
            channels: {
              feishu: { enabled: true, webhookKey: "feishu-private" },
              dingtalk: { enabled: false, webhookKey: "dingtalk-private" },
              wecom: { enabled: true, webhookKey: "wecom-private" },
            },
          },
        }),
      })

      const output = JSON.stringify(
        await readBridgeDomain("preferences", redaction),
      )
      expect(JSON.parse(output)).toEqual({
        taskNotifications: {
          channels: {
            feishu: { enabled: true },
            dingtalk: { enabled: false },
            wecom: { enabled: true },
          },
        },
      })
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
