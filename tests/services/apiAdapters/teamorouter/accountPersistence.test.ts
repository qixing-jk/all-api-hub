import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { prepareAccountPersistenceIdentity } from "~/services/accounts/accountPersistence/shared"
import { validateAndSaveAccount } from "~/services/accounts/editing/accountCreation"
import { validateAndUpdateAccount } from "~/services/accounts/editing/accountUpdate"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { accountStorageTestSurface as accounts } from "~~/tests/test-utils/accountStorageTestSurface"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"

const input = {
  url: "https://teamorouter.com",
  siteName: "Manual TeamoRouter",
  username: "",
  userId: "",
  accessToken: "sk-teamo-fixture",
  exchangeRate: "7.2",
  notes: "",
  tagIds: [],
  checkInConfig: buildCheckInConfig(),
  siteType: SITE_TYPES.TEAMO_ROUTER,
  authType: AuthTypeEnum.AccessToken,
  cookieAuthSessionCookie: "",
  options: { deferDataRefresh: true, skipAutoProvisionKeyOnAccountAdd: true },
}

describe("TeamoRouter manual account persistence", () => {
  it("requires a console URL before admitting credentials", async () => {
    await expect(
      prepareAccountPersistenceIdentity({
        siteType: SITE_TYPES.TEAMO_ROUTER,
        userId: "",
        accessToken: "sk-teamo-example",
      }),
    ).rejects.toThrow("TeamoRouter account URL is required")
  })

  beforeEach(async () => {
    await accounts.clearAllData()
  })

  it("saves ordinary edits without requiring unchanged credentials to authenticate again", async () => {
    server.use(
      http.get(`${input.url}/api/user/me`, () =>
        HttpResponse.json({
          user_id: "u-owner",
          username: "owner@example.com",
        }),
      ),
    )
    const created = await validateAndSaveAccount(input)
    expect(created.success).toBe(true)
    let revalidations = 0
    server.use(
      http.get(`${input.url}/api/user/me`, () => {
        revalidations++
        return new HttpResponse(null, { status: 401 })
      }),
    )
    const result = await validateAndUpdateAccount({
      ...input,
      accountId: created.accountId!,
      userId: "u-owner",
      notes: "Updated note",
    })
    expect(result.success).toBe(true)
    expect(revalidations).toBe(0)
    expect((await accounts.getAccountById(created.accountId!))?.notes).toBe(
      "Updated note",
    )
  })

  it.each(["origin", "identity"])(
    "revalidates an unchanged key when its %s changes",
    async (changed) => {
      server.use(
        http.get(`${input.url}/api/user/me`, () =>
          HttpResponse.json({
            user_id: "u-owner",
            username: "owner@example.com",
          }),
        ),
      )
      const created = await validateAndSaveAccount(input)
      let verifications = 0
      server.use(
        http.get(/\/api\/user\/me$/, () => {
          verifications++
          return new HttpResponse(null, { status: 401 })
        }),
      )
      const result = await validateAndUpdateAccount({
        ...input,
        accountId: created.accountId!,
        url: changed === "origin" ? "https://teamorouter.cn" : input.url,
        userId: changed === "identity" ? "u-other" : "u-owner",
      })
      expect(result.success).toBe(false)
      expect(verifications).toBeGreaterThan(0)
    },
  )

  it("retains the saved identity when an authenticated edit claims a different user", async () => {
    server.use(
      http.get(`${input.url}/api/user/me`, () =>
        HttpResponse.json({
          user_id: "u-owner",
          username: "owner@example.com",
        }),
      ),
    )
    const created = await validateAndSaveAccount(input)
    expect(created.success).toBe(true)
    const result = await validateAndUpdateAccount({
      ...input,
      accountId: created.accountId!,
      userId: "u-different",
    })
    expect(result.success).toBe(false)
    expect(
      (await accounts.getAccountById(created.accountId!))?.account_info.id,
    ).toBe("u-owner")
  })

  it.each([
    'teamorouter-credentials:{"apiKey":"console-jwt","consoleToken":""}',
    'teamorouter-credentials:{"apiKey":"sk-teamo-fixture","consoleToken":"sk-teamo-another"}',
    "teamorouter-console:sk-teamo-fixture",
  ])(
    "rejects credentials supplied under the wrong field even when the server accepts them",
    async (accessToken) => {
      server.use(
        http.get(`${input.url}/api/user/me`, () =>
          HttpResponse.json({
            user_id: "u-owner",
            username: "owner@example.com",
          }),
        ),
      )
      const result = await validateAndSaveAccount({ ...input, accessToken })
      expect(result.success).toBe(false)
      expect(await accounts.getAllAccounts()).toHaveLength(0)
    },
  )

  it.each(["same", "other", "expired"])(
    "verifies both supplied credentials before saving (%s console)",
    async (consoleIdentity) => {
      const seen: (string | null)[] = []
      server.use(
        http.get(`${input.url}/api/user/me`, ({ request }) => {
          const auth = request.headers.get("Authorization")
          seen.push(auth)
          if (
            auth === "Bearer console-session" &&
            consoleIdentity === "expired"
          )
            return new HttpResponse(null, { status: 401 })
          return HttpResponse.json({
            user_id:
              auth === "Bearer console-session" && consoleIdentity === "other"
                ? "u-other"
                : "u-owner",
            username: "owner@example.com",
          })
        }),
      )
      const accessToken =
        'teamorouter-credentials:{"apiKey":"sk-teamo-fixture","consoleToken":"console-session"}'
      const result = await validateAndSaveAccount({ ...input, accessToken })
      expect(result.success).toBe(consoleIdentity === "same")
      expect(seen).toEqual([
        "Bearer sk-teamo-fixture",
        "Bearer console-session",
      ])
      const saved = await accounts.getAllAccounts()
      if (consoleIdentity === "same")
        expect(saved[0]?.account_info.access_token).toBe(accessToken)
      else expect(saved).toHaveLength(0)
    },
  )

  it.each([
    ["https://teamorouter.com", true],
    ["https://teamorouter.cn", true],
    ["https://teamorouter.com", false],
  ] as const)(
    "verifies the pasted key on its saved origin and persists identity (origin=%s, deferred=%s)",
    async (url, deferDataRefresh) => {
      let verified = false
      server.use(
        http.get(`${url}/api/user/me`, ({ request }) => {
          verified =
            request.headers.get("Authorization") === "Bearer sk-teamo-fixture"
          return HttpResponse.json({
            user_id: "u-verified",
            username: "verified@example.com",
          })
        }),
      )
      server.use(
        http.get(`${url}/v1/orgs/current`, () =>
          HttpResponse.json({
            code: "ok",
            data: { current_org: { org_id: "139457" } },
          }),
        ),
        http.get(`${url}/v1/billing/me/balance`, () =>
          HttpResponse.json({
            code: "ok",
            data: {
              currency: "USD",
              total_balance: "12",
              available_balance: "10",
              frozen_balance: "2",
              lifetime_spent: "3",
            },
          }),
        ),
        http.get(`${url}/v1/orgs/139457/usage/summary`, () =>
          HttpResponse.json({
            code: "ok",
            data: {
              total_cost: "0",
              total_prompt_tokens: 0,
              total_completion_tokens: 0,
            },
          }),
        ),
      )
      const result = await validateAndSaveAccount({
        ...input,
        url,
        options: { ...input.options, deferDataRefresh },
      })
      expect(result.success).toBe(true)
      const saved = await accounts.getAccountById(result.accountId!)
      expect(saved).toMatchObject({
        site_url: url,
        account_info: {
          id: "u-verified",
          username: "verified@example.com",
          access_token: input.accessToken,
        },
      })
      expect(verified).toBe(true)
      if (!deferDataRefresh) {
        expect(saved?.health?.status).toBe("healthy")
        expect(saved?.account_info.balance?.positions).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              id: "available_balance",
              amount: expect.objectContaining({ value: "10" }),
            }),
          ]),
        )
      }
    },
  )

  it.each(["invalid", "identity-mismatch"])(
    "does not persist a credential rejected by verification: %s",
    async (reason) => {
      server.use(
        http.get(`${input.url}/api/user/me`, () =>
          reason === "invalid"
            ? HttpResponse.json(
                { error: { message: "Invalid credential" } },
                { status: 401 },
              )
            : HttpResponse.json({
                user_id: "u-other",
                username: "other@example.com",
              }),
        ),
      )
      const result = await validateAndSaveAccount({
        ...input,
        userId: "u-expected",
      })
      expect(result.success).toBe(false)
      expect(await accounts.getAllAccounts()).toHaveLength(0)
    },
  )

  it("preserves the saved account when a replacement key belongs to another identity", async () => {
    let userId = "u-original"
    server.use(
      http.get(`${input.url}/api/user/me`, () =>
        HttpResponse.json({
          user_id: userId,
          username: `${userId}@example.com`,
        }),
      ),
    )
    const created = await validateAndSaveAccount(input)
    expect(created.success).toBe(true)
    const before = await accounts.getAccountById(created.accountId!)
    userId = "u-other"
    const updated = await validateAndUpdateAccount({
      ...input,
      accountId: created.accountId!,
      userId: "",
      accessToken: "sk-teamo-replacement",
    })
    expect(updated.success).toBe(false)
    expect(
      (await accounts.getAccountById(created.accountId!))?.account_info,
    ).toEqual(before?.account_info)
  })
})
