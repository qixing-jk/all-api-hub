import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { browser } from "wxt/browser"

import { AUTO_DETECT_FAILURE_REASONS } from "~/constants/autoDetect"
import { SITE_TYPES } from "~/constants/siteType"
import { autoDetectAccount } from "~/services/accounts/accountAutoDetection"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { findSavedAccountAccessTokens } from "~/services/accounts/autoDetect/existingCredentials"
import { AutoDetectErrorType } from "~/services/accounts/utils/autoDetectUtils"
import { ACCOUNT_STORAGE_KEYS } from "~/services/core/storageKeys"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const { detectBrowserAccount } = vi.hoisted(() => ({
  detectBrowserAccount: vi.fn(),
}))

vi.mock("~/services/siteDetection/autoDetectService", () => ({
  autoDetectSmart: detectBrowserAccount,
}))

const baseUrl = "https://existing-account.example.invalid"
let tokenCreations = 0
let authentications: string[] = []

beforeEach(() => {
  tokenCreations = 0
  authentications = []
  detectBrowserAccount.mockResolvedValue({
    success: true,
    data: {
      userId: "7",
      user: { id: 7, username: "alice" },
      siteType: SITE_TYPES.NEW_API,
    },
  })
  server.use(
    http.get(`${baseUrl}/api/user/xingya-checkin`, () => HttpResponse.error()),
    http.get(`${baseUrl}/api/user/self`, ({ request }) => {
      authentications.push(request.headers.get("Authorization") ?? "")
      return HttpResponse.json({
        success: true,
        data: { id: 7, username: "alice" },
      })
    }),
    http.get(`${baseUrl}/api/user/token`, () => {
      tokenCreations += 1
      return HttpResponse.json({ success: true, data: "replacement-pat" })
    }),
    http.get(`${baseUrl}/api/status`, () =>
      HttpResponse.json({
        success: true,
        data: { system_name: "Example API", checkin_enabled: false },
      }),
    ),
    http.get(`${baseUrl}/api/user/checkin`, () =>
      HttpResponse.json({ success: true, data: { enabled: false } }),
    ),
  )
})

describe("account detection with existing credentials", () => {
  it("does not read saved compatible credentials for an independent account family", async () => {
    const query = vi.spyOn(accountQueries, "getAllAccountsOrThrow")
    try {
      await expect(
        findSavedAccountAccessTokens(baseUrl, {
          siteType: SITE_TYPES.SUB2API,
          userId: "7",
        }),
      ).resolves.toEqual([])
      expect(query).not.toHaveBeenCalled()
    } finally {
      query.mockRestore()
    }
  })

  it.each([
    { url: baseUrl, userId: "8" },
    { url: "https://another.example.invalid", userId: "7" },
    { url: `${baseUrl}/another-deployment`, userId: "7" },
    { url: "not a valid URL", userId: "7" },
    { url: baseUrl, userId: "7", siteType: SITE_TYPES.SUB2API },
  ])(
    "stops redetection before accessing credentials for a different target: %j",
    async (target) => {
      const result = await autoDetectAccount(
        baseUrl,
        AuthTypeEnum.AccessToken,
        undefined,
        undefined,
        {
          existingAccount: {
            siteType: SITE_TYPES.NEW_API,
            ...target,
            accessToken: "old-pat",
          },
        },
      )

      expect(result).toMatchObject({
        success: false,
        autoDetectFailureReason:
          AUTO_DETECT_FAILURE_REASONS.AccountIdentityMismatch,
        detailedError: { type: AutoDetectErrorType.IDENTITY_MISMATCH },
      })
      expect(result.recoveryData?.userId).toBeUndefined()
      expect(result.recoveryData?.accessToken).toBeUndefined()
      expect(authentications).toEqual([])
      expect(tokenCreations).toBe(0)
    },
  )

  it.each([
    SITE_TYPES.NEW_API,
    SITE_TYPES.ONE_API,
    SITE_TYPES.APIYI,
    SITE_TYPES.LAOZHANG,
    SITE_TYPES.SHELL_API,
  ])(
    "reuses a valid %s form credential without reading account storage",
    async (siteType) => {
      detectBrowserAccount.mockResolvedValueOnce({
        success: true,
        data: {
          userId: "7",
          user: { id: 7, username: "alice" },
          siteType:
            siteType === SITE_TYPES.ONE_API ? SITE_TYPES.NEW_API : siteType,
        },
      })
      const storageArea: {
        get(keys: string[]): Promise<Record<string, unknown>>
      } = browser.storage.local
      const readStorage = storageArea.get.bind(storageArea)
      const storageReadSpy = vi
        .spyOn(storageArea, "get")
        .mockImplementation(async (keys) => {
          if (
            Array.isArray(keys) &&
            keys.includes(ACCOUNT_STORAGE_KEYS.ACCOUNTS)
          ) {
            throw new Error("Account storage unavailable")
          }
          return readStorage(keys)
        })
      const options = {
        existingAccount: {
          url: baseUrl,
          siteType,
          userId: "7",
          accessToken: "draft-pat",
        },
      }
      try {
        const result = await autoDetectAccount(
          baseUrl,
          AuthTypeEnum.AccessToken,
          undefined,
          undefined,
          options,
        )

        expect(result).toMatchObject({
          success: true,
          data: { accessToken: "draft-pat", userId: "7" },
        })
        expect(storageReadSpy).not.toHaveBeenCalledWith([
          ACCOUNT_STORAGE_KEYS.ACCOUNTS,
        ])
        expect(tokenCreations).toBe(0)
      } finally {
        storageReadSpy.mockRestore()
      }
    },
  )

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.ONE_API])(
    "reuses a saved %s account PAT during another add or import attempt",
    async (savedSiteType) => {
      const savedId = await accountMutations.addAccount(
        buildSiteAccount({
          site_url: baseUrl,
          site_type: savedSiteType,
          account_info: {
            ...buildSiteAccount().account_info,
            id: "7",
            username: "alice",
            access_token: "saved-pat",
          },
        }),
      )

      const result = await autoDetectAccount(baseUrl, AuthTypeEnum.AccessToken)

      expect(result).toMatchObject({
        success: true,
        data: { accessToken: "saved-pat", userId: "7" },
      })
      expect(tokenCreations).toBe(0)
      expect(authentications).toContain("Bearer saved-pat")
      expect(
        (await accountQueries.getAccountById(savedId))?.account_info
          .access_token,
      ).toBe("saved-pat")
    },
  )
})
