import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { prepareAccountSiteMigration } from "~/services/accounts/editing/accountSiteMigration"
import { NEW_API_TOKEN_VALIDATION_STATUSES } from "~/services/apiService/newApiFamily/accessTokens/protocol"
import { AccountWriteRejectedError } from "~/services/core/accountWriteGuard"
import { AuthTypeEnum, type SiteAccount } from "~/types"
import type { CheckInMethodId } from "~/types/checkIn"
import { ACCOUNT_SAVE_CONFIRMATIONS } from "~/types/serviceResponse"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const { mockValidateAccessToken, mockDiscoverCheckInMethods } = vi.hoisted(
  () => ({
    mockValidateAccessToken: vi.fn(),
    mockDiscoverCheckInMethods: vi.fn(),
  }),
)

vi.mock(
  "~/services/apiService/newApiFamily/accessTokens/validation",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("~/services/apiService/newApiFamily/accessTokens/validation")
      >()
    return {
      ...original,
      validateNewApiAccessToken: mockValidateAccessToken,
    }
  },
)
vi.mock(
  "~/services/checkin/autoCheckin/discovery/discovery",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/checkin/autoCheckin/discovery/discovery")
    >()),
    discoverCheckInMethods: mockDiscoverCheckInMethods,
  }),
)

const url = "https://anyrouter.top"

function createMigrationInput(
  overrides: {
    userId?: string
    authType?: AuthTypeEnum
    accessToken?: string
    targetSiteType?: SiteAccount["site_type"]
  } = {},
) {
  const account = buildSiteAccount({
    site_type: SITE_TYPES.ANYROUTER,
    site_url: url,
    authType: AuthTypeEnum.AccessToken,
    checkIn: buildCheckInConfig(),
  })
  account.account_info.id = "42"

  return {
    account,
    targetSiteType: overrides.targetSiteType ?? SITE_TYPES.NEW_API,
    url,
    userId: overrides.userId ?? "42",
    authType: overrides.authType ?? AuthTypeEnum.AccessToken,
    accessToken: overrides.accessToken ?? "verified-token",
    checkIn: account.checkIn,
    selectionChanged: true,
  }
}

describe("prepareAccountSiteMigration", () => {
  beforeEach(() => {
    mockValidateAccessToken.mockReset()
    mockDiscoverCheckInMethods.mockReset()
    mockValidateAccessToken.mockResolvedValue({
      status: NEW_API_TOKEN_VALIDATION_STATUSES.VALID,
    })
  })

  it.each(["", "43"])(
    "rejects a migration when the saved identity is unavailable or changed (%s)",
    async (userId) => {
      const result = await prepareAccountSiteMigration(
        createMigrationInput({ userId }),
      )

      expect(result).toMatchObject({
        ok: false,
        message: "accountDialog:messages.autoDetectIdentityMismatch",
      })
    },
  )

  it("rejects an unsupported authentication type before changing the account", async () => {
    const result = await prepareAccountSiteMigration(
      createMigrationInput({ authType: AuthTypeEnum.None }),
    )

    expect(result).toMatchObject({ ok: false })
    if (!result.ok)
      expect(result.message).toContain("errors.validation.updateAccountFailed")
  })

  it("requires a replacement access token before verifying a migration", async () => {
    const result = await prepareAccountSiteMigration(
      createMigrationInput({ accessToken: "  " }),
    )

    expect(result).toMatchObject({ ok: false })
    if (!result.ok)
      expect(result.message).toContain("errors.validation.updateAccountFailed")
  })

  it("requires a saved browser cookie before accepting a cookie migration", async () => {
    const input = createMigrationInput({ authType: AuthTypeEnum.Cookie })

    const result = await prepareAccountSiteMigration(input)

    expect(result).toMatchObject({ ok: false })
    if (!result.ok)
      expect(result.message).toContain("errors.validation.updateAccountFailed")
    expect(mockValidateAccessToken).not.toHaveBeenCalled()
  })

  it("does not perform New API token validation for other site types", async () => {
    const input = createMigrationInput({ targetSiteType: SITE_TYPES.ANYROUTER })

    const result = await prepareAccountSiteMigration(input)

    expect(result.ok).toBe(true)
    expect(mockValidateAccessToken).not.toHaveBeenCalled()
  })

  it("accepts a saved cookie for migration and preserves unknown discovery methods", async () => {
    const input = createMigrationInput({ authType: AuthTypeEnum.Cookie })
    input.account.cookieAuth = { sessionCookie: "session=valid" }
    input.selectionChanged = false
    input.account.checkIn = buildCheckInConfig({
      selection: { mode: "automatic", methodId: "anyrouter:daily-checkin" },
    })
    input.checkIn = input.account.checkIn
    mockDiscoverCheckInMethods.mockResolvedValue({
      config: buildCheckInConfig({
        selection: {
          mode: "automatic",
          methodId: "future:daily-checkin" as CheckInMethodId,
        },
      }),
    })

    const result = await prepareAccountSiteMigration(input)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(mockValidateAccessToken).not.toHaveBeenCalled()
    expect(mockDiscoverCheckInMethods).toHaveBeenCalledOnce()
    expect(mockDiscoverCheckInMethods).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.objectContaining({
          auth: expect.objectContaining({
            cookie: "session=valid",
          }),
        }),
      }),
    )
    expect(result.checkIn.selection.methodId).toBe("anyrouter:daily-checkin")
    expect(result.discoveryBaseSelection).toBeUndefined()
  })

  it.each([true, false])(
    "adopts automatic check-in discovery only when the replacement is confirmed (%s)",
    async (confirmed) => {
      const input = createMigrationInput()
      input.account.authType = AuthTypeEnum.Cookie
      input.account.cookieAuth = { sessionCookie: "session=legacy-login" }
      const previousMethodId = "anyrouter:daily-checkin"
      const replacementMethodId = "new-api:daily-checkin"
      input.selectionChanged = false
      input.account.checkIn = buildCheckInConfig({
        selection: { mode: "automatic", methodId: previousMethodId },
      })
      input.checkIn = input.account.checkIn
      const discoveredMethods = confirmed
        ? {
            [replacementMethodId]: {
              detection: {
                outcome: "matched" as const,
                evidence: { source: "probe" as const, observedAt: 1 },
              },
              status: {
                outcome: "known" as const,
                availability: "enabled" as const,
                today: "not_checked" as const,
                evidence: { source: "execution" as const, observedAt: 2 },
              },
            },
          }
        : {}
      const discoveredCheckIn = buildCheckInConfig({
        selection: { mode: "automatic", methodId: replacementMethodId },
        methodKnowledge: { methods: discoveredMethods },
      })
      mockDiscoverCheckInMethods.mockResolvedValue({
        config: discoveredCheckIn,
      })

      const result = await prepareAccountSiteMigration(input)

      expect(result.ok).toBe(true)
      if (!result.ok) return
      expect(mockDiscoverCheckInMethods).toHaveBeenCalledOnce()
      expect(
        mockDiscoverCheckInMethods.mock.calls[0]?.[0].request.auth,
      ).toEqual({
        authType: AuthTypeEnum.AccessToken,
        userId: "42",
        accessToken: "verified-token",
      })
      expect(result.checkIn.selection.methodId).toBe(
        confirmed ? replacementMethodId : previousMethodId,
      )
      expect(result.discoveryBaseSelection).toEqual(
        confirmed ? input.account.checkIn.selection : undefined,
      )
    },
  )

  it.each([
    [
      NEW_API_TOKEN_VALIDATION_STATUSES.IDENTITY_MISMATCH,
      "autoDetectIdentityMismatch",
    ],
    [NEW_API_TOKEN_VALIDATION_STATUSES.INVALID, "migrationRejected"],
  ])(
    "classifies a failed replacement-token check as %s",
    async (status, expectedMessage) => {
      mockValidateAccessToken.mockResolvedValueOnce({ status })

      const result = await prepareAccountSiteMigration(createMigrationInput())

      expect(result).toMatchObject({ ok: false })
      if (!result.ok) expect(result.message).toContain(expectedMessage)
    },
  )

  it("asks the user before continuing when the new account response is unreadable", async () => {
    mockValidateAccessToken.mockResolvedValueOnce({
      status: NEW_API_TOKEN_VALIDATION_STATUSES.UNAVAILABLE,
    })

    const result = await prepareAccountSiteMigration(createMigrationInput())

    expect(result).toMatchObject({
      ok: false,
      confirmationRequired: {
        kind: ACCOUNT_SAVE_CONFIRMATIONS.UnverifiedMigration,
      },
      message: "accountDialog:accessTokenValidation.migrationUnverified",
    })
  })

  async function prepareConfirmedRetry() {
    const input = createMigrationInput()
    mockValidateAccessToken.mockResolvedValueOnce({
      status: NEW_API_TOKEN_VALIDATION_STATUSES.UNAVAILABLE,
    })
    const prompt = await prepareAccountSiteMigration(input)
    if (prompt.ok || !prompt.confirmationRequired)
      throw new Error("Expected a migration confirmation")
    return { ...input, migrationConfirmation: prompt.confirmationRequired }
  }

  it("rejects confirmation for a different record with identical credentials", async () => {
    const retry = await prepareConfirmedRetry()
    const result = await prepareAccountSiteMigration({
      ...retry,
      account: { ...retry.account, id: "another-record" },
    })

    expect(result).toMatchObject({
      ok: false,
      message: "shieldBypass:history.denials.resource_stale",
    })
    expect(mockValidateAccessToken).toHaveBeenCalledOnce()
  })

  it("continues after explicit confirmation when the response remains unreadable", async () => {
    const retry = await prepareConfirmedRetry()
    mockValidateAccessToken.mockResolvedValueOnce({
      status: NEW_API_TOKEN_VALIDATION_STATUSES.UNAVAILABLE,
    })

    const result = await prepareAccountSiteMigration({
      ...retry,
      account: { ...retry.account, last_sync_time: Date.now() },
    })

    expect(result.ok).toBe(true)
    expect(mockValidateAccessToken).toHaveBeenCalledTimes(2)
  })

  it.each([
    NEW_API_TOKEN_VALIDATION_STATUSES.IDENTITY_MISMATCH,
    NEW_API_TOKEN_VALIDATION_STATUSES.INVALID,
  ])("does not allow confirmation to bypass %s", async (status) => {
    const retry = await prepareConfirmedRetry()
    mockValidateAccessToken.mockResolvedValueOnce({ status })

    const result = await prepareAccountSiteMigration(retry)

    expect(result).toMatchObject({ ok: false })
    expect(mockValidateAccessToken).toHaveBeenCalledTimes(2)
  })

  it("rejects the save when account credentials changed during migration validation", async () => {
    const input = createMigrationInput()
    const result = await prepareAccountSiteMigration(input)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const accountWithChangedCredentials = {
      ...input.account,
      account_info: {
        ...input.account.account_info,
        access_token: "rotated-token",
      },
    }
    expect(() =>
      result.guard(
        { accounts: [accountWithChangedCredentials] } as never,
        input.account,
      ),
    ).toThrow(AccountWriteRejectedError)
  })
})
