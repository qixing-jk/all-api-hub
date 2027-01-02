import { describe, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  buildAccountKeyResourceRuntimeKey,
  isAccountRuntimeKeyCompatibleWithModel,
  MODEL_KEY_ACTIONS,
  selectRuntimeKeysForModelAction,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { projectNewApiTokenModelAccess } from "~/services/apiAdapters/newApi/keys/tokenModelAccess"
import type { NewApiToken } from "~/services/apiService/newApiFamily/tokenTypes"
import { AuthTypeEnum } from "~/types"
import { buildNewApiRuntimeKey } from "~~/tests/test-utils/accountKeyFixtures"
import { buildNewApiToken } from "~~/tests/test-utils/factories"

const account = {
  id: "account-1",
  name: "Account",
  siteType: SITE_TYPES.NEW_API,
  baseUrl: "https://example.invalid",
  authType: AuthTypeEnum.AccessToken,
  token: "access-token",
  userId: "1",
}

describe("runtime key model access", () => {
  it.each<{
    name: string
    token: Partial<NewApiToken>
    groups?: string[] | null
    compatible: boolean
  }>([
    { name: "unrestricted", token: {}, groups: ["default"], compatible: true },
    {
      name: "allowed model",
      token: { model_limits_enabled: true, model_limits: "gpt-4,gpt-3.5" },
      compatible: true,
    },
    {
      name: "denied model",
      token: { model_limits_enabled: true, model_limits: "gpt-3.5" },
      compatible: false,
    },
    { name: "disabled key", token: { status: 0 }, compatible: false },
    {
      name: "models takes precedence",
      token: {
        models: "gpt-4",
        model_limits_enabled: true,
        model_limits: "claude",
      },
      compatible: true,
    },
    {
      name: "models constrains disabled limits",
      token: { models: "claude", model_limits_enabled: false },
      compatible: false,
    },
    {
      name: "empty enabled allow-list",
      token: { model_limits_enabled: true, model_limits: " , " },
      compatible: false,
    },
    {
      name: "group mismatch",
      token: { group: "vip" },
      groups: ["default"],
      compatible: false,
    },
    {
      name: "unavailable model groups",
      token: { group: "vip" },
      groups: null,
      compatible: true,
    },
    { name: "explicit empty groups", token: {}, groups: [], compatible: false },
    {
      name: "empty group means default",
      token: { group: "" },
      groups: ["default"],
      compatible: true,
    },
    {
      name: "model group whitespace",
      token: { group: "default" },
      groups: [" "],
      compatible: true,
    },
  ])("preserves $name semantics", ({ token, groups, compatible }) => {
    const key = buildNewApiRuntimeKey(
      account,
      buildNewApiToken({
        status: 1,
        group: "default",
        models: "",
        model_limits_enabled: false,
        model_limits: "",
        ...token,
      }),
    )
    expect(
      isAccountRuntimeKeyCompatibleWithModel(key, {
        id: " gpt-4 ",
        enableGroups: groups,
      }),
    ).toBe(compatible)
    expect(isAccountRuntimeKeyCompatibleWithModel(key, { id: " " })).toBe(false)
  })

  it("keeps hints separate from restrictions and preserves all selectable candidates", () => {
    expect(
      projectNewApiTokenModelAccess({
        models: " gpt-4 , gpt-4, gpt-3.5 ",
        model_limits: "claude\ngpt-4 other",
        model_limits_enabled: false,
      }),
    ).toEqual({
      groups: ["default"],
      allowedModelIds: ["gpt-4", "gpt-3.5"],
      suggestedModelIds: ["gpt-4", "gpt-3.5", "claude", "other"],
    })
    expect(
      projectNewApiTokenModelAccess({
        models: " ",
        model_limits: "claude other",
      }),
    ).toMatchObject({
      allowedModelIds: null,
      suggestedModelIds: ["claude", "other"],
    })
    expect(projectNewApiTokenModelAccess({})).toMatchObject({
      allowedModelIds: null,
      suggestedModelIds: [],
    })
  })

  it.each([
    {
      name: "auto token inherits its configured groups when no list is returned",
      token: { group: "auto" },
      matches: ["fast", "economy", "default"],
    },
    {
      name: "auto token inherits its configured groups from an empty list",
      token: { group: "auto", auto_groups: [] },
      matches: ["fast", "economy", "default"],
    },
    {
      name: "auto token inherits its configured groups from a null list",
      token: { group: "auto", auto_groups: null },
      matches: ["fast", "economy", "default"],
    },
    {
      name: "auto token with an explicit list matches only listed groups",
      token: { group: "auto", auto_groups: ["fast", "economy"] },
      matches: ["fast", "economy"],
    },
    {
      name: "cross-group retry keeps an explicit auto-group list restrictive",
      token: {
        group: "auto",
        auto_groups: ["fast"],
        cross_group_retry: true,
      },
      matches: ["fast"],
    },
  ])("$name", ({ token, matches }) => {
    const key = buildNewApiRuntimeKey(
      account,
      buildNewApiToken({ status: 1, ...token }),
    )

    for (const action of [MODEL_KEY_ACTIONS.Copy, MODEL_KEY_ACTIONS.Verify]) {
      for (const group of ["fast", "economy", "default"]) {
        const result = selectRuntimeKeysForModelAction(
          [key],
          { id: "gpt-5", enableGroups: [group] },
          action,
        )
        expect(
          result.compatibleRuntimeKeys.length > 0,
          `${action}: ${group}`,
        ).toBe(matches.includes(group))
      }
    }
  })

  it.each([false, true])(
    "prefers a known matching key over inherited auto scope (reversed %s)",
    (reversed) => {
      const auto = buildNewApiRuntimeKey(
        account,
        buildNewApiToken({
          id: 1,
          status: 1,
          group: "auto",
          auto_groups: null,
        }),
      )
      const vip = buildNewApiRuntimeKey(
        account,
        buildNewApiToken({ id: 2, status: 1, group: "vip" }),
      )
      const { compatibleRuntimeKeys, defaultRuntimeKey } =
        selectRuntimeKeysForModelAction(
          reversed ? [vip, auto] : [auto, vip],
          { id: "gpt-5", enableGroups: ["vip"] },
          MODEL_KEY_ACTIONS.Copy,
        )

      expect(
        compatibleRuntimeKeys.map((key) => key.modelAccess.groups),
      ).toEqual([["vip"], null])
      expect(defaultRuntimeKey?.id).toBe(vip.id)
    },
  )

  it.each<[string, Partial<NewApiToken>[]]>([
    // Inventory order must never make the explicit fast-only key eligible.
    [
      "auto-first",
      [
        { group: "auto", auto_groups: ["fast"], cross_group_retry: true },
        { group: "vip" },
      ],
    ],
    [
      "vip-first",
      [
        { group: "vip" },
        { group: "auto", auto_groups: ["fast"], cross_group_retry: true },
      ],
    ],
  ])("selects only the compatible key in %s order", (_order, tokens) => {
    const keys = tokens.map((token) =>
      buildNewApiRuntimeKey(account, buildNewApiToken({ status: 1, ...token })),
    )
    const { compatibleRuntimeKeys } = selectRuntimeKeysForModelAction(
      keys,
      { id: "gpt-5", enableGroups: ["vip"] },
      MODEL_KEY_ACTIONS.Copy,
    )
    expect(compatibleRuntimeKeys.map((key) => key.modelAccess.groups)).toEqual([
      ["vip"],
    ])
  })

  it("applies native resource restrictions without a token projection", () => {
    const key = buildAccountKeyResourceRuntimeKey(account, {
      ref: {
        accountId: account.id,
        siteType: account.siteType,
        scopeKey: "default",
        resourceId: "opaque-key",
      },
      label: "Native key",
      secret: "sk-native",
      modelAccess: {
        groups: ["vip"],
        allowedModelIds: ["gpt-4"],
        suggestedModelIds: ["gpt-4"],
      },
    })
    expect(
      isAccountRuntimeKeyCompatibleWithModel(key, {
        id: "gpt-4",
        enableGroups: ["vip"],
      }),
    ).toBe(true)
    expect(
      isAccountRuntimeKeyCompatibleWithModel(key, {
        id: "gpt-4",
        enableGroups: ["default"],
      }),
    ).toBe(false)
    expect(
      isAccountRuntimeKeyCompatibleWithModel(key, {
        id: "claude",
        enableGroups: ["vip"],
      }),
    ).toBe(false)
    expect(
      isAccountRuntimeKeyCompatibleWithModel(
        { ...key, status: "inactive" },
        { id: "gpt-4" },
      ),
    ).toBe(false)
  })
})
