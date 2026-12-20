import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  buildAccountKeyResourceRuntimeKeyFromFacts,
  getAccountRuntimeKeyLocator,
  isAccountRuntimeKeyCompatibleWithModel,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { resolveDisplayAccountRuntimeKeySecret } from "~/services/accounts/utils/apiServiceRequest"
import { GPTGOD_KEY_FIELD_IDS as field } from "~/services/apiAdapters/gptgod/keyResourceEditor"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { apiCredentialProfileLinks } from "~/services/apiCredentialProfiles/links"
import { fetchGptGodUserFacts } from "~/services/apiService/gptgod"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"

const origin = "https://gptgod.online"
const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
  baseUrl: origin,
  accountId: "review-saved-a",
  auth: { authType: AuthTypeEnum.Cookie, userId: "100" },
}
const respond = (data: unknown) =>
  HttpResponse.json({ code: 0, msg: "ok", data })
const baseKey = {
  id: 901,
  title: "review fixture",
  secret: "sk-review-fixture-only",
  tokens: null,
  models: "",
  is_admin: 0,
  group_code: "default",
  create_time: "2026-11-27 12:00:00",
  ip_whitelist: "",
}
const userFacts = {
  uid: 100,
  email: "a@example.invalid",
  tokens: 10000,
  checkin: false,
}
const session = () =>
  getSiteTypeCapabilities(
    SITE_TYPES.GPTGOD,
  ).account!.keyResourceManagement!.open({
    account: { id: "review-saved-a", siteType: SITE_TYPES.GPTGOD },
    request,
  })
beforeEach(async () => {
  const boundary = installCookieTransport("EGG_SESS", "gptgod.online")
  const cookie = (await browser.cookies.getAll({}))[0]!
  boundary.cookies.mockResolvedValue([
    { ...cookie, domain: "gptgod.online", name: "EGG_SESS" },
  ])
  server.use(
    http.get(`${origin}/api/user/groups`, () =>
      respond([
        {
          code: "default",
          name: "Default",
          is_default: 1,
          model_count: 1,
          models: ["*"],
        },
      ]),
    ),
  )
})
afterEach(() => vi.restoreAllMocks())

it("rejects key inventory from browser account B when saved account is A", async () => {
  const identityRead = vi.fn(() =>
    respond({
      uid: 200,
      email: "b@example.invalid",
      tokens: 10000,
      checkin: false,
    }),
  )
  server.use(
    http.get(`${origin}/api/user/info`, identityRead),
    http.post(`${origin}/api/user/api/list`, () =>
      respond({ rows: [baseKey], total: 1 }),
    ),
  )
  const collection = await (await session()).openCollection("account")
  await expect(collection.list()).rejects.toThrow()
})

it.each(["create", "update", "delete"] as const)(
  "does not dispatch %s when the session no longer matches the saved account",
  async (operation) => {
    let uid = 100
    const mutation = vi.fn(() =>
      respond({ id: 902, secret: "sk-created-value" }),
    )
    server.use(
      http.get(`${origin}/api/user/info`, () => respond({ ...userFacts, uid })),
      http.post(`${origin}/api/user/api/list`, () =>
        respond({ rows: [baseKey], total: 1 }),
      ),
      http.post(`${origin}/api/user/api/create`, mutation),
      http.post(`${origin}/api/user/api/update`, mutation),
      http.delete(`${origin}/api/user/api/delete`, mutation),
    )
    const keySession = await session()
    const collection = await keySession.openCollection("account")
    const row = (await collection.list()).items[0]!
    const editor =
      operation === "create"
        ? await keySession.openCreateEditor("account")
        : operation === "update"
          ? await collection.openEditEditor(row.ref, undefined, {
              snapshot: row,
            })
          : undefined
    uid = 200

    const result = editor
      ? editor.submit({ ...editor.initialValues, [field.Name]: "changed" })
      : collection.delete(row.ref)
    await expect(result).rejects.toMatchObject({
      failure: { message: "GPT-GOD account identity mismatch" },
      ...(editor ? { mutationCertainty: "not-applied" } : {}),
    })
    expect(mutation).not.toHaveBeenCalled()
  },
)

it("keeps creation on its verified Cookie when browser login switches mid-operation", async () => {
  server.use(http.get(`${origin}/api/user/info`, () => respond(userFacts)))
  const editor = await (await session()).openCreateEditor("account")
  const cookie = (await browser.cookies.getAll({}))[0]!
  const create = vi.fn(({ request: incoming }: { request: Request }) => {
    expect(incoming.headers.get("cookie")).toBe("EGG_SESS=browser-account")
    return respond({ id: 902, secret: "sk-original-account-created" })
  })
  server.use(
    http.get(`${origin}/api/user/info`, ({ request: incoming }) => {
      const isOriginalAccount =
        incoming.headers.get("cookie") === "EGG_SESS=browser-account"
      vi.mocked(browser.cookies.getAll).mockResolvedValue([
        { ...cookie, value: "other-account" },
      ])
      return respond({ ...userFacts, uid: isOriginalAccount ? 100 : 200 })
    }),
    http.post(`${origin}/api/user/api/create`, create),
  )

  const created = await editor.submit({
    ...editor.initialValues,
    [field.Name]: "created",
  })
  expect(created.createdSecret?.secret).toBe("sk-original-account-created")
  expect(create).toHaveBeenCalledOnce()
  const nextCollection = await (await session()).openCollection("account")
  await expect(nextCollection.list()).rejects.toMatchObject({
    failure: { message: "GPT-GOD account identity mismatch" },
  })
})

it.each([undefined, "", "sk-masked…hint"])(
  "keeps creation uncertain and prevents replay when secret %s is unusable",
  async (secret) => {
    const create = vi.fn(() => respond({ id: 902, secret }))
    server.use(
      http.get(`${origin}/api/user/info`, () => respond(userFacts)),
      http.post(`${origin}/api/user/api/create`, create),
    )
    const editor = await (await session()).openCreateEditor("account")
    const values = { ...editor.initialValues, [field.Name]: "created" }
    await expect(editor.submit(values)).rejects.toMatchObject({
      failure: { code: "mutation_state_uncertain" },
    })
    await expect(editor.submit(values)).rejects.toThrow()
    expect(create).toHaveBeenCalledOnce()
  },
)

it("accepts a successful multiline IP update after upstream comma normalization", async () => {
  let persisted = { ...baseKey }
  server.use(
    http.get(`${origin}/api/user/info`, () =>
      respond({
        uid: 100,
        email: "a@example.invalid",
        tokens: 10000,
        checkin: false,
      }),
    ),
    http.post(`${origin}/api/user/api/list`, () =>
      respond({ rows: [persisted], total: 1 }),
    ),
    http.post(
      `${origin}/api/user/api/update`,
      async ({ request: incoming }) => {
        const body = (await incoming.json()) as Record<string, unknown>
        persisted = {
          ...persisted,
          ip_whitelist: String(body.ip_whitelist)
            .split(/[,;\s]+/)
            .filter(Boolean)
            .join(","),
        }
        return respond(undefined)
      },
    ),
  )
  const collection = await (await session()).openCollection("account")
  const row = (await collection.list()).items[0]!
  const editor = await collection.openEditEditor(row.ref, undefined, {
    snapshot: row,
  })
  await editor.submit({
    ...editor.initialValues,
    [field.IpWhitelist]: "192.0.2.1\n198.51.100.7",
  })
  expect(persisted.ip_whitelist).toBe("192.0.2.1,198.51.100.7")
})

it("classifies the known anonymous 200 response as expired authentication", async () => {
  server.use(
    http.get(`${origin}/api/user/info`, () =>
      respond({
        activity_config: {},
        feature: {},
        models: [],
        settings: {},
        suggest_models: [],
      }),
    ),
  )
  await expect(fetchGptGodUserFacts(request)).rejects.toMatchObject({
    code: "HTTP_401",
  })
})

it("lists metadata-only keys without publishing a hint as a runtime secret", async () => {
  server.use(
    http.get(`${origin}/api/user/info`, () =>
      respond({
        uid: 100,
        email: "a@example.invalid",
        tokens: 10000,
        checkin: false,
      }),
    ),
    http.post(`${origin}/api/user/api/list`, () =>
      respond({
        rows: [{ ...baseKey, secret: undefined, secret_hint: "sk-ab…yz" }],
        total: 1,
      }),
    ),
  )
  const capability = getSiteTypeCapabilities(SITE_TYPES.GPTGOD).account!
    .keyResourceManagement!
  expect(capability.inventorySecretAvailability).toBe("create-response-only")
  const collection = await (await session()).openCollection("account")
  const row = (await collection.list()).items[0]!
  expect(row.runtimeSecret).toBeUndefined()
  expect(row.maskedLabel).toBe("sk-ab…yz")
  expect(row.actions).toMatchObject({ canUpdate: true, canDelete: true })
})

it("stops using a locally associated GPTGod key after the website rotates it under the same ID", async () => {
  const account = buildDisplaySiteData({
    id: request.accountId,
    siteType: SITE_TYPES.GPTGOD,
    baseUrl: origin,
    authType: AuthTypeEnum.Cookie,
    userId: request.auth.userId,
  })
  let hint = "sk-demo...end1"
  server.use(
    http.get(`${origin}/api/user/info`, () => respond(userFacts)),
    http.post(`${origin}/api/user/api/list`, () =>
      respond({
        rows: [{ ...baseKey, secret: undefined, secret_hint: hint }],
        total: 1,
      }),
    ),
  )
  const collection = await (await session()).openCollection("account")
  const readKey = async () =>
    buildAccountKeyResourceRuntimeKeyFromFacts(
      account,
      (await collection.list()).items[0]!,
    )
  const original = await readKey()
  const locator = getAccountRuntimeKeyLocator(original)
  const profile = {
    name: "Synthetic GPTGod key",
    apiType: "openai-compatible" as const,
    baseUrl: "https://api.gptgod.online/v1",
    apiKey: "sk-demo-fixture-end1",
  }
  const previous = await apiCredentialProfileLinks.capture({
    profile,
    locator,
    linkedBy: "creation-response",
  })
  await expect(
    resolveDisplayAccountRuntimeKeySecret(account, original),
  ).resolves.toMatchObject({
    secret: profile.apiKey,
  })

  hint = "Opaque inventory label"
  await expect(
    resolveDisplayAccountRuntimeKeySecret(account, await readKey()),
  ).resolves.toMatchObject({ secret: profile.apiKey })

  hint = "sk-demo...end2"
  const rotated = await readKey()
  expect(getAccountRuntimeKeyLocator(rotated)).toEqual(locator)
  const usingOldSecret = await resolveDisplayAccountRuntimeKeySecret(
    account,
    rotated,
  ).then(
    () => "resolved",
    (error: { reason?: string }) => error.reason,
  )
  expect(usingOldSecret).toBe("needs-confirmation")

  const replacement = await apiCredentialProfileLinks.capture({
    profile: { ...profile, apiKey: "sk-demo-fixture-end2" },
    linkedBy: "creation-response",
  })
  const [link] = await apiCredentialProfileLinks.listForProfile(
    previous.profile.id,
  )
  await apiCredentialProfileLinks.relink({
    id: link!.id,
    profileId: replacement.profile.id,
    locator,
    linkedBy: "user",
  })
  await expect(
    resolveDisplayAccountRuntimeKeySecret(account, rotated),
  ).resolves.toMatchObject({
    secret: replacement.profile.apiKey,
  })
})

it("keeps native model and group restrictions in runtime key selection", async () => {
  server.use(
    http.get(`${origin}/api/user/info`, () => respond(userFacts)),
    http.post(`${origin}/api/user/api/list`, () =>
      respond({
        rows: [
          {
            ...baseKey,
            state: "active",
            models: "gpt-allowed|gpt-also-allowed",
            group_code: "codex",
          },
          { ...baseKey, id: 902, state: "active", group_code: "" },
        ],
        total: 2,
      }),
    ),
  )
  const collection = await (await session()).openCollection("account")
  const [restricted, unrestricted] = (await collection.list()).items
  expect(restricted!.runtimeKey?.modelAccess).toEqual({
    groups: ["codex"],
    allowedModelIds: ["gpt-allowed", "gpt-also-allowed"],
    suggestedModelIds: [],
  })
  expect(unrestricted!.runtimeKey?.modelAccess).toEqual({
    groups: null,
    allowedModelIds: null,
    suggestedModelIds: [],
  })
  const runtimeKey = buildAccountKeyResourceRuntimeKeyFromFacts(
    {
      id: "review-saved-a",
      siteType: SITE_TYPES.GPTGOD,
      baseUrl: origin,
      authType: AuthTypeEnum.Cookie,
      userId: "100",
      token: "",
    },
    restricted!,
  )
  expect(
    isAccountRuntimeKeyCompatibleWithModel(runtimeKey, {
      id: "gpt-allowed",
      enableGroups: ["codex"],
    }),
  ).toBe(true)
  expect(
    isAccountRuntimeKeyCompatibleWithModel(runtimeKey, {
      id: "gpt-disallowed",
      enableGroups: ["codex"],
    }),
  ).toBe(false)
  expect(
    isAccountRuntimeKeyCompatibleWithModel(runtimeKey, {
      id: "gpt-allowed",
      enableGroups: ["default"],
    }),
  ).toBe(false)
})

it("retains the create-response secret even when the following inventory is unavailable", async () => {
  server.use(
    http.get(`${origin}/api/user/info`, () =>
      respond({
        uid: 100,
        email: "a@example.invalid",
        tokens: 10000,
        checkin: false,
      }),
    ),
    http.post(`${origin}/api/user/api/list`, () => HttpResponse.error()),
    http.post(`${origin}/api/user/api/create`, () =>
      respond({ id: 902, secret: "sk-one-time-only-value" }),
    ),
  )
  const editor = await (await session()).openCreateEditor("account")
  const result = await editor.submit({
    ...editor.initialValues,
    [field.Name]: "created",
  })
  expect(result.createdSecret).toMatchObject({
    secret: "sk-one-time-only-value",
    secretAvailability: "create-response-only",
    correlation: { ref: { resourceId: "902", accountId: "review-saved-a" } },
    credential: { baseUrl: "https://api.gptgod.online" },
  })
})

it.each([
  { models: ["one-model"] },
  { ip_whitelist: ["192.0.2.1"] },
  { is_admin: "1" },
  { tokens: -1 },
  { group_code: null },
  { title: undefined },
])(
  "rejects malformed writable key metadata before an edit can clear restrictions: %j",
  async (malformed) => {
    server.use(
      http.get(`${origin}/api/user/info`, () =>
        respond({
          uid: 100,
          email: "a@example.invalid",
          tokens: 10000,
          checkin: false,
        }),
      ),
      http.post(`${origin}/api/user/api/list`, () =>
        respond({ rows: [{ ...baseKey, ...malformed }], total: 1 }),
      ),
    )
    const collection = await (await session()).openCollection("account")
    await expect(collection.list()).rejects.toThrow()
  },
)

it.each([undefined, "902", 0, -1])(
  "retains a usable create secret without attributing malformed resource ID %s",
  async (id) => {
    server.use(
      http.get(`${origin}/api/user/info`, () =>
        respond({
          uid: 100,
          email: "a@example.invalid",
          tokens: 10000,
          checkin: false,
        }),
      ),
      http.post(`${origin}/api/user/api/create`, () =>
        respond({ id, secret: "sk-one-time-unattributed" }),
      ),
    )
    const editor = await (await session()).openCreateEditor("account")
    const result = await editor.submit({
      ...editor.initialValues,
      [field.Name]: "created",
    })
    expect(result.facts).toBeNull()
    expect(result.createdSecret).toMatchObject({
      secret: "sk-one-time-unattributed",
      correlation: { kind: "account-create", accountId: "review-saved-a" },
    })
  },
)

it.each([
  ["active", 0, "enabled"],
  ["disabled", null, "disabled"],
  ["expired", 1000, "expired"],
  ["future-state", null, "unknown"],
  [undefined, null, "unknown"],
])(
  "uses native state %s independently of remaining credits %s",
  async (state, tokens, status) => {
    server.use(
      http.get(`${origin}/api/user/info`, () =>
        respond({
          uid: 100,
          email: "a@example.invalid",
          tokens: 10000,
          checkin: false,
        }),
      ),
      http.post(`${origin}/api/user/api/list`, () =>
        respond({ rows: [{ ...baseKey, state, tokens }], total: 1 }),
      ),
    )
    const collection = await (await session()).openCollection("account")
    expect((await collection.list()).items[0]!.status).toBe(status)
  },
)

it.each([
  ["complete", { rows: [], total: 0 }, "not_found"],
  ["truncated", { rows: [], total: 2 }, "unavailable"],
  ["unreported total", { rows: [] }, "unavailable"],
  ["repeated page", { rows: [baseKey], total: 2 }, "unavailable"],
  ["missing inventory endpoint", null, "unavailable"],
] as const)(
  "only confirms deletion on complete inventory (%s)",
  async (_, page, code) => {
    server.use(
      http.get(`${origin}/api/user/info`, () => respond(userFacts)),
      http.post(`${origin}/api/user/api/list`, () =>
        page
          ? respond(page)
          : HttpResponse.json(
              { code: -1, msg: "missing endpoint" },
              { status: 404 },
            ),
      ),
    )
    const collection = await (await session()).openCollection("account")
    const ref = {
      accountId: "review-saved-a",
      siteType: SITE_TYPES.GPTGOD,
      scopeKey: "account",
      resourceId: "902",
    }
    await expect(collection.get(ref)).rejects.toMatchObject({
      failure: { code },
    })
    await expect(collection.openEditEditor(ref)).rejects.toMatchObject({
      failure: { code },
    })
  },
)

it("does not treat a shrinking inventory as proof of a deletion", async () => {
  const list = vi
    .fn()
    .mockReturnValueOnce(respond({ rows: [baseKey], total: 2 }))
    .mockReturnValueOnce(respond({ rows: [], total: 1 }))
  server.use(
    http.get(origin + "/api/user/info", () => respond(userFacts)),
    http.post(origin + "/api/user/api/list", list),
  )
  const collection = await (await session()).openCollection("account")
  await expect(
    collection.get({
      accountId: "review-saved-a",
      siteType: SITE_TYPES.GPTGOD,
      scopeKey: "account",
      resourceId: "902",
    }),
  ).rejects.toMatchObject({ failure: { code: "unavailable" } })
  expect(list).toHaveBeenCalledTimes(2)
})

it.each([
  ["already present", [901, 902], "present"],
  ["skipped key reappears", [901, 903, 902, 903], "present"],
  ["different keys, unchanged total", [901, 903, 903, 904], "unavailable"],
  ["incomplete recheck", [901, 903, 901, 901], "unavailable"],
  ["stable absence", [901, 903, 901, 903], "not_found"],
] as const)(
  "rechecks multi-page key absence (%s)",
  async (_, scans, result) => {
    // Removing 901 and adding 903 between pages can skip 902 without changing total.
    const ids = [...scans]
    const pages: number[] = []
    server.use(
      http.get(origin + "/api/user/info", () => respond(userFacts)),
      http.post(origin + "/api/user/api/list", async ({ request }) => {
        const { current } = (await request.json()) as { current: number }
        pages.push(current)
        return respond({ rows: [{ ...baseKey, id: ids.shift() }], total: 2 })
      }),
    )
    const collection = await (await session()).openCollection("account")
    const ref = {
      accountId: "review-saved-a",
      siteType: SITE_TYPES.GPTGOD,
      scopeKey: "account",
      resourceId: "902",
    }
    const read = collection.get(ref)
    if (result === "present") await expect(read).resolves.toMatchObject({ ref })
    else await expect(read).rejects.toMatchObject({ failure: { code: result } })
    expect(pages).toEqual(scans.length === 2 ? [0, 1] : [0, 1, 0, 1])
  },
)
