import { http, HttpResponse } from "msw"
import { beforeEach, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { REFABLE_KEY_EDITOR_FIELDS as fields } from "~/services/apiAdapters/refable/keyResourceFields"
import { refableKeyResources } from "~/services/apiAdapters/refable/keyResources"
import {
  REFABLE_GROUP_BILLING_MODES,
  REFABLE_REQUEST_OUTCOMES,
} from "~/services/apiService/refable/constants"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { REQUEST_OUTCOMES } from "~/types/requestHistory"
import { server } from "~~/tests/msw/server"

const origin = "https://refable.ai"
const ref = {
  accountId: "refable-account",
  siteType: SITE_TYPES.REFABLE,
  scopeKey: "account",
  resourceId: "5911",
}
const original = {
  id: 5911,
  name: "Existing key",
  key_prefix: "sk-masked",
  status: 1,
  group_id: 43,
  group_name: "Original group",
  models: ["retired-model"],
  quota_limit: 12,
  used_amount: "0",
  rpm_limit: 0,
  concurrency_limit: 0,
  ip_whitelist: [],
  expires_at: null,
  last_used_at: null,
  created_at: "2026-10-28T14:56:46.000Z",
}
let current = { ...original }
let patches: Record<string, unknown>[] = []

beforeEach(() => {
  current = { ...original }
  patches = []
  server.use(
    http.get(`${origin}/api/auth/me`, () =>
      HttpResponse.json({
        code: 1,
        data: {
          id: 424242,
          username: "fixture",
          balance: "0",
          used_amount: "0",
        },
      }),
    ),
    http.get(`${origin}/api/keys`, () =>
      HttpResponse.json({ code: 1, data: { list: [current], total: 1 } }),
    ),
    http.get(`${origin}/api/keys/options`, () =>
      HttpResponse.json({
        code: 1,
        data: {
          models: [{ name: "current-model", display_name: "Current model" }],
          groups: [
            { id: 43, name: "Original group" },
            { id: 44, name: "Other group" },
          ],
          models_by_group: { "43": ["current-model"], "44": ["current-model"] },
        },
      }),
    ),
    http.put(`${origin}/api/keys/5911`, async ({ request }) => {
      const patch = (await request.json()) as Record<string, unknown>
      patches.push(patch)
      current = { ...current, ...patch }
      return HttpResponse.json({ code: 1, data: current })
    }),
  )
})

async function openEditor() {
  const session = await refableKeyResources.open({
    account: { id: ref.accountId, siteType: SITE_TYPES.REFABLE },
    request: {
      baseUrl: origin,
      accountId: ref.accountId,
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      auth: {
        authType: AuthTypeEnum.Cookie,
        accessToken: "fixture",
        userId: "424242",
      },
    },
  })
  return (await session.openCollection("account")).openEditEditor(ref)
}

it("offers billing context and reported request outcomes when choosing a group", async () => {
  server.use(
    http.get(`${origin}/api/keys/options`, () =>
      HttpResponse.json({
        code: 1,
        data: {
          models: [],
          groups: [
            {
              id: 43,
              name: "Per-call route",
              description: "Stable channel",
              billing_mode: REFABLE_GROUP_BILLING_MODES.PerRequest,
              rate_multiplier: 1,
              per_call: { min: 0.00896, max: 0.01194, unpriced: 0, total: 4 },
              recent: [
                { k: REFABLE_REQUEST_OUTCOMES.Success },
                { k: REFABLE_REQUEST_OUTCOMES.CallerError },
                { k: REFABLE_REQUEST_OUTCOMES.UpstreamError },
                { k: "new-status" },
              ],
            },
          ],
        },
      }),
    ),
  )
  const editor = await openEditor()
  const group = editor.fields.find((field) => field.fieldId === fields.Group)
  expect(group).toMatchObject({
    options: [
      {
        value: "43",
        displayLabel: "Per-call route",
        description: "Stable channel",
        secondaryLabel: "$0.00896–$0.01194",
        requestHistory: [
          REQUEST_OUTCOMES.Success,
          REQUEST_OUTCOMES.CallerError,
          REQUEST_OUTCOMES.UpstreamError,
          REQUEST_OUTCOMES.Unknown,
        ],
      },
    ],
  })
  expect(group?.type === "select" && group.options[0]?.badgeLabel).toBeTruthy()
})

it("keeps an existing retired-model restriction visible and unchanged during rename", async () => {
  const editor = await openEditor()
  const choices = await editor.loadOptions!(fields.Models, editor.initialValues)
  expect(choices).toContainEqual(
    expect.objectContaining({ value: "retired-model" }),
  )
  await editor.submit({ ...editor.initialValues, name: "Renamed" })
  expect(patches).toEqual([{ name: "Renamed" }])
})

it("requires an explicit model correction when the selected group cannot serve the restriction", async () => {
  const editor = await openEditor()
  const changedGroup = { ...editor.initialValues, groupId: "44" }
  const choices = await editor.loadOptions!(fields.Models, changedGroup)
  expect(choices).not.toContainEqual(
    expect.objectContaining({ value: "retired-model" }),
  )
  expect(editor.validate(changedGroup)).toMatchObject({ valid: false })
  await expect(editor.submit(changedGroup)).rejects.toBeDefined()
  expect(patches).toEqual([])
  await editor.submit({ ...changedGroup, modelIds: ["current-model"] })
  expect(patches).toEqual([{ group_id: 44, models: ["current-model"] }])
})

it.each([1.234, 0.001])(
  "preserves the untouched spending cap %s during rename",
  async (quota) => {
    current = { ...current, quota_limit: quota }
    const editor = await openEditor()
    await editor.submit({ ...editor.initialValues, name: "Renamed" })
    expect(patches).toEqual([{ name: "Renamed" }])
  },
)
