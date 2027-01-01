import { http, HttpResponse } from "msw"
import { describe, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import type { AccountSiteType } from "~/constants/siteType"
import {
  buildAccountKeyResourceRuntimeKeyFromFacts,
  MODEL_KEY_ACTIONS,
  selectRuntimeKeysForModelAction,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { createNewApiAccountKeyResources } from "~/services/apiAdapters/newApi/keys/accountKeyResource"
import { NEW_API_TOKEN_STATUS_VALUES } from "~/services/apiService/newApiFamily/tokenTypes"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"
import { buildNewApiToken } from "~~/tests/test-utils/newApiToken"

const baseUrl = "https://api2.laozhang.ai"
const account = buildDisplaySiteData({
  id: "laozhang-account",
  siteType: SITE_TYPES.LAOZHANG,
  baseUrl,
  userId: "42",
})
// Anonymous GET /api/pricing on 2027-01-02, shared with the S0 reproduction.
// Only public catalog facts are recorded here. Tokens below are synthetic.
const model = {
  id: "claude-haiku-5-5",
  enableGroups: ["claude_code", "default"],
}
const token = {
  ...buildNewApiToken({
    id: 1,
    user_id: 42,
    key: "sk-fixture-laozhang",
    group: "claude_code_saver",
  }),
  models: "",
  ip_whitelist: "",
  fallback_groups: "claude_code",
}

async function readKeys(
  rows: readonly (Omit<typeof token, "fallback_groups"> & {
    fallback_groups?: string | null
  })[],
  siteType: AccountSiteType = SITE_TYPES.LAOZHANG,
) {
  server.use(
    http.get(baseUrl + "/api/token/", ({ request }) =>
      HttpResponse.json({
        success: true,
        data:
          new URL(request.url).searchParams.get("p") ===
          (siteType === SITE_TYPES.NEW_API ? "1" : "0")
            ? rows
            : [],
      }),
    ),
  )
  const selectedAccount = { ...account, siteType }
  const session = await createNewApiAccountKeyResources(siteType).open({
    account: selectedAccount,
    request: {
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      baseUrl,
      accountId: selectedAccount.id,
      auth: {
        authType: AuthTypeEnum.AccessToken,
        accessToken: "test",
        userId: 42,
      },
    },
  })
  const facts = (await (await session.openCollection("account")).list()).items
  return facts.map((row) =>
    buildAccountKeyResourceRuntimeKeyFromFacts(selectedAccount, row),
  )
}

describe("LaoZhang model key candidates", () => {
  it("offers a key whose explicit fallback alone supports the public catalog model", async () => {
    const keys = await readKeys([token])
    for (const action of [MODEL_KEY_ACTIONS.Copy, MODEL_KEY_ACTIONS.Verify]) {
      const result = selectRuntimeKeysForModelAction(keys, model, action)
      expect(result.compatibleRuntimeKeys).toHaveLength(1)
      expect(result.defaultRuntimeKey?.secret).toBe("sk-fixture-laozhang")
    }
  })

  it.each([
    {
      label: "primary group",
      row: { ...token, group: "claude_code", fallback_groups: "other" },
      compatible: true,
    },
    {
      label: "backup group",
      row: token,
      compatible: true,
    },
    {
      label: "no matching group",
      row: { ...token, fallback_groups: "other, tertiary" },
      compatible: false,
    },
    {
      label: "empty backup",
      row: { ...token, fallback_groups: "" },
      compatible: false,
    },
    {
      label: "missing backup",
      row: { ...token, fallback_groups: undefined },
      compatible: false,
    },
    {
      label: "null backup",
      row: { ...token, fallback_groups: null },
      compatible: false,
    },
  ])(
    "$label retains the intended model candidate result",
    async ({ row, compatible }) => {
      const [key] = await readKeys([row])
      expect(
        selectRuntimeKeysForModelAction([key!], model, MODEL_KEY_ACTIONS.Copy)
          .compatibleRuntimeKeys,
      ).toHaveLength(compatible ? 1 : 0)
    },
  )

  it("keeps distinct fallback IDs in order and excludes the reserved auto group", async () => {
    const [key] = await readKeys([
      {
        ...token,
        fallback_groups:
          " , claude_code , auto, claude_code_saver, Other ,claude_code",
      },
    ])
    expect(key?.modelAccess.groups).toEqual([
      "claude_code_saver",
      "claude_code",
      "Other",
    ])
  })

  it("does not apply explicit fallback rules to LaoZhang auto or widen other sites", async () => {
    const [autoKey] = await readKeys([
      {
        ...token,
        group: "auto",
        auto_groups: ["other"],
        fallback_groups: "other",
      },
    ])
    expect(autoKey?.modelAccess.groups).toBeNull()
    expect(
      selectRuntimeKeysForModelAction(
        [autoKey!],
        { ...model, enableGroups: ["other"] },
        MODEL_KEY_ACTIONS.Copy,
      ).compatibleRuntimeKeys,
    ).toHaveLength(1)

    for (const siteType of [SITE_TYPES.NEW_API, SITE_TYPES.APIYI]) {
      const [restrictedKey] = await readKeys([token], siteType)
      expect(restrictedKey?.modelAccess.groups).toEqual(["claude_code_saver"])
      expect(
        selectRuntimeKeysForModelAction(
          [restrictedKey!],
          model,
          MODEL_KEY_ACTIONS.Copy,
        ).compatibleRuntimeKeys,
      ).toHaveLength(0)
    }
  })

  it("keeps LaoZhang model limits and disabled status restrictive", async () => {
    const [limitedKey] = await readKeys([
      { ...token, models: "some-other-model" },
    ])
    const [disabledKey] = await readKeys([
      { ...token, status: NEW_API_TOKEN_STATUS_VALUES.Disabled },
    ])
    for (const key of [limitedKey!, disabledKey!]) {
      expect(
        selectRuntimeKeysForModelAction([key], model, MODEL_KEY_ACTIONS.Copy)
          .compatibleRuntimeKeys,
      ).toHaveLength(0)
    }
  })
})
