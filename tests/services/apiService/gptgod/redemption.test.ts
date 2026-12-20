import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { redeemGptGodCode } from "~/services/apiService/gptgod/redemption"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

const origin = "https://gptgod.online"
const userId = "66348"
const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
  baseUrl: origin,
  auth: { authType: AuthTypeEnum.Cookie, userId },
}

const userFacts = (tokens: number) => ({
  uid: Number(userId),
  email: "owner@example.invalid",
  tokens,
  checkin: false,
  checkin_credits: { web: 2000 },
  invite_code: "invite-code",
})

const respond = (data: unknown, msg = "ok") =>
  HttpResponse.json({ code: 0, msg, data })

beforeEach(async () => {
  const boundary = installCookieTransport("EGG_SESS", "gptgod.online")
  const cookie = (await browser.cookies.getAll({}))[0]!
  boundary.cookies.mockResolvedValue([
    { ...cookie, domain: "gptgod.online", name: "EGG_SESS" },
  ])
  server.use(
    http.get(`${origin}/api/user/info`, () => respond(userFacts(10_000))),
  )
})

afterEach(() => vi.restoreAllMocks())

describe("GPT-GOD CDKey redemption", () => {
  it("posts the console's cdkey field and keeps a reported grant", async () => {
    let body: unknown
    server.use(
      http.post(`${origin}/api/user/cdkey/use`, async ({ request }) => {
        body = await request.json()
        return respond({ credits: 2_000 })
      }),
    )

    await expect(redeemGptGodCode(request, "  DROP-CODE  ")).resolves.toEqual({
      creditsGranted: 2_000,
      source: "reported",
      message: undefined,
    })
    expect(body).toEqual({ cdkey: "DROP-CODE" })
  })

  it.each([
    [300, 300],
    [{ amount: 400 }, 400],
    [{ tokens: 12500 }, null],
    [{ credits: 0 }, null],
  ] as const)(
    "only attributes a reported grant from %j",
    async (data, expected) => {
      const info = vi.fn(() => respond(userFacts(10_000)))
      server.use(
        http.get(`${origin}/api/user/info`, info),
        http.post(`${origin}/api/user/cdkey/use`, () => respond(data)),
      )
      await expect(
        redeemGptGodCode(request, "DROP-CODE"),
      ).resolves.toMatchObject({
        creditsGranted: expected,
        source: expected === null ? null : "reported",
      })
      expect(info).toHaveBeenCalledOnce()
    },
  )

  it("surfaces the console's invalid-code message", async () => {
    server.use(
      http.post(`${origin}/api/user/cdkey/use`, () =>
        HttpResponse.json({ code: -16, msg: "无效的cdkey" }, { status: 400 }),
      ),
    )

    await expect(redeemGptGodCode(request, "INVALID")).rejects.toMatchObject({
      message: "无效的cdkey",
      statusCode: 400,
    })
  })

  it("rejects a request without a selected account identity before any request", async () => {
    const info = vi.fn(() => respond(userFacts(10_000)))
    server.use(http.get(`${origin}/api/user/info`, info))

    await expect(
      redeemGptGodCode(
        { ...request, auth: { ...request.auth, userId: undefined } },
        "DROP-CODE",
      ),
    ).rejects.toMatchObject({
      code: API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
    })
    expect(info).not.toHaveBeenCalled()
  })

  it("rejects a different current console identity before posting the code", async () => {
    const redeem = vi.fn(() => respond({ credits: 2_000 }))
    server.use(
      http.get(`${origin}/api/user/info`, () =>
        respond({ ...userFacts(10_000), uid: 99_999 }),
      ),
      http.post(`${origin}/api/user/cdkey/use`, redeem),
    )

    await expect(redeemGptGodCode(request, "DROP-CODE")).rejects.toMatchObject({
      code: API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
    })
    expect(redeem).not.toHaveBeenCalled()
  })

  it("does not post when the identity read fails", async () => {
    const redeem = vi.fn(() => respond({ credits: 2_000 }))
    server.use(
      http.get(`${origin}/api/user/info`, () =>
        HttpResponse.json({ code: -4, msg: "尚未登陆" }, { status: 401 }),
      ),
      http.post(`${origin}/api/user/cdkey/use`, redeem),
    )

    await expect(redeemGptGodCode(request, "DROP-CODE")).rejects.toMatchObject({
      code: API_ERROR_CODES.HTTP_401,
    })
    expect(redeem).not.toHaveBeenCalled()
  })

  it("rejects an empty code before any request", async () => {
    const info = vi.fn(() => respond(userFacts(10_000)))
    server.use(http.get(`${origin}/api/user/info`, info))

    await expect(redeemGptGodCode(request, "   ")).rejects.toMatchObject({
      code: API_ERROR_CODES.BUSINESS_ERROR,
    })
    expect(info).not.toHaveBeenCalled()
  })
})
