// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { readAddJobs } from "~/services/accounts/accountKeyAutoProvisioning/addJobs"
import { resumeAddJobs } from "~/services/accounts/accountKeyAutoProvisioning/runAddJobs"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { APIONE_KEY_FIELD_IDS as ids } from "~/services/apiAdapters/apione/keyResourceFields"
import {
  ACCOUNT_KEY_DISPLAY_FACT_KINDS as facts,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as failures,
  ACCOUNT_KEY_RESOURCE_STATUSES as statuses,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { apiCredentialProfilesStorage } from "~/services/apiCredentialProfiles/storage/profiles"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import {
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
const open = (beforeMutationDispatch?: () => Promise<void>) =>
  cap.account!.keyResourceManagement!.open({
    account: { id: "a", name: "APIONE", siteType: SITE_TYPES.APIONE },
    request: { ...request, beforeMutationDispatch },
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
          keyDefaultId: 4,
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
              startsAt: "2026-12-21T00:00:00Z",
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
it("links the one-time key from a background add to the saved APIONE account", async () => {
  emptyInventory = true
  const { accountId } = await accountMutations.addAccountWithProvisioning(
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
  let profileId: string | undefined
  try {
    await resumeAddJobs()
    expect(writes.map((write) => write.method)).toEqual(["POST"])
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

it("allows inventory reads but stops a rejected write before injection", async () => {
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
    { id: "3", title: "Update", content: "Release" },
  ])
})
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
