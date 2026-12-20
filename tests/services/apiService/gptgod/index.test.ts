import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  fetchAccountData,
  fetchInviteLink,
  fetchUserInfo,
} from "~/services/apiService/gptgod"
import { fetchGptGodGatewayAccount } from "~/services/apiService/gptgod/gatewayAccount"
import {
  fetchGptGodGroups,
  fetchGptGodKeys,
  fetchGptGodModelIds,
} from "~/services/apiService/gptgod/keys"
import {
  readGptGod,
  withGptGodSession,
} from "~/services/apiService/gptgod/transport"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

const origin = "https://gptgod.online"
const userId = "66348"
const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
  baseUrl: origin,
  auth: { authType: AuthTypeEnum.Cookie, userId },
}

/** The authenticated subset; the deployment also returns public fields. */
const userFacts = {
  uid: 66348,
  email: "owner@example.invalid",
  tokens: 10000,
  checkin: false,
  checkin_credits: { web: 2000, god_agent: 5000 },
  invite_code: "invite-code",
  feature: { recharge_enabled: true },
}

const respond = (data: unknown) =>
  HttpResponse.json({ code: 0, msg: "ok", data })

beforeEach(async () => {
  const boundary = installCookieTransport("EGG_SESS", "gptgod.online")
  const cookie = (await browser.cookies.getAll({}))[0]!
  boundary.cookies.mockResolvedValue([
    { ...cookie, domain: "gptgod.online", name: "EGG_SESS" },
  ])
  server.use(http.get(`${origin}/api/user/info`, () => respond(userFacts)))
})

afterEach(() => vi.restoreAllMocks())

describe("GPT-GOD console identity", () => {
  it("reads the authenticated account from the lite user info route", async () => {
    await expect(fetchUserInfo(request)).resolves.toEqual({
      id: userId,
      username: "owner@example.invalid",
      access_token: null,
    })
  })

  it("rejects the public subset the deployment serves without a session", async () => {
    // An unauthenticated request still answers 200; only `uid`/`email` prove a login.
    server.use(
      http.get(`${origin}/api/user/info`, () =>
        respond({ feature: { recharge_enabled: true }, settings: {} }),
      ),
    )
    await expect(fetchUserInfo(request)).rejects.toMatchObject({
      code: API_ERROR_CODES.HTTP_401,
      statusCode: 401,
    })
  })

  it("reports a saved-account identity mismatch instead of adopting the live account", async () => {
    await expect(
      fetchUserInfo({
        ...request,
        auth: { ...request.auth, userId: "99999" },
      }),
    ).rejects.toMatchObject({
      code: API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
    })
  })

  it("maps the console's unauthenticated envelope to HTTP 401", async () => {
    server.use(
      http.get(`${origin}/api/user/info`, () =>
        HttpResponse.json({ code: -4, msg: "尚未登陆" }),
      ),
    )
    await expect(fetchUserInfo(request)).rejects.toMatchObject({
      code: API_ERROR_CODES.HTTP_401,
      statusCode: 401,
    })
  })
})

describe("GPT-GOD account balance", () => {
  it("reports credits as a native asset instead of a monetary balance", async () => {
    const data = await fetchAccountData({
      ...request,
      checkIn: buildCheckInConfig(),
    })
    expect(data.quota).toBeUndefined()
    expect(data.nativeBalance).toBeUndefined()
    expect(data.balance).toMatchObject({
      coverage: "complete",
      positions: [
        {
          role: "available",
          asset: {
            kind: "quota",
            id: "https://gptgod.online/credits",
            displayLabel: "credits",
          },
          amount: {
            status: "known",
            value: "10000",
            source: { adapter: "gptgod", kind: "reported" },
          },
        },
      ],
    })
    expect(data.todayStatsAvailability).toMatchObject({
      consumption: { status: "unavailable" },
      income: { status: "unavailable" },
    })
  })

  it("refuses to report a missing credit balance as zero", async () => {
    server.use(
      http.get(`${origin}/api/user/info`, () =>
        respond({ ...userFacts, tokens: undefined }),
      ),
    )
    await expect(
      fetchAccountData({ ...request, checkIn: buildCheckInConfig() }),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
  })
})

describe("GPT-GOD invite link", () => {
  it("builds the register link from the account's own invite code", async () => {
    await expect(fetchInviteLink(request)).resolves.toBe(
      "https://gptgod.online/register/invite-code",
    )
  })

  it("fails instead of inventing a link when the code is absent", async () => {
    server.use(
      http.get(`${origin}/api/user/info`, () =>
        respond({ ...userFacts, invite_code: "" }),
      ),
    )
    await expect(fetchInviteLink(request)).rejects.toMatchObject({
      code: API_ERROR_CODES.JSON_PARSE_ERROR,
    })
  })
})

describe("GPT-GOD key inventory", () => {
  const key = {
    id: 29735,
    uid: 66348,
    title: "probe",
    secret: "sk-sample-secret-value",
    tokens: null,
    models: "",
    is_admin: 0,
    group_code: "default",
    create_time: "2026-10-28 20:25:29",
    ip_whitelist: "",
  }

  it("follows pages until the reported total is covered", async () => {
    const pages: number[] = []
    server.use(
      http.post(
        `${origin}/api/user/api/list`,
        async ({ request: httpRequest }) => {
          const body = (await httpRequest.json()) as { current: number }
          pages.push(body.current)
          return respond({
            rows:
              body.current === 0 ? [key] : [{ ...key, id: 29736, title: "b" }],
            total: 2,
          })
        },
      ),
    )
    const keys = await fetchGptGodKeys(request)
    expect(pages).toEqual([0, 1])
    expect(keys.map((entry) => entry.id)).toEqual([29735, 29736])
  })

  it("accepts metadata-only rows without a plaintext secret", async () => {
    server.use(
      http.post(`${origin}/api/user/api/list`, () =>
        respond({ rows: [{ ...key, secret: "" }], total: 1 }),
      ),
    )
    const rows = await fetchGptGodKeys(request)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.secret).toBeUndefined()
  })

  it("keeps the console's own group model scope", async () => {
    server.use(
      http.get(`${origin}/api/user/groups`, () =>
        respond([
          {
            code: "default",
            name: "默认分组",
            is_default: 1,
            model_count: 235,
            models: ["*"],
          },
          {
            code: "codex",
            name: "codex",
            is_default: 0,
            model_count: 2,
            models: ["gpt-sample", "gpt-other"],
          },
        ]),
      ),
    )
    await expect(fetchGptGodGroups(request)).resolves.toEqual([
      {
        code: "default",
        name: "默认分组",
        isDefault: true,
        modelCount: 235,
        models: ["*"],
      },
      {
        code: "codex",
        name: "codex",
        isDefault: false,
        modelCount: 2,
        models: ["gpt-sample", "gpt-other"],
      },
    ])
  })
})

it.each([
  null,
  { code: 0, data: null },
  { code: 0, data: { uid: 1 } },
  { code: 0, data: { ...userFacts, checkin: null } },
])("rejects an incomplete identity envelope %#", async (body) => {
  server.use(http.get(origin + "/api/user/info", () => HttpResponse.json(body)))
  await expect(fetchUserInfo(request)).rejects.toMatchObject({
    code: API_ERROR_CODES.JSON_PARSE_ERROR,
  })
})
it.each([
  [-4, API_ERROR_CODES.HTTP_401],
  [-7, API_ERROR_CODES.BUSINESS_ERROR],
] as const)(
  "maps console status %i even without an HTTP rejection",
  async (code, expected) => {
    server.use(
      http.get(origin + "/api/user/info", () => HttpResponse.json({ code })),
    )
    await expect(fetchUserInfo(request)).rejects.toMatchObject({
      code: expected,
    })
  },
)
it("coalesces only stable identity reads inside a captured session", async () => {
  const info = vi.fn(() => respond(userFacts))
  server.use(http.get(origin + "/api/user/info", info))
  const endpoint = "/api/user/info"
  await withGptGodSession(request, async (scoped) => {
    const reads = await Promise.all([
      readGptGod(scoped, endpoint),
      readGptGod(scoped, endpoint),
    ])
    expect(reads).toEqual([userFacts, userFacts])
    expect(info).toHaveBeenCalledOnce()
  })
  await readGptGod(request, endpoint)
  expect(info).toHaveBeenCalledTimes(2)
})
it.each([null, [null], [{ code: " " }], [1]])(
  "rejects malformed key groups %#",
  async (data) => {
    server.use(http.get(origin + "/api/user/groups", () => respond(data)))
    await expect(fetchGptGodGroups(request)).rejects.toThrow()
  },
)
it("falls back to a group code for sparse metadata and skips blank models", async () => {
  server.use(
    http.get(origin + "/api/user/groups", () => respond([{ code: "simple" }])),
    http.get(origin + "/api/user/models", () =>
      respond([{ model: " " }, { model: "work" }]),
    ),
  )
  await expect(fetchGptGodGroups(request)).resolves.toMatchObject([
    { name: "simple", models: [], modelCount: 0 },
  ])
  await expect(fetchGptGodModelIds(request)).resolves.toEqual(["work"])
})
it.each([null, [null]])(
  "rejects malformed key model inventories %#",
  async (data) => {
    server.use(http.get(origin + "/api/user/models", () => respond(data)))
    await expect(fetchGptGodModelIds(request)).rejects.toThrow()
  },
)
it.each([
  null,
  { rows: [null] },
  { rows: [{ id: 0 }] },
  { rows: [{ id: 0.5 }] },
  { rows: [{ id: "42" }] },
])("rejects malformed key pages %#", async (data) => {
  server.use(http.post(origin + "/api/user/api/list", () => respond(data)))
  await expect(fetchGptGodKeys(request)).rejects.toThrow()
})
it("keeps unverified or malformed backup reads out of the saved balance", async () => {
  const gateway = vi
    .fn()
    .mockReturnValueOnce(HttpResponse.json({}, { status: 403 }))
    .mockReturnValueOnce(HttpResponse.json(null))
    .mockReturnValueOnce(respond({ ...userFacts, tokens: -1 }))
    .mockReturnValueOnce(respond({ ...userFacts, invite_code: null }))
  server.use(http.get("https://api.gptgod.online/v1/mine", gateway))
  const load = (id = userId) => fetchGptGodGatewayAccount("sk-test", id)
  await expect(load(" ")).rejects.toMatchObject({
    code: API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
  })
  expect(gateway).not.toHaveBeenCalled()
  await expect(load()).rejects.toMatchObject({ statusCode: 403 })
  await expect(load()).rejects.toMatchObject({
    code: API_ERROR_CODES.JSON_PARSE_ERROR,
  })
  await expect(load()).rejects.toMatchObject({
    code: API_ERROR_CODES.JSON_PARSE_ERROR,
  })
  await expect(load()).resolves.toEqual({
    credits: userFacts.tokens,
    inviteCode: "",
  })
})
