import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import type { ApiServiceAccountRequest } from "~/services/accounts/accountDataModel"
import {
  accountBalanceScope,
  accountBalanceSnapshot,
} from "~/services/accounts/balanceSnapshot"
import { validateAndSaveAccount } from "~/services/accounts/editing/accountCreation"
import { AccountUpdateUserTimestampMode } from "~/services/accounts/editing/accountDefaults"
import { validateAndUpdateAccount } from "~/services/accounts/editing/accountUpdate"
import { ANYROUTER_CONSOLE } from "~/services/accountSiteDefinitions/deployments"
import { balancePosition } from "~/services/amounts/balance"
import {
  ASSET_KINDS,
  EVIDENCE_KINDS,
  FINANCIAL_COVERAGE,
} from "~/services/amounts/financialConstants"
import * as adapterRegistry from "~/services/apiAdapters/registry"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { discoverAccountCheckInMethods } from "~/services/checkin/autoCheckin/discovery/accountDiscovery"
import { getSelectedCheckInStatus } from "~/services/checkin/autoCheckin/discovery/inspection"
import { discoverSavedAccountCheckIn } from "~/services/checkin/autoCheckin/discovery/postSaveDiscovery"
import { newApiProvider } from "~/services/checkin/autoCheckin/providers/newApi"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import { ACCOUNT_SAVE_CONFIRMATIONS } from "~/types/serviceResponse"
import { server } from "~~/tests/msw/server"
import { accountStorageTestSurface as accounts } from "~~/tests/test-utils/accountStorageTestSurface"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const origin = "https://save-checkin.example.invalid"

describe("account saving through the shared check-in update", () => {
  beforeEach(async () => {
    server.resetHandlers()
    await accounts.clearAllData()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it.each([
    {
      tokenUserId: 42,
      checkInAvailable: true,
      expected: "new-api:daily-checkin",
    },
    {
      tokenUserId: 42,
      checkInAvailable: false,
      expected: "new-api:daily-checkin",
    },
    {
      tokenUserId: 43,
      checkInAvailable: true,
      expected: "anyrouter:daily-checkin",
    },
  ])(
    "migrates the original AnyRouter account only with same-user token evidence ($tokenUserId, $checkInAvailable)",
    async ({ tokenUserId, checkInAvailable, expected }) => {
      const url = "https://anyrouter.top"
      const original = buildSiteAccount({
        site_type: SITE_TYPES.ANYROUTER,
        site_url: url,
        authType: AuthTypeEnum.Cookie,
        cookieAuth: { sessionCookie: "session=old" },
        notes: "keep this note",
        checkIn: createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.ANYROUTER,
          supported: true,
          automaticExecutionEnabled: false,
        }),
      })
      original.account_info.id = "42"
      const id = await accounts.addAccount(original)
      const savedBefore = (await accounts.getAccountById(id))!
      server.use(
        http.get(`${url}/api/user/self`, ({ request }) => {
          expect(request.headers.get("authorization")).toBe(
            "Bearer valid-panel-token",
          )
          return HttpResponse.json({ success: true, data: { id: tokenUserId } })
        }),
        // Keep the public status fallback inconclusive when check-in returns 403.
        http.get(`${url}/api/status`, () =>
          HttpResponse.json({ success: false }),
        ),
        http.get(`${url}/api/user/checkin`, () =>
          checkInAvailable
            ? HttpResponse.json({
                success: true,
                data: {
                  enabled: true,
                  stats: { checked_in_today: true, records: [] },
                },
              })
            : HttpResponse.json({ success: false }, { status: 403 }),
        ),
      )
      const result = await validateAndUpdateAccount({
        accountId: id,
        url,
        siteName: "Any Router",
        username: "owner",
        userId: "42",
        exchangeRate: "7",
        accessToken: "valid-panel-token",
        notes: original.notes,
        tagIds: [],
        checkInConfig: savedBefore.checkIn,
        siteType: SITE_TYPES.NEW_API,
        authType: AuthTypeEnum.AccessToken,
        cookieAuthSessionCookie: "",
        options: { deferDataRefresh: true },
      })

      expect(result.success).toBe(tokenUserId === 42)
      const saved = await accounts.getAccountById(id)
      expect(saved).toMatchObject({
        id,
        notes: original.notes,
        checkIn: {
          automaticExecutionEnabled: false,
          selection: { methodId: expected },
        },
      })
      expect(saved?.site_type).toBe(
        tokenUserId === 42 ? SITE_TYPES.NEW_API : SITE_TYPES.ANYROUTER,
      )
      if (tokenUserId === 42) {
        expect(saved?.cookieAuth).toBeUndefined()
      }
      if (tokenUserId === 42 && checkInAvailable) {
        expect(
          saved?.checkIn.methodKnowledge.methods[
            AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
          ]?.status,
        ).toMatchObject({ today: "checked" })
      }
      if (tokenUserId === 42 && !checkInAvailable) {
        const discovery = await discoverAccountCheckInMethods(saved!, {})
        expect(discovery.config.selection.methodId).toBe(
          AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
        )
        await discoverSavedAccountCheckIn(saved!, {})
        const afterFailedDiscovery = (await accounts.getAccountById(id))!
        expect(afterFailedDiscovery.checkIn.selection.methodId).toBe(
          AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
        )
        server.use(
          http.get(`${url}/api/user/checkin`, () =>
            HttpResponse.json({
              success: true,
              data: {
                enabled: true,
                stats: { checked_in_today: false, records: [] },
              },
            }),
          ),
        )
        await discoverSavedAccountCheckIn(afterFailedDiscovery, {})
        expect(
          (await accounts.getAccountById(id))?.checkIn.selection.methodId,
        ).toBe(AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn)
      }
    },
  )

  async function prepareAnyRouterMigration() {
    const url = ANYROUTER_CONSOLE.origin
    const original = buildSiteAccount({
      site_type: SITE_TYPES.ANYROUTER,
      site_url: url,
      authType: AuthTypeEnum.Cookie,
      cookieAuth: { sessionCookie: "session=old" },
      notes: "keep this note",
      tagIds: ["keep-tag"],
      manualBalanceUsd: "12.50",
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.ANYROUTER,
        supported: true,
        automaticExecutionEnabled: false,
      }),
    })
    original.account_info.id = "42"
    const id = await accounts.addAccount(original)
    const savedBefore = (await accounts.getAccountById(id))!
    server.use(
      http.get(`${url}/api/user/checkin`, () =>
        HttpResponse.json({ success: false }),
      ),
      http.get(`${url}/api/status`, () =>
        HttpResponse.json({ success: false }),
      ),
    )
    const draft = {
      accountId: id,
      url,
      siteName: "Migrated API",
      username: "owner",
      userId: "42",
      exchangeRate: "7",
      accessToken: "valid-panel-token",
      notes: original.notes,
      tagIds: ["keep-tag"],
      manualBalanceUsd: "12.50",
      checkInConfig: savedBefore.checkIn,
      siteType: SITE_TYPES.NEW_API,
      authType: AuthTypeEnum.AccessToken,
      cookieAuthSessionCookie: "",
      options: { deferDataRefresh: true },
    }

    return { url, id, savedBefore, draft }
  }

  it("rejects an old confirmation after another editor migrates the account", async () => {
    const { url, id, draft } = await prepareAnyRouterMigration()
    const requestedTokens: (string | null)[] = []
    server.use(
      http.get(`${url}/api/user/self`, ({ request }) => {
        requestedTokens.push(request.headers.get("authorization"))
        return requestedTokens.length === 1
          ? HttpResponse.html("<html>Unreadable identity</html>")
          : HttpResponse.json({ success: true, data: { id: 42 } })
      }),
    )

    const firstDraft = { ...draft, accessToken: "unverified-token" }
    const prompt = await validateAndUpdateAccount(firstDraft)
    expect(prompt).toMatchObject({
      success: false,
      confirmationRequired: {
        kind: ACCOUNT_SAVE_CONFIRMATIONS.UnverifiedMigration,
      },
    })
    expect(await validateAndUpdateAccount(draft)).toMatchObject({
      success: true,
    })
    const migrated = await accounts.getAccountById(id)
    expect(migrated).toMatchObject({
      site_type: SITE_TYPES.NEW_API,
      account_info: { access_token: "valid-panel-token" },
    })

    const retry = await validateAndUpdateAccount({
      ...firstDraft,
      options: {
        ...firstDraft.options,
        migrationConfirmation: prompt.confirmationRequired,
      },
    })
    expect(retry).toMatchObject({
      success: false,
      message: "shieldBypass:history.denials.resource_stale",
    })
    expect(await accounts.getAccountById(id)).toEqual(migrated)
    expect(requestedTokens).toEqual([
      "Bearer unverified-token",
      "Bearer valid-panel-token",
    ])
  })

  it.each([
    ["deployment path", { site_url: `${ANYROUTER_CONSOLE.origin}/other` }],
    ["session", { cookieAuth: { sessionCookie: "session=other" } }],
    ["access token", { account_info: { access_token: "rotated-token" } }],
    ["authentication mode", { authType: AuthTypeEnum.AccessToken }],
    ["user ID", { account_info: { id: "43" } }],
  ] as const)(
    "rejects an old confirmation when the stored AnyRouter %s changes",
    async (_field, changes) => {
      const { url, id, draft } = await prepareAnyRouterMigration()
      let probes = 0
      server.use(
        http.get(`${url}/api/user/self`, () => {
          probes++
          return HttpResponse.html("<html>Unreadable identity</html>")
        }),
      )
      const prompt = await validateAndUpdateAccount(draft)
      expect(prompt.confirmationRequired?.kind).toBe(
        ACCOUNT_SAVE_CONFIRMATIONS.UnverifiedMigration,
      )

      await accounts.updateAccount(id, changes, {
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
      })
      const changed = await accounts.getAccountById(id)
      expect(changed).toMatchObject({
        ...changes,
        site_type: SITE_TYPES.ANYROUTER,
      })

      const retry = await validateAndUpdateAccount({
        ...draft,
        options: {
          ...draft.options,
          migrationConfirmation: prompt.confirmationRequired,
        },
      })
      expect.soft(retry).toMatchObject({
        success: false,
        message: "shieldBypass:history.denials.resource_stale",
      })
      expect.soft(probes).toBe(1)
      expect(await accounts.getAccountById(id)).toEqual(changed)
    },
  )

  it.each(["HTML", "matching ID"])(
    "preserves the saved balance on invalid confirmation before retrying with %s",
    async (response) => {
      const { url, id, savedBefore, draft } = await prepareAnyRouterMigration()
      let probes = 0
      server.use(
        http.get(`${url}/api/user/self`, () => {
          probes++
          return probes === 1 || response === "HTML"
            ? HttpResponse.html("<html>Unreadable identity</html>")
            : HttpResponse.json({ success: true, data: { id: 42 } })
        }),
      )
      const prompt = await validateAndUpdateAccount(draft)
      expect(prompt).toMatchObject({
        success: false,
        confirmationRequired: {
          kind: ACCOUNT_SAVE_CONFIRMATIONS.UnverifiedMigration,
        },
      })

      const confirmation = {
        ...draft,
        notes: "edited while verifying",
        options: {
          ...draft.options,
          migrationConfirmation: prompt.confirmationRequired,
        },
      }
      const invalid = await validateAndUpdateAccount({
        ...confirmation,
        manualBalanceUsd: "-1",
      })
      expect(invalid.success).toBe(false)
      expect(await accounts.getAccountById(id)).toEqual(savedBefore)
      expect(probes).toBe(1)

      const corrected = await validateAndUpdateAccount({
        ...confirmation,
        manualBalanceUsd: "18.25",
      })
      expect(corrected.success).toBe(true)
      expect(probes).toBe(2)
      expect(await accounts.getAccountById(id)).toMatchObject({
        site_type: SITE_TYPES.NEW_API,
        notes: "edited while verifying",
        manualBalanceUsd: "18.25",
      })
    },
  )

  it.each([
    { verifiedUserId: 42, success: true },
    { verifiedUserId: 43, success: false },
  ])(
    "migrates the verified AnyRouter deployment only for the same user ($verifiedUserId)",
    async ({ verifiedUserId, success }) => {
      const { url, id, savedBefore, draft } = await prepareAnyRouterMigration()
      server.use(
        http.get(`${url}/api/user/self`, () =>
          HttpResponse.json({
            success: true,
            data: { id: verifiedUserId },
          }),
        ),
      )

      const result = await validateAndUpdateAccount(draft)

      expect(result.success).toBe(success)
      const saved = (await accounts.getAccountById(id))!
      expect(saved).toMatchObject({
        id,
        site_type: success ? SITE_TYPES.NEW_API : SITE_TYPES.ANYROUTER,
        notes: draft.notes,
        tagIds: ["keep-tag"],
        manualBalanceUsd: "12.50",
      })
      if (success) {
        expect(saved.cookieAuth).toBeUndefined()
        expect(saved.checkIn.selection).toEqual({
          ...savedBefore.checkIn.selection,
          methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
        })
      } else expect(saved).toEqual(savedBefore)
    },
  )

  it.each([
    [false, false],
    [true, false],
    [false, true],
  ])(
    "retains fetched account data when status and balance evidence arrive separately (stuck: %s, legacy: %s)",
    async (stuck, legacy) => {
      vi.useFakeTimers()
      const fetchData = vi.fn(async (request: ApiServiceAccountRequest) => {
        await new Promise((resolve) => setTimeout(resolve, 18_000))
        const scope = accountBalanceScope(request)
        return {
          ...(legacy
            ? { quota: 123 }
            : {
                balance: accountBalanceSnapshot(
                  scope,
                  [
                    balancePosition({
                      id: "wallet",
                      scope,
                      value: "0.000246",
                      asset: {
                        kind: ASSET_KINDS.Currency,
                        code: CURRENCIES.USD,
                      },
                      observedAt: 100,
                      source: {
                        adapter: "fixture",
                        operation: "wallet",
                        contractVersion: "1",
                        kind: EVIDENCE_KINDS.Reported,
                      },
                    }),
                  ],
                  100,
                  FINANCIAL_COVERAGE.Complete,
                ),
              }),
          today_prompt_tokens: 7,
          today_completion_tokens: 8,
          today_quota_consumption: 9,
          today_requests_count: 10,
          today_income: 11,
          checkIn: request.checkIn,
        }
      })
      const getCapabilities = adapterRegistry.getSiteTypeCapabilities
      vi.spyOn(adapterRegistry, "getSiteTypeCapabilities").mockImplementation(
        (siteType) => {
          const capability = getCapabilities(siteType)
          return {
            ...capability,
            account: { ...capability.account, data: { fetchData } },
          }
        },
      )
      const status = vi
        .spyOn(newApiProvider, "getStatus")
        .mockImplementation(async () => {
          await new Promise((resolve) => {
            if (!stuck) setTimeout(resolve, 4_000)
          })
          return {
            outcome: "known",
            today: "checked",
            evidence: { source: "probe", observedAt: Date.now() },
          }
        })
      const resultPromise = validateAndSaveAccount({
        url: origin,
        siteName: "Slow status",
        username: "tester",
        accessToken: "test-token",
        userId: "1",
        exchangeRate: "7",
        notes: "",
        tagIds: [],
        checkInConfig: createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.NEW_API,
          supported: true,
          automaticExecutionEnabled: false,
        }),
        siteType: SITE_TYPES.NEW_API,
        authType: AuthTypeEnum.AccessToken,
        cookieAuthSessionCookie: "",
        options: { skipAutoProvisionKeyOnAccountAdd: true },
      })
      await vi.waitFor(() => expect(fetchData).toHaveBeenCalledTimes(1))
      await vi.advanceTimersByTimeAsync(18_000)
      await vi.waitFor(() => expect(status).toHaveBeenCalledTimes(1))
      await vi.advanceTimersByTimeAsync(stuck ? 20_000 : 4_000)
      const result = await resultPromise
      expect(status.mock.calls[0]?.[0].request?.abortSignal?.aborted).toBe(
        stuck,
      )
      expect(result.success).toBe(true)
      const account = await accounts.getAccountById(result.accountId!)
      expect(account?.health.status).toBe(SiteHealthStatus.Healthy)
      expect(account?.account_info).toMatchObject({
        balance: {
          positions: [
            expect.objectContaining({
              amount: expect.objectContaining({
                status: legacy ? "stale" : "known",
                value: "0.000246",
              }),
            }),
          ],
        },
        today_prompt_tokens: 7,
        today_completion_tokens: 8,
        today_quota_consumption: 9,
        today_requests_count: 10,
        today_income: 11,
      })
      expect(
        getSelectedCheckInStatus({
          config: account!.checkIn,
          siteType: SITE_TYPES.NEW_API,
        }),
      ).toMatchObject(
        stuck ? { outcome: "unknown" } : { outcome: "known", today: "checked" },
      )
    },
  )

  it("queries once on add and edit, persists today's result, and never executes check-in when automation is off", async () => {
    let checked = true
    const readStatus = vi.fn(() =>
      HttpResponse.json({
        success: true,
        data: { enabled: true, stats: { checked_in_today: checked } },
      }),
    )
    const execute = vi.fn(() => HttpResponse.json({ success: true }))
    server.use(
      http.get(`${origin}/api/user/self`, () =>
        HttpResponse.json({
          success: true,
          data: { quota: 123, id: 1, username: "tester" },
        }),
      ),
      http.get(`${origin}/api/log/self/stat`, () =>
        HttpResponse.json({ success: true, data: { quota: 0 } }),
      ),
      http.get(`${origin}/api/log/self`, () =>
        HttpResponse.json({ success: true, data: { items: [], total: 0 } }),
      ),
      http.get(`${origin}/api/user/checkin`, readStatus),
      http.post(`${origin}/api/user/checkin`, execute),
    )
    const input = {
      url: origin,
      siteName: "Example",
      username: "tester",
      accessToken: "test-token",
      userId: "1",
      exchangeRate: "7.0",
      notes: "",
      tagIds: [],
      checkInConfig: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: false,
      }),
      siteType: SITE_TYPES.NEW_API,
      authType: AuthTypeEnum.AccessToken,
      cookieAuthSessionCookie: "",
    }
    const created = await validateAndSaveAccount({
      ...input,
      options: { skipAutoProvisionKeyOnAccountAdd: true },
    })
    expect(created.success).toBe(true)
    expect(readStatus).toHaveBeenCalledTimes(1)
    const saved = await accounts.getAccountById(created.accountId!)
    expect(saved?.account_info.balance?.positions[0]?.amount).toMatchObject({
      status: "known",
      value: "0.000246",
    })
    expect(saved?.account_info.balance?.positions[0]?.asset).toEqual({
      kind: "currency",
      code: "USD",
    })
    expect(
      getSelectedCheckInStatus({
        config: saved!.checkIn,
        siteType: SITE_TYPES.NEW_API,
      }),
    ).toMatchObject({ outcome: "known", today: "checked" })
    checked = false
    const updated = await validateAndUpdateAccount({
      ...input,
      accountId: created.accountId!,
    })
    expect(updated.success).toBe(true)
    expect(readStatus).toHaveBeenCalledTimes(2)
    const reread = await accounts.getAccountById(created.accountId!)
    expect(
      getSelectedCheckInStatus({
        config: reread!.checkIn,
        siteType: SITE_TYPES.NEW_API,
      }),
    ).toMatchObject({ outcome: "known", today: "not_checked" })
    expect(reread?.checkIn.automaticExecutionEnabled).toBe(false)
    expect(execute).not.toHaveBeenCalled()
  })
})
