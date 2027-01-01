import { describe, expect, it } from "vitest"

import { createSub2ApiKeyEditor } from "~/services/apiAdapters/sub2api/keys/keyResourceEditor"
import type { Sub2ApiNativeKey } from "~/services/apiService/sub2api/type"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

const request = {} as ApiServiceRequest

const groups = [
  { id: 19, displayName: "group-a", description: "group-a", ratio: 0.3 },
  { id: 21, displayName: "group-b", description: "group-b", ratio: 0.4 },
] as const

const nativeKey = (
  overrides: Partial<Sub2ApiNativeKey> = {},
): Sub2ApiNativeKey => ({
  id: 7,
  key: "sk-example",
  name: "Example key",
  status: "active",
  quota: 0,
  quota_used: 0,
  expires_at: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  ip_whitelist: [],
  group_id: 19,
  group_name: "group-a",
  ...overrides,
})

describe("sub2api key editor create payload", () => {
  const choices = [
    { id: 3, displayName: "default", description: "Base", ratio: 1 },
    { id: 7, displayName: "VIP", description: "Plus", ratio: 2 },
    { id: 8, displayName: "VIP", description: "Other", ratio: 3 },
    { id: 9, displayName: "7", description: "Numeric", ratio: 1 },
  ]
  it("requires confirmation for a plaza mismatch, including an unavailable or ambiguous default", async () => {
    for (const available of [
      choices,
      choices.slice(1),
      [...choices, { ...choices[0]!, id: 10 }],
    ]) {
      const editor = createSub2ApiKeyEditor(
        request,
        undefined,
        { preferredGroup: "default", modelSupportedGroups: ["7"] },
        available,
      )
      expect(editor.validate(editor.initialValues).valid).toBe(false)
      const options = await editor.loadOptions!(
        "group_id",
        editor.initialValues,
      )
      expect(options.map((g) => g.value)).toEqual(["7"])
      expect(
        editor.validate({ ...editor.initialValues, group_id: "8" }).valid,
      ).toBe(false)
      const selected = { ...editor.initialValues, group_id: "7" }
      expect(editor.validate(selected).valid).toBe(true)
      expect(editor.buildCommand(selected).create.group_id).toBe(7)
    }
  })
  it("preselects only a unique allowed ID when there is no preference", () => {
    const single = createSub2ApiKeyEditor(
      request,
      undefined,
      { allowedGroups: ["7"] },
      choices,
    )
    expect(single.buildCommand(single.initialValues).create.group_id).toBe(7)
    const multiple = createSub2ApiKeyEditor(
      request,
      undefined,
      { allowedGroups: ["7", "8"] },
      choices,
    )
    expect(multiple.validate(multiple.initialValues).valid).toBe(false)
    expect(
      multiple.buildCommand({ ...multiple.initialValues, group_id: "8" }).create
        .group_id,
    ).toBe(8)
  })

  it("matches a known key rate by ID even when a different group is named like the ID", () => {
    const intent = { preferredGroup: "7", allowedGroups: ["7"] }
    const editor = createSub2ApiKeyEditor(request, undefined, intent, choices)
    expect(editor.buildCommand(editor.initialValues).create.group_id).toBe(7)
    const removed = createSub2ApiKeyEditor(
      request,
      undefined,
      intent,
      choices.filter((g) => g.id !== 7),
    )
    expect(removed.validate(removed.initialValues).valid).toBe(false)
    const matching = createSub2ApiKeyEditor(
      request,
      undefined,
      { preferredGroup: "default", modelSupportedGroups: ["3"] },
      choices,
    )
    expect(matching.validate(matching.initialValues).valid).toBe(true)
    expect(matching.buildCommand(matching.initialValues).create.group_id).toBe(
      3,
    )
  })

  it("omits an empty ip whitelist from the create payload", () => {
    const editor = createSub2ApiKeyEditor(request, undefined, undefined, [
      ...groups,
    ])

    const command = editor.buildCommand({
      ...editor.initialValues,
      name: "New key",
      group_id: "19",
      ip_whitelist: "",
    })

    expect(command.create).toEqual({
      name: "New key",
      group_id: 19,
      quota: 0,
    })
    expect("ip_whitelist" in command.create).toBe(false)
  })

  it("keeps a populated ip whitelist in the create payload", () => {
    const editor = createSub2ApiKeyEditor(request, undefined, undefined, [
      ...groups,
    ])

    const command = editor.buildCommand({
      ...editor.initialValues,
      name: "New key",
      group_id: "19",
      ip_whitelist: "203.0.113.7\n198.51.100.4",
    })

    expect(command.create.ip_whitelist).toEqual(["203.0.113.7", "198.51.100.4"])
  })

  it("keeps the editable ip whitelist so clearing an existing one still round-trips", () => {
    const editor = createSub2ApiKeyEditor(
      request,
      nativeKey({ ip_whitelist: ["203.0.113.7"] }),
    )

    const command = editor.buildCommand({
      ...editor.initialValues,
      ip_whitelist: "",
    })

    expect(command.values.ip_whitelist).toEqual([])
  })
})
