import { http, HttpResponse } from "msw"
import { beforeEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  RESOURCE_FIELD_ISSUE_CODES as issues,
  type EditableResourceProjection,
} from "~/services/apiAdapters/contracts/resourceNative"
import { REFABLE_EXPIRY_MODES as expiry } from "~/services/apiAdapters/refable/keyEditor"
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
  group_id: 43 as number | null,
  group_name: "Original group",
  models: ["retired-model"],
  quota_limit: 12,
  used_amount: "0",
  rpm_limit: 0,
  concurrency_limit: 0,
  ip_whitelist: [] as string[],
  expires_at: null as string | null,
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
      if (typeof patch.ip_whitelist === "string")
        current.ip_whitelist = patch.ip_whitelist.split(",").filter(Boolean)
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

it.each([
  [0.01194, "$0.00896–$0.01194"],
  [0.00896, "$0.00896"],
])(
  "offers the per-call price up to %s and recent request outcomes",
  async (max, secondaryLabel) => {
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
                per_call: { min: 0.00896, max, unpriced: 0, total: 5 },
                recent: [
                  { k: REFABLE_REQUEST_OUTCOMES.Success },
                  { k: REFABLE_REQUEST_OUTCOMES.CallerError },
                  { k: REFABLE_REQUEST_OUTCOMES.UpstreamError },
                  { k: "new-status" },
                  null,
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
          secondaryLabel,
          requestHistory: [
            REQUEST_OUTCOMES.Success,
            REQUEST_OUTCOMES.CallerError,
            REQUEST_OUTCOMES.UpstreamError,
            REQUEST_OUTCOMES.Unknown,
            REQUEST_OUTCOMES.Unknown,
          ],
        },
      ],
    })
    expect(
      group?.type === "select" && group.options[0]?.badgeLabel,
    ).toBeTruthy()
  },
)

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

it.each([
  [fields.Name, true, issues.InvalidValue],
  [fields.Group, null, issues.Required],
  [fields.Group, "", issues.Required],
  [fields.Group, "999", issues.UnsupportedOption],
  [fields.Unlimited, null, issues.InvalidValue],
  [fields.Quota, "10", issues.OutOfRange],
  [fields.Quota, Infinity, issues.OutOfRange],
  [fields.Quota, 0, issues.OutOfRange],
  [fields.Models, null, issues.InvalidValue],
  [fields.Models, [42], issues.InvalidValue],
  [fields.Rpm, "90", issues.OutOfRange],
  [fields.Rpm, 1.5, issues.OutOfRange],
  [fields.Concurrency, -1, issues.OutOfRange],
  [fields.IpWhitelist, null, issues.InvalidValue],
  [fields.ExpiresAt, null, issues.UnsupportedOption],
  [fields.ExpiresAt, "yesterday", issues.UnsupportedOption],
  [fields.Enabled, null, issues.InvalidValue],
] as const)(
  "rejects invalid %s value %j before writing",
  async (fieldId, value, code) => {
    const editor = await openEditor()
    const values = {
      ...editor.initialValues,
      [fieldId]: value,
    } as EditableResourceProjection
    expect(editor.validate(values)).toMatchObject({
      valid: false,
      issues: expect.arrayContaining([{ fieldId, code }]),
    })
    await expect(editor.submit(values)).rejects.toBeDefined()
    expect(patches).toEqual([])
  },
)

it.each([
  [expiry.Days7, "2026-12-06T12:00:00.000Z"],
  [expiry.Days30, "2026-12-29T12:00:00.000Z"],
  [expiry.Days90, "2027-02-27T12:00:00.000Z"],
])(
  "updates quota, both rate limits, IP entries and the %s expiry",
  async (mode, expiresAt) => {
    const clock = vi
      .spyOn(Date, "now")
      .mockReturnValue(Date.parse("2026-11-29T12:00:00.000Z"))
    try {
      const editor = await openEditor()
      await editor.submit({
        ...editor.initialValues,
        [fields.Name]: null,
        [fields.Quota]: 2.75,
        [fields.Rpm]: 45,
        [fields.Concurrency]: 2,
        [fields.IpWhitelist]: "192.0.2.1,\n198.51.100.0/24",
        [fields.ExpiresAt]: mode,
      })
      expect(patches).toEqual([
        {
          name: "",
          quota_limit: 2.75,
          rpm_limit: 45,
          concurrency_limit: 2,
          ip_whitelist: "192.0.2.1,198.51.100.0/24",
          expires_at: expiresAt,
        },
      ])
    } finally {
      clock.mockRestore()
    }
  },
)

it("clears expiry explicitly and sends only status for a status-only edit", async () => {
  const previousExpiry = "2027-01-01T00:00:00.000Z"
  current = { ...current, expires_at: previousExpiry }
  const editor = await openEditor()
  await editor.submit(editor.initialValues)
  expect(patches).toEqual([])
  const statusEditor = await openEditor()
  await statusEditor.submit({
    ...statusEditor.initialValues,
    [fields.Enabled]: false,
  })
  expect(patches).toEqual([{ status: 2 }])

  const updated = await openEditor()
  await updated.submit({
    ...updated.initialValues,
    [fields.ExpiresAt]: expiry.Never,
  })
  expect(patches).toEqual([{ status: 2 }, { expires_at: null }])
})

it("preserves an ungrouped key when the user only renames it", async () => {
  current = { ...current, group_id: null }
  const editor = await openEditor()
  expect(
    editor.fields.find((field) => field.fieldId === fields.Group),
  ).toMatchObject({
    required: false,
  })
  await editor.submit({ ...editor.initialValues, name: "Ungrouped rename" })
  expect(patches).toEqual([{ name: "Ungrouped rename" }])
})

it.each([
  ["198.51.100.1\n192.0.2.1", []],
  ["192.0.2.1\n192.0.2.1", [{ ip_whitelist: "192.0.2.1" }]],
] as const)(
  "preserves the intended authorized IP set for %j",
  async (ipWhitelist, expected) => {
    current = { ...current, ip_whitelist: ["192.0.2.1", "198.51.100.1"] }
    const editor = await openEditor()
    await editor.submit({
      ...editor.initialValues,
      [fields.IpWhitelist]: ipWhitelist,
    })
    expect(patches).toEqual(expected)
  },
)
