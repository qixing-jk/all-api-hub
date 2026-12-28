// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  actOnAddJob,
  readAddJobs,
} from "~/services/accounts/accountKeyAutoProvisioning/addJobs"
import { resumeAddJobs } from "~/services/accounts/accountKeyAutoProvisioning/runAddJobs"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { APIONE_KEY_FIELD_IDS as ids } from "~/services/apiAdapters/apione/keyResourceFields"
import {
  ACCOUNT_KEY_DISPLAY_FACT_KINDS as facts,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as failures,
  ACCOUNT_KEY_RESOURCE_STATUSES as statuses,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { hasAssociatedProfileKeyMismatch } from "~/services/apiCredentialProfiles/accountImport/accountRuntimeKeyEvidence"
import { apiCredentialProfilesStorage } from "~/services/apiCredentialProfiles/storage/profiles"
import { listKeys } from "~/services/apiService/apione/keys"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import {
  ADD_JOB_ACTIONS,
  ADD_JOB_STATUSES,
  ACCOUNT_KEY_AUTO_PROVISION_MODES as modes,
} from "~/types/accountKeyAutoProvisioning"
import * as scripting from "~/utils/browser/scripting"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const request = {
  baseUrl: "https://apione.ai",
  accountId: "a",
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  auth: { authType: AuthTypeEnum.Cookie, userId: "alice@example.org" },
}
const cap = getSiteTypeCapabilities(SITE_TYPES.APIONE)
const open = (
  beforeMutationDispatch?: () => Promise<void>,
  abortSignal?: AbortSignal,
) =>
  cap.account!.keyResourceManagement!.open({
    account: { id: "a", siteType: SITE_TYPES.APIONE },
    request: { ...request, beforeMutationDispatch, abortSignal },
  })
const row = {
  id: 17,
  name: "sample",
  enabled: true,
  prefix: "sk-example",
  last4: "abcd",
  modelAccessMode: "all",
  allowedModels: [],
  scopes: ["inference:execute", "models:read"],
  pricingGroupId: 4,
  inactiveExpirySeconds: 864000,
  expiresAt: null,
  createdAt: "2026-12-21T00:00:00Z",
}
let writeResponse: (() => Response) | undefined
let listed: Record<string, unknown> = {}
let emptyInventory = false
const writes: RequestInit[] = []
let email = request.auth.userId
beforeEach(() => {
  emptyInventory = false
  listed = {}
  writes.length = 0
  writeResponse = undefined
  email = request.auth.userId
  vi.spyOn(browser.tabs, "create").mockResolvedValue({
    id: 35,
  } as browser.tabs.Tab)
  vi.spyOn(browser.tabs, "get").mockResolvedValue({
    url: request.baseUrl + "/zh/app/billing",
    status: "complete",
  } as browser.tabs.Tab)
  vi.spyOn(browser.tabs, "remove").mockResolvedValue(undefined)
  vi.spyOn(scripting, "executeIsolatedFunction").mockImplementation(
    async (_tab, func, args) => {
      // Chromium can omit null-valued properties in executeScript arguments.
      const injected = JSON.stringify(args, (_key, value) => value ?? undefined)
      return func(...JSON.parse(injected))
    },
  )
  vi.stubGlobal("location", new URL("/zh/app/billing", request.baseUrl))
  localStorage.setItem("apione.memberAccessToken", "test")
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = new URL(url, request.baseUrl).pathname.replace(
        "/maxx-api",
        "",
      )
      const send = (data: unknown) => Response.json({ data })
      if (path === "/auth/session") return send({ user: { email, id: 9 } })
      if (path === "/pricing-groups")
        return send({
          items: [
            { id: 3, name: "Full" },
            { id: 4, name: "Standard" },
          ],
          keyDefaultId: 3,
          apiDefaultId: 4,
        })
      if (path === "/square/models")
        return send({ items: [{ id: "chat", groups: [{ groupId: 4 }] }] })
      if (path === "/referral")
        return send({ summary: { link: "?ref=example" } })
      if (path === "/announcements")
        return send({
          items: [
            {
              id: 3,
              title: "Update",
              body: "Release",
              createdAt: "2026-12-21T00:00:00Z",
            },
          ],
        })
      if (init.method && init.method !== "GET") {
        writes.push(init)
        if (writeResponse) return writeResponse()
        return send({
          apiKey: { ...row, ...JSON.parse(String(init.body ?? "{}")) },
          secret: "sk-example-long-disposable-key",
        })
      }
      if (path === "/api-keys")
        return send({ items: emptyInventory ? [] : [{ ...row, ...listed }] })
      throw new Error(path)
    }),
  )
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

it.each(["test_example", "test_example..."])(
  "compares the visible APIONE key edges for prefix %s",
  async (prefix) => {
    listed = { prefix }
    const keys = await (await open()).openCollection("account")
    const item = (await keys.list()).items[0]!
    const locator = { source: "account_key_resource", ref: item.ref } as const
    const differs = (key: string) =>
      hasAssociatedProfileKeyMismatch(locator, item, key)

    expect(item.maskedLabel).toBe(`${prefix}••••abcd`)
    expect(differs("test_example_hidden_abcd")).toBe(false)
    expect(differs("test_changed_hidden_abcd")).toBe(true)
    expect(differs("test_example_hidden_wxyz")).toBe(true)
  },
)

it.each(["all", "allowlist"])(
  "keeps APIONE %s access separate from suggested verification targets",
  async (modelAccessMode) => {
    listed = { modelAccessMode, allowedModels: ["other-model"] }
    const keys = await (await open()).openCollection("account")
    const item = (await keys.list()).items[0]!
    expect(item.runtimeKey?.modelAccess).toMatchObject({
      allowedModelIds: modelAccessMode === "allowlist" ? ["other-model"] : null,
      suggestedModelIds: [],
    })
  },
)

it("lists masks, hands off the creation secret and only patches changed fields before deletion", async () => {
  const session = await open()
  const collection = await session.openCollection("account")
  const item = (await collection.list()).items[0]!
  expect(item.maskedLabel).toContain("abcd")
  expect(item.runtimeSecret).toBeUndefined()
  const create = await session.openCreateEditor("account")
  expect(create.initialValues[ids.Group]).toBe("4")
  const created = await create.submit({
    ...create.initialValues,
    [ids.Name]: "sample",
    [ids.Models]: ["chat"],
  })
  expect(created.createdSecret?.credential.accountName).toBe("APIONE")
  expect(created.createdSecret?.secret).toBe("sk-example-long-disposable-key")
  expect(JSON.parse(String(writes[0]?.body))).toMatchObject({
    organizationId: 0,
    pricingGroupId: 4,
    allowedModels: ["chat"],
    modelAccessMode: "allowlist",
  })
  const edit = await collection.openEditEditor(item.ref)
  await edit.submit({
    ...edit.initialValues,
    [ids.Name]: "changed",
    [ids.Enabled]: false,
  })
  expect(JSON.parse(String(writes[1]?.body))).toEqual({
    name: "changed",
    enabled: false,
  })
  await collection.delete(item.ref)
  expect(writes.map((x) => x.method)).toEqual(["POST", "PATCH", "DELETE"])
})
/** Queue an opted-in APIONE account against the test console. */
function addPersonalAccount() {
  return accountMutations.addAccountWithProvisioning(
    buildSiteAccount({
      site_type: SITE_TYPES.APIONE,
      site_url: request.baseUrl,
      authType: AuthTypeEnum.Cookie,
      account_info: {
        ...buildSiteAccount().account_info,
        id: email,
        access_token: "",
      },
    }),
    modes.Default,
  )
}

it("keeps an opted-in creation stoppable during identity verification", async () => {
  emptyInventory = true
  const { accountId } = await addPersonalAccount()
  const job = async () =>
    (await readAddJobs()).find((item) => item.accountId === accountId)!
  const observed: string[] = []
  vi.mocked(scripting.executeIsolatedFunction).mockImplementation(
    async (_id, func, args) => {
      const operation = args[2] as { method?: string } | undefined
      if (operation?.method === "POST") {
        const current = await job()
        observed.push(current.status)
        await actOnAddJob(current, ADD_JOB_ACTIONS.Stop)
      }
      return func(...args)
    },
  )
  try {
    await resumeAddJobs()
    expect(observed).toEqual([ADD_JOB_STATUSES.Queued])
    expect(writes).toHaveLength(0)
    expect((await job()).status).toBe(ADD_JOB_STATUSES.Stopped)
  } finally {
    await accountMutations.deleteAccount(accountId)
  }
})

it("checks a lost creation response against masked inventory without claiming credential delivery or replaying", async () => {
  emptyInventory = true
  writeResponse = () => {
    throw new TypeError("lost")
  }
  const { accountId } = await addPersonalAccount()
  const job = async () =>
    (await readAddJobs()).find((item) => item.accountId === accountId)!
  try {
    await resumeAddJobs()
    expect((await job()).status).toBe(ADD_JOB_STATUSES.Uncertain)
    emptyInventory = false
    await actOnAddJob(await job(), ADD_JOB_ACTIONS.Check)
    await resumeAddJobs()
    expect(await job()).toMatchObject({
      status: ADD_JOB_STATUSES.Verified,
      profileIds: [],
    })
    expect(writes).toHaveLength(1)
  } finally {
    await accountMutations.deleteAccount(accountId)
  }
})

it("requires the saved owner and the same document up to dispatch", async () => {
  await expect(
    listKeys({ ...request, auth: { authType: AuthTypeEnum.Cookie } }),
  ).rejects.toMatchObject({ statusCode: 401 })
  const editor = await (await open()).openCreateEditor("account")
  vi.mocked(scripting.executeIsolatedFunction).mockImplementation(
    async (_id, func, args) => {
      const result = await func(...args)
      if (args.length === 4) Reflect.deleteProperty(globalThis, String(args[3]))
      return result
    },
  )
  await expect(editor.submit(editor.initialValues)).rejects.toBeDefined()
  expect(writes).toHaveLength(0)
})

it("rejects a changed sign-in between identity verification and dispatch", async () => {
  const editor = await (await open()).openCreateEditor("account")
  vi.mocked(fetch).mockImplementationOnce(async () => {
    localStorage.clear()
    return Response.json({ data: { user: { email, id: 9 } } })
  })
  await expect(editor.submit(editor.initialValues)).rejects.toBeDefined()
  expect(writes).toHaveLength(0)
})

it("treats a lost bridge response after dispatch as uncertain", async () => {
  const editor = await (await open()).openCreateEditor("account")
  vi.mocked(scripting.executeIsolatedFunction).mockImplementation(
    async (_id, func, args) => {
      const result = await func(...args)
      return writes.length ? undefined : result
    },
  )
  await expect(editor.submit(editor.initialValues)).rejects.toMatchObject({
    failure: { code: failures.MutationStateUncertain },
  })
  expect(writes).toHaveLength(1)
})

it("keeps read failures retryable if the tab closes during inventory loading", async () => {
  vi.mocked(scripting.executeIsolatedFunction).mockImplementation(
    async (_id, func, args) => {
      const value = await func(...args)
      if (args.length === 1) throw new Error("tab closed")
      return value
    },
  )
  await expect(listKeys(request)).rejects.toThrow("tab closed")
  expect(writes).toHaveLength(0)
})

it("rejects a non-console request and malformed masked inventory", async () => {
  await expect(
    listKeys({ ...request, baseUrl: "https://other.example" }),
  ).rejects.toThrow("origin")
  expect(fetch).not.toHaveBeenCalled()
  listed = { id: "bad" }
  await expect(listKeys(request)).rejects.toThrow("Invalid APIONE keys")
})

it.each([
  "team",
  "signed-out",
  "network",
  "redirect",
  "missing owner",
] as const)("prevents writes on %s", async (state) => {
  const editor = await (await open()).openCreateEditor("account")
  if (state === "team")
    localStorage.setItem("apione.current-organization-id:9", "5")
  if (state === "signed-out") localStorage.clear()
  if (state === "network")
    vi.mocked(fetch).mockRejectedValueOnce(new Error("offline"))
  if (state === "redirect")
    vi.stubGlobal("location", new URL("https://example.org"))
  if (state === "missing owner") email = ""
  await expect(editor.submit(editor.initialValues)).rejects.not.toMatchObject({
    failure: { code: failures.MutationStateUncertain },
  })
  expect(writes).toHaveLength(0)
})

it.each([
  { apiDefaultId: 7, keyDefaultId: 4, expected: 7 },
  { apiDefaultId: 7, keyDefaultId: undefined, expected: 7 },
  { apiDefaultId: 9, keyDefaultId: 4, expected: 4 },
  { apiDefaultId: undefined, keyDefaultId: 4, expected: 4 },
])(
  "selects an offered API default before the key default for creation %j",
  async ({ apiDefaultId, keyDefaultId, expected }) => {
    const original = fetch
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      url.endsWith("/pricing-groups")
        ? Promise.resolve(
            Response.json({
              data: {
                items: [
                  { id: 4, name: "Key default" },
                  { id: 7, name: "API default" },
                ],
                apiDefaultId,
                keyDefaultId,
              },
            }),
          )
        : original(url, init),
    )
    const editor = await (await open()).openCreateEditor("account")
    expect(editor.initialValues[ids.Group]).toBe(String(expected))
    expect(
      editor.validate({ ...editor.initialValues, [ids.Name]: null }).valid,
    ).toBe(false)
    await editor.submit({ ...editor.initialValues, [ids.Name]: "personal" })
    expect(JSON.parse(String(writes[0]?.body))).toMatchObject({
      pricingGroupId: expected,
    })
    const keys = await (await open()).openCollection("account")
    const { ref } = (await keys.list()).items[0]!
    const edit = await keys.openEditEditor(ref)
    expect(edit.initialValues[ids.Group]).toBe("4")
  },
)

it("requires an offered group if neither default is selectable", async () => {
  const original = fetch
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
    url.endsWith("/pricing-groups")
      ? Promise.resolve(
          Response.json({
            data: { items: [{ id: 7, name: "Personal" }], apiDefaultId: 9 },
          }),
        )
      : original(url, init),
  )
  const editor = await (await open()).openCreateEditor("account")
  expect(editor.validate(editor.initialValues).valid).toBe(false)
  expect(
    editor.validate({ ...editor.initialValues, [ids.Group]: "7" }).valid,
  ).toBe(true)
  expect(writes).toHaveLength(0)
})

it("keeps a retired group and allowed models editable when the public catalogue is offline", async () => {
  listed = {
    pricingGroupId: 0,
    effectivePricingGroupId: 8,
    allowedModels: ["retired"],
    pricingGroupLocked: true,
  }
  const keys = await (await open()).openCollection("account")
  const { ref } = (await keys.list()).items[0]!
  const original = fetch
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
    url.endsWith("/square/models")
      ? Promise.reject(new Error("offline"))
      : original(url, init),
  )
  const editor = await keys.openEditEditor(ref)
  expect(editor.initialValues).toMatchObject({
    [ids.Group]: "8",
    [ids.Models]: ["retired"],
  })
  expect(editor.validate(editor.initialValues).valid).toBe(true)
  expect(
    editor.validate({ ...editor.initialValues, [ids.Name]: " " }).valid,
  ).toBe(false)
  expect(
    editor.validate({ ...editor.initialValues, [ids.Group]: "99" }).valid,
  ).toBe(false)
})

it.each([
  [{ code: "a b" }, "https://apione.ai/?ref=a%20b"],
  [{ link: "https://other.example" }, null],
  [{}, null],
] as const)("checks referral fallback %j", async (summary, expected) => {
  vi.mocked(fetch)
    .mockResolvedValueOnce(Response.json({ data: { user: { email, id: 9 } } }))
    .mockResolvedValueOnce(Response.json({ data: { summary } }))
  const link = cap.account!.inviteLink!.fetchInviteLink({ request })
  if (expected) await expect(link).resolves.toBe(expected)
  else await expect(link).rejects.toThrow("referral")
})

it("links the one-time key from a background add to the saved APIONE account", async () => {
  emptyInventory = true
  const { accountId } = await addPersonalAccount()
  let profileId: string | undefined
  try {
    await resumeAddJobs()
    expect(writes.map((write) => write.method)).toEqual(["POST"])
    expect(JSON.parse(String(writes[0]?.body))).toMatchObject({
      pricingGroupId: 4,
    })
    const job = (await readAddJobs()).find((job) => job.accountId === accountId)
    expect(job?.status).toBe(ADD_JOB_STATUSES.Saved)
    expect(job?.profileIds).toHaveLength(1)
    profileId = job!.profileIds[0]!
    const profile = await apiCredentialProfilesStorage.getProfileById(profileId)
    expect(profile?.apiKey).toBe("sk-example-long-disposable-key")
    expect(
      await apiCredentialProfilesStorage.listLinksForProfile(profileId),
    ).toHaveLength(1)
  } finally {
    await accountMutations.deleteAccount(accountId)
    if (profileId) await apiCredentialProfilesStorage.deleteProfile(profileId)
  }
})

it("allows identity reads but stops a rejected write before dispatch", async () => {
  const guard = vi.fn().mockRejectedValue(new Error("stopped"))
  const editor = await (await open(guard)).openCreateEditor("account")
  expect(guard).not.toHaveBeenCalled()
  await expect(editor.submit(editor.initialValues)).rejects.toBeDefined()
  expect(guard).toHaveBeenCalledOnce()
  expect(writes).toHaveLength(0)
})

it("resolves the native referral query and announcement body", async () => {
  expect(await cap.account!.inviteLink!.fetchInviteLink({ request })).toBe(
    "https://apione.ai/?ref=example",
  )
  expect(await cap.site!.announcements!.fetch(request)).toMatchObject([
    {
      id: "3",
      title: "Update",
      content: "Release",
      createdAt: Date.parse("2026-12-21T00:00:00Z"),
    },
  ])
})
it.each(
  ["create", "update", "delete"].flatMap((action) =>
    ["request", "operation"].map((source) => ({ action, source })),
  ),
)(
  "does not dispatch $action when the $source signal is cancelled",
  async ({ action, source }) => {
    const controller = new AbortController()
    const parent = new AbortController()
    const session = await open(
      async () => (source === "request" ? parent : controller).abort(),
      parent.signal,
    )
    const keys = await session.openCollection("account")
    const { ref } = (await keys.list()).items[0]!
    const options = { signal: controller.signal }
    const submit = async () => {
      if (action === "delete") return keys.delete(ref, options)
      const editor =
        action === "create"
          ? await session.openCreateEditor("account")
          : await keys.openEditEditor(ref)
      return editor.submit(
        { ...editor.initialValues, [ids.Name]: "renamed" },
        options,
      )
    }
    await expect(submit()).rejects.toBeDefined()
    expect(writes).toHaveLength(0)
  },
)

it("checks the saved identity again before a mutation", async () => {
  const collection = await (await open()).openCollection("account")
  const item = (await collection.list()).items[0]!
  email = "other@example.org"
  await expect(collection.delete(item.ref)).rejects.toBeDefined()
  expect(writes).toHaveLength(0)
})

it.each(["create", "update", "delete"])(
  "treats a 502 after %s as an uncertain mutation",
  async (action) => {
    const session = await open()
    const keys = await session.openCollection("account")
    const { ref } = (await keys.list()).items[0]!
    writeResponse = () => new Response(null, { status: 502 })
    const submit = async () => {
      if (action === "delete") return keys.delete(ref)
      const editor =
        action === "create"
          ? await session.openCreateEditor("account")
          : await keys.openEditEditor(ref)
      return editor.submit({ ...editor.initialValues, [ids.Name]: "new" })
    }
    await expect(submit()).rejects.toMatchObject({
      failure: { code: failures.MutationStateUncertain },
    })
    expect(writes).toHaveLength(1)
  },
)
it.each(["network", "malformed"])(
  "keeps %s errors after dispatch out of the retryable branch",
  async (kind) => {
    const editor = await (await open()).openCreateEditor("account")
    writeResponse = () => {
      if (kind === "network") throw new TypeError("offline")
      return new Response("invalid", { status: 201 })
    }
    await expect(editor.submit(editor.initialValues)).rejects.toMatchObject({
      failure: { code: failures.MutationStateUncertain },
    })
  },
)
it("allows retry in the same editor if the identity response body is interrupted before a write", async () => {
  const editor = await (await open()).openCreateEditor("account")
  vi.mocked(fetch).mockResolvedValueOnce(new Response('{"data":'))
  await expect(editor.submit(editor.initialValues)).rejects.not.toMatchObject({
    failure: { code: failures.MutationStateUncertain },
  })
  expect(writes).toHaveLength(0)
  await editor.submit(editor.initialValues)
  expect(writes).toHaveLength(1)
  expect(JSON.parse(String(writes[0]?.body))).toMatchObject({
    expiresAt: null,
    inactiveExpirySeconds: 864000,
  })
})

it("keeps confirmed refusals retryable", async () => {
  const editor = await (await open()).openCreateEditor("account")
  writeResponse = () => new Response(null, { status: 422 })
  await expect(editor.submit(editor.initialValues)).rejects.not.toMatchObject({
    failure: { code: failures.MutationStateUncertain },
  })
})

it.each([
  [null, statuses.Enabled, null],
  [
    "2026-12-16T12:00:00Z",
    statuses.Expired,
    Date.parse("2026-12-26T12:00:00Z"),
  ],
  [
    "2026-12-20T12:00:00Z",
    statuses.Enabled,
    Date.parse("2026-12-30T12:00:00Z"),
  ],
] as const)(
  "shows idle expiry from last use %s without counting time before first use",
  async (lastUsedAt, status, timestampMs) => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-27T12:00:00Z"))
    listed = { lastUsedAt, createdAt: "2026-01-01T12:00:00Z" }
    const item = (await (await (await open()).openCollection("account")).list())
      .items[0]!
    expect(item.status).toBe(status)
    expect(item.displayFacts).toContainEqual(
      expect.objectContaining({
        kind: facts.Expiry,
        timestampMs,
        ...(lastUsedAt ? {} : { idleDays: 10 }),
      }),
    )
  },
)

it("distinguishes a cleared idle field from explicit zero", async () => {
  const editor = await (await open()).openCreateEditor("account")
  for (const idleDays of ["", " ", null])
    expect(
      editor.validate({ ...editor.initialValues, [ids.IdleDays]: idleDays })
        .valid,
    ).toBe(false)
  expect(writes).toHaveLength(0)
  await editor.submit({ ...editor.initialValues, [ids.IdleDays]: 0 })
  expect(JSON.parse(String(writes[0]?.body))).toMatchObject({
    inactiveExpirySeconds: 0,
    expiresAt: null,
  })
})
it("sends an absolute instant for the local picker and ignores a hidden empty idle field", async () => {
  const editor = await (await open()).openCreateEditor("account")
  await editor.submit({
    ...editor.initialValues,
    [ids.ExpiresAt]: "2030-01-01T15:40",
    [ids.IdleDays]: "",
  })
  expect(JSON.parse(String(writes[0]?.body))).toMatchObject({
    expiresAt: new Date(2030, 0, 1, 15, 40).toISOString(),
    inactiveExpirySeconds: 0,
  })
})
it.each([0, 3])(
  "clears fixed expiry across script injection with %i idle days",
  async (idleDays) => {
    listed = {
      expiresAt: "2030-01-01T14:35:00+08:00",
      inactiveExpirySeconds: 0,
    }
    const keys = await (await open()).openCollection("account")
    const editor = await keys.openEditEditor((await keys.list()).items[0]!.ref)
    await editor.submit({
      ...editor.initialValues,
      [ids.ExpiresAt]: "",
      [ids.IdleDays]: idleDays,
    })
    expect(writes[0]?.method).toBe("PATCH")
    expect(JSON.parse(String(writes[0]?.body))).toEqual({
      expiresAt: null,
      inactiveExpirySeconds: idleDays * 86400,
    })
  },
)
it("makes a locked group read only without hiding the current selection", async () => {
  listed = { pricingGroupLocked: true }
  const collection = await (await open()).openCollection("account")
  const editor = await collection.openEditEditor(
    (await collection.list()).items[0]!.ref,
  )
  expect(editor.fields).toContainEqual(
    expect.objectContaining({
      fieldId: ids.Group,
      readOnly: true,
      options: [{ value: "4", displayLabel: "Standard" }],
    }),
  )
})

it("reports a missing key consistently when reopening details or editing", async () => {
  const keys = await (await open()).openCollection("account")
  const { ref } = (await keys.list()).items[0]!
  listed = { id: 18 }
  for (const read of [() => keys.get(ref), () => keys.openEditEditor(ref)]) {
    await expect(read()).rejects.toMatchObject({
      failure: { code: failures.NotFound },
    })
  }
  expect(writes).toHaveLength(0)
})

it("keeps an unchanged allowlist and idle policy without sending a patch", async () => {
  listed = { modelAccessMode: "allowlist", allowedModels: ["legacy"] }
  const keys = await (await open()).openCollection("account")
  const { ref } = (await keys.list()).items[0]!
  const editor = await keys.openEditEditor(ref)
  expect(editor.initialValues[ids.Models]).toEqual(["legacy"])
  await editor.submit(editor.initialValues)
  expect(writes).toHaveLength(0)
})
