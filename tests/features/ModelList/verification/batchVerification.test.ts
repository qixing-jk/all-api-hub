import { describe, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  createAccountSource,
  createProfileSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import {
  MODEL_GROUP_ACCESS_STATES,
  type ActiveModelGroupContext,
  type ModelGroupContext,
} from "~/features/ModelList/groups/groupContext"
import type { CalculatedModelItem } from "~/features/ModelList/presentation/modelListItems"
import {
  createBatchVerifyModelItems,
  getBatchVerifyOrigin,
  MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES,
  resolveBatchVerifyApiType,
  selectBatchVerifyRuntimeKeys,
} from "~/features/ModelList/verification/batchVerification"
import {
  BATCH_PREFLIGHT_STATUSES,
  summarizeBatchPreflight,
} from "~/features/ModelList/verification/batchVerificationState"
import { createFavoriteTestItems } from "~/features/ModelList/workbench/favoriteTestItems"
import {
  buildAccountKeyResourceRuntimeKey,
  buildAccountRuntimeKeyAccount,
  buildServiceCredentialRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import type { NewApiToken } from "~/services/apiService/newApiFamily/tokenTypes"
import { MODEL_LIST_SOURCE_IDENTITY_KINDS } from "~/services/modelCatalog/sourceIdentity"
import type { ModelPricing } from "~/services/modelList/pricingModel"
import { DEFAULT_MODEL_GROUP } from "~/services/models/constants"
import {
  API_TYPES,
  API_VERIFICATION_PROBE_IDS,
} from "~/services/verification/aiApiVerification"
import { AuthTypeEnum, SiteHealthStatus, type DisplaySiteData } from "~/types"
import {
  buildNewApiRuntimeKey,
  buildNewApiRuntimeKeyId,
} from "~~/tests/test-utils/accountKeyFixtures"
import { buildCompleteTodayStatsAvailability } from "~~/tests/test-utils/accountTodayStats"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import {
  buildApiCredentialProfile,
  buildNewApiToken,
} from "~~/tests/test-utils/factories"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const createAccountFixture = (id = "account-1"): DisplaySiteData => ({
  id,
  name: "Example Account",
  username: "example-user",
  balance: { USD: 0, CNY: 0 },
  todayConsumption: { USD: 0, CNY: 0 },
  todayIncome: { USD: 0, CNY: 0 },
  todayTokens: { upload: 0, download: 0 },
  todayStatsAvailability: buildCompleteTodayStatsAvailability(),
  health: { status: SiteHealthStatus.Healthy },
  siteType: SITE_TYPES.NEW_API,
  baseUrl: "https://account.example.invalid",
  token: "example-token",
  userId: "example-user-id",
  authType: AuthTypeEnum.AccessToken,
  checkIn: buildCheckInConfig(),
})

const runtimeKeyFromToken = (
  token: Partial<NewApiToken>,
  account = createAccountFixture(),
) => buildNewApiRuntimeKey(account, buildNewApiToken(token))

const DEFAULT_ACCOUNT_SOURCE = createAccountSource(createAccountFixture())

type CalculatedModelItemOverrides = Partial<
  Omit<CalculatedModelItem, "model" | "groupContext" | "activeGroupContext">
> & {
  model?: Partial<ModelPricing>
  groupContext?: Partial<ModelGroupContext>
  activeGroupContext?: Partial<ActiveModelGroupContext>
}

const createCalculatedModelItem = (
  overrides: CalculatedModelItemOverrides = {},
): CalculatedModelItem => {
  const {
    model: modelOverrides,
    groupContext: groupContextOverrides,
    activeGroupContext: activeGroupContextOverrides,
    comparableModelIdentity,
    ...itemOverrides
  } = overrides
  const model: ModelPricing = {
    model_name: "gpt-4o",
    quota_type: 0,
    model_ratio: 1,
    model_price: 0,
    completion_ratio: 1,
    enable_groups: [DEFAULT_MODEL_GROUP],
    supported_endpoint_types: ["chat"],
    ...modelOverrides,
  }
  const groupContext: ModelGroupContext = {
    accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
    supportedGroups: [DEFAULT_MODEL_GROUP],
    usableGroups: [DEFAULT_MODEL_GROUP],
    priceableGroups: [DEFAULT_MODEL_GROUP],
    ...groupContextOverrides,
  }
  const actionGroups = overrides.effectiveGroup
    ? [overrides.effectiveGroup]
    : [...groupContext.usableGroups]

  return {
    model,
    calculatedPrice: {
      kind: "token",
      usdPerMillionTokens: { input: 1, output: 2 },
    },
    source: DEFAULT_ACCOUNT_SOURCE,
    groupRatios: { [DEFAULT_MODEL_GROUP]: 1 },
    groupContext,
    activeGroupContext: {
      activeUsableGroups: [...groupContext.usableGroups],
      activePriceableGroups: [...groupContext.priceableGroups],
      actionGroups,
      ...activeGroupContextOverrides,
    },
    resolvedVendor: { state: "unknown" },
    ...itemOverrides,
    comparableModelIdentity: comparableModelIdentity ?? {
      key: `exact:${model.model_name}`,
      displayName: model.model_name,
    },
  }
}

const pickBatchVerifyCompatibleRuntimeKey = (
  ...args: Parameters<typeof selectBatchVerifyRuntimeKeys>
) => selectBatchVerifyRuntimeKeys(...args).defaultRuntimeKey

describe("model list batch verification helpers", () => {
  it("counts one origin and deduplicates equivalent account URLs in the request estimate", () => {
    const source = createAccountSource(createAccountFixture())
    const profile = createProfileSource(
      buildApiCredentialProfile({
        baseUrl: source.account.baseUrl + "/v1",
      }),
    )
    const shared = { modelId: "gpt-4o", enableGroups: [DEFAULT_MODEL_GROUP] }
    const items = [
      { ...shared, key: "default", source },
      { ...shared, key: "explicit", source },
      { ...shared, key: "profile", source: profile },
    ]
    const estimate = summarizeBatchPreflight(
      items,
      MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES.AUTO,
      [API_VERIFICATION_PROBE_IDS.TextGeneration],
      new Map([
        [
          "default",
          {
            status: BATCH_PREFLIGHT_STATUSES.Ready,
            key: { id: "key", baseUrl: "" },
          },
        ],
        [
          "explicit",
          {
            status: BATCH_PREFLIGHT_STATUSES.Ready,
            key: { id: "key", baseUrl: source.account.baseUrl },
          },
        ],
      ]),
    )
    expect(estimate).toMatchObject({
      estimate: 2,
      requestLimit: 3,
      originCount: 1,
      duplicates: new Set(["explicit"]),
      counts: { ready: 2 },
    })
  })

  it("keeps different accounts independent when URLs are missing", () => {
    const source = (id: string) => ({
      source: {
        ...DEFAULT_ACCOUNT_SOURCE,
        account: { ...createAccountFixture(), id, baseUrl: "" },
      },
    })
    expect(getBatchVerifyOrigin(source("first"), "")).not.toBe(
      getBatchVerifyOrigin(source("second"), ""),
    )
  })

  it("normalizes origins for independent scheduling", () => {
    const item = createBatchVerifyModelItems([
      createCalculatedModelItem({
        source: {
          ...DEFAULT_ACCOUNT_SOURCE,
          account: {
            ...createAccountFixture(),
            baseUrl: "HTTPS://API.Example.invalid/v1",
          },
        },
      }),
    ])[0]!
    expect(getBatchVerifyOrigin(item, "HTTPS://API.Example.invalid/v1")).toBe(
      "https://api.example.invalid",
    )
  })
  it.each([
    ["unknown", [], undefined],
    ["compatible-priced-fallback", ["vip"], { supportedGroups: ["vip"] }],
    ["known", [], []],
    ["known", ["vip"], ["vip"]],
    ["published", ["vip"], ["vip"]],
  ] as const)(
    "freezes key recovery evidence for %s %j",
    (accessState, groups, expected) => {
      const [row] = createBatchVerifyModelItems([
        createCalculatedModelItem({
          groupContext: {
            accessState,
            supportedGroups: [...groups],
            usableGroups: [...groups],
          },
          comparisonGroup: "vip",
        }),
      ])
      expect(row?.keyRecovery).toEqual({ groups: expected })
      expect(row?.comparisonGroup).toBe("vip")
    },
  )

  it("keeps verification without offering disabled key actions", () => {
    const [row] = createBatchVerifyModelItems([
      createCalculatedModelItem({
        source: {
          ...DEFAULT_ACCOUNT_SOURCE,
          capabilities: {
            ...DEFAULT_ACCOUNT_SOURCE.capabilities,
            supportsTokenCompatibility: false,
          },
        },
      }),
    ])
    expect(row).toBeDefined()
    expect(row?.keyRecovery).toBeUndefined()
  })

  it("uses the selected published group when matching a batch verification key", () => {
    const source = createAccountSource({
      ...createAccountFixture(),
      siteType: SITE_TYPES.GPTGOD,
    })
    const [item] = createBatchVerifyModelItems([
      createCalculatedModelItem({
        source,
        activeGroupContext: {
          activeUsableGroups: ["vip"],
          activePriceableGroups: ["vip"],
          actionGroups: ["vip"],
        },
        groupContext: {
          accessState: MODEL_GROUP_ACCESS_STATES.PUBLISHED,
          supportedGroups: ["default", "vip"],
          usableGroups: ["default", "vip"],
          priceableGroups: ["default", "vip"],
        },
      }),
    ])
    expect(item?.enableGroups).toEqual(["vip"])
  })

  it("deduplicates model items by model-list row key", () => {
    const result = createBatchVerifyModelItems([
      createCalculatedModelItem(),
      createCalculatedModelItem(),
      createCalculatedModelItem({
        model: { model_name: "claude-3-5-sonnet" },
      }),
    ])

    expect(result).toHaveLength(2)
    expect(result.map((item) => item.modelId)).toEqual([
      "gpt-4o",
      "claude-3-5-sonnet",
    ])
  })

  it("keeps matching model names from different accounts as separate items", () => {
    const firstAccountSource = createAccountSource(
      createAccountFixture("acc-1"),
    )
    const secondAccountSource = createAccountSource(
      createAccountFixture("acc-2"),
    )

    const result = createBatchVerifyModelItems([
      createCalculatedModelItem({
        source: firstAccountSource,
      }),
      createCalculatedModelItem({
        source: secondAccountSource,
      }),
      createCalculatedModelItem({
        source: firstAccountSource,
      }),
    ])

    expect(result).toHaveLength(2)
    expect(result.map((item) => item.key)).toEqual([
      "account:acc-1:gpt-4o",
      "account:acc-2:gpt-4o",
    ])
  })

  it("keeps same-account token rows separate for batch verification", () => {
    const source = createAccountSource(
      createAccountFixture("batch-sub2api-account"),
    )

    const result = createBatchVerifyModelItems([
      createCalculatedModelItem({
        model: { model_name: "shared-model" },
        source,
        sourceIdentity: {
          kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN,
          id: "batch-sub2api-account:token:51",
          tokenId: 51,
          tokenName: "Default key",
        },
        effectiveGroup: "default",
      }),
      createCalculatedModelItem({
        model: { model_name: "shared-model" },
        source,
        sourceIdentity: {
          kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN,
          id: "batch-sub2api-account:token:52",
          tokenId: 52,
          tokenName: "Second key",
        },
        effectiveGroup: "default",
      }),
    ])

    expect(result.map((item) => item.key)).toEqual([
      "account:batch-sub2api-account:token:51:shared-model",
      "account:batch-sub2api-account:token:52:shared-model",
    ])
    expect(result.map((item) => item.sourceIdentity)).toEqual([
      {
        kind: "account-token",
        id: "batch-sub2api-account:token:51",
        tokenId: 51,
        tokenName: "Default key",
      },
      {
        kind: "account-token",
        id: "batch-sub2api-account:token:52",
        tokenId: 52,
        tokenName: "Second key",
      },
    ])
  })

  it("skips unreadable keys without substituting another key for a scoped row", () => {
    const account = { ...createAccountFixture(), siteType: SITE_TYPES.QULINK }
    const key = (resourceId: string, secretAvailable: boolean) =>
      buildAccountKeyResourceRuntimeKey(account, {
        ref: {
          accountId: account.id,
          siteType: account.siteType,
          scopeKey: "account",
          resourceId,
        },
        label: resourceId,
        secret: "",
        status: "active",
        secretAvailable,
        modelAccess: {
          groups: null,
          allowedModelIds: ["gpt-5.6"],
          suggestedModelIds: [],
        },
      })
    const first = key("free:1", false)
    const second = key("free:2", true)
    const item = { modelId: "gpt-5.6", enableGroups: null }
    expect(pickBatchVerifyCompatibleRuntimeKey([first, second], item)).toBe(
      second,
    )
    expect(pickBatchVerifyCompatibleRuntimeKey([first], item)).toBeNull()
    expect(
      pickBatchVerifyCompatibleRuntimeKey([first, second], {
        ...item,
        sourceIdentity: {
          kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_RUNTIME_KEY,
          id: first.id,
          runtimeKeyId: first.id,
          runtimeKeyName: first.label,
        },
      }),
    ).toBeNull()
  })

  it("retains legacy row identity when inventory keys become native resources", () => {
    const account = createAccountFixture()
    const keys = [51, 52].map((id) =>
      buildAccountKeyResourceRuntimeKey(account, {
        ref: {
          accountId: account.id,
          siteType: account.siteType,
          scopeKey: "account",
          resourceId: String(id),
        },
        label: `Key ${id}`,
        secret: "sk-native",
        legacyTokenId: id,
      }),
    )
    expect(
      pickBatchVerifyCompatibleRuntimeKey(keys, {
        modelId: "shared-model",
        enableGroups: null,
        sourceIdentity: {
          kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN,
          id: "account-1:token:52",
          tokenId: 52,
          tokenName: "Second key",
        },
      }),
    ).toBe(keys[1])
  })

  it("selects the matching token for token-scoped rows", () => {
    const tokens = [
      {
        id: 51,
        status: 1,
        group: DEFAULT_MODEL_GROUP,
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
      {
        id: 52,
        status: 1,
        group: DEFAULT_MODEL_GROUP,
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ] as any

    expect(
      pickBatchVerifyCompatibleRuntimeKey(
        tokens.map((token: Partial<NewApiToken>) => runtimeKeyFromToken(token)),
        {
          modelId: "shared-model",
          enableGroups: [DEFAULT_MODEL_GROUP],
          sourceIdentity: {
            kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN,
            id: "batch-sub2api-account:token:52",
            tokenId: 52,
            tokenName: "Second key",
          },
        },
      )?.id,
    ).toBe(buildNewApiRuntimeKeyId("account-1", 52))
  })

  it("does not fall back to another compatible token for token-scoped rows", () => {
    const tokens = [
      {
        id: 51,
        status: 1,
        group: DEFAULT_MODEL_GROUP,
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
      {
        id: 52,
        status: 1,
        group: "vip",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ] as any

    expect(
      pickBatchVerifyCompatibleRuntimeKey(
        tokens.map((token: Partial<NewApiToken>) => runtimeKeyFromToken(token)),
        {
          modelId: "shared-model",
          enableGroups: [DEFAULT_MODEL_GROUP],
          sourceIdentity: {
            kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN,
            id: "batch-sub2api-account:token:53",
            tokenId: 53,
            tokenName: "Missing key",
          },
        },
      ),
    ).toBeNull()

    expect(
      pickBatchVerifyCompatibleRuntimeKey(
        tokens.map((token: Partial<NewApiToken>) => runtimeKeyFromToken(token)),
        {
          modelId: "shared-model",
          enableGroups: [DEFAULT_MODEL_GROUP],
          sourceIdentity: {
            kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN,
            id: "batch-sub2api-account:token:52",
            tokenId: 52,
            tokenName: "VIP key",
          },
        },
      ),
    ).toBeNull()
  })

  it("uses the row's usable action groups instead of raw supported groups", () => {
    const destructuredSource0 = createBatchVerifyModelItems([
      createCalculatedModelItem({
        model: {
          enable_groups: [DEFAULT_MODEL_GROUP, "vip"],
        },
        groupContext: {
          supportedGroups: [DEFAULT_MODEL_GROUP, "vip"],
          usableGroups: [DEFAULT_MODEL_GROUP],
          priceableGroups: [DEFAULT_MODEL_GROUP],
        },
        activeGroupContext: {
          activeUsableGroups: [DEFAULT_MODEL_GROUP],
          activePriceableGroups: [DEFAULT_MODEL_GROUP],
          actionGroups: [DEFAULT_MODEL_GROUP],
        },
      }),
    ])
    const [item] = [atIndex(destructuredSource0, 0)]

    expect(item.enableGroups).toEqual([DEFAULT_MODEL_GROUP])
  })

  it("preserves an empty action scope when group access is unknown", () => {
    const destructuredSource1 = createBatchVerifyModelItems([
      createCalculatedModelItem({
        groupContext: {
          accessState: MODEL_GROUP_ACCESS_STATES.UNKNOWN,
          usableGroups: [],
          priceableGroups: [],
        },
        activeGroupContext: {
          activeUsableGroups: [],
          activePriceableGroups: [],
          actionGroups: [],
        },
      }),
    ])
    const [item] = [atIndex(destructuredSource1, 0)]

    expect(item.enableGroups).toEqual([])
  })

  it("keeps verification unrestricted when groups are not applicable", () => {
    const destructuredSource2 = createBatchVerifyModelItems([
      createCalculatedModelItem({
        groupContext: {
          accessState: MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE,
          supportedGroups: [],
          usableGroups: [],
          priceableGroups: [],
        },
        activeGroupContext: {
          activeUsableGroups: [],
          activePriceableGroups: [],
          actionGroups: [],
        },
      }),
    ])
    const [item] = [atIndex(destructuredSource2, 0)]

    expect(item.enableGroups).toBeNull()
  })

  it("narrows verification group metadata and token selection to the row's effective group", () => {
    const destructuredSource3 = createBatchVerifyModelItems([
      createCalculatedModelItem({
        model: {
          enable_groups: [DEFAULT_MODEL_GROUP, "vip"],
        },
        groupContext: {
          supportedGroups: [DEFAULT_MODEL_GROUP, "vip"],
          usableGroups: [DEFAULT_MODEL_GROUP, "vip"],
          priceableGroups: [DEFAULT_MODEL_GROUP, "vip"],
        },
        activeGroupContext: {
          activeUsableGroups: [DEFAULT_MODEL_GROUP, "vip"],
          activePriceableGroups: [DEFAULT_MODEL_GROUP, "vip"],
          actionGroups: ["vip"],
        },
        effectiveGroup: "vip",
      }),
    ])
    const [item] = [atIndex(destructuredSource3, 0)]

    expect(item.enableGroups).toEqual(["vip"])
    expect(
      pickBatchVerifyCompatibleRuntimeKey(
        [
          {
            id: 1,
            status: 1,
            group: DEFAULT_MODEL_GROUP,
            model_limits_enabled: false,
            model_limits: "",
            models: "",
          },
          {
            id: 2,
            status: 1,
            group: "vip",
            model_limits_enabled: false,
            model_limits: "",
            models: "",
          },
        ].map((token) => runtimeKeyFromToken(token)),
        item,
      )?.id,
    ).toBe(buildNewApiRuntimeKeyId("account-1", 2))
  })

  it("selects a New API auto-group token for a model in its configured groups", () => {
    const item = atIndex(
      createBatchVerifyModelItems([
        createCalculatedModelItem({
          model: { model_name: "gpt-4o", enable_groups: ["vip"] },
          groupContext: {
            supportedGroups: ["vip"],
            usableGroups: ["vip"],
            priceableGroups: ["vip"],
          },
          activeGroupContext: {
            activeUsableGroups: ["vip"],
            activePriceableGroups: ["vip"],
            actionGroups: ["vip"],
          },
        }),
      ]),
      0,
    )

    expect(
      pickBatchVerifyCompatibleRuntimeKey(
        [runtimeKeyFromToken({ group: "auto", auto_groups: ["vip"] })],
        item,
      ),
    ).not.toBeNull()
  })

  it.each([false, true])(
    "uses the compatible VIP verification key with cross-group retry (reversed %s)",
    (reversed) => {
      const auto = runtimeKeyFromToken({
        id: 1,
        group: "auto",
        auto_groups: ["fast"],
        cross_group_retry: true,
      })
      const vip = runtimeKeyFromToken({ id: 2, group: "vip" })
      const item = { modelId: "gpt-4o", enableGroups: ["vip"] }
      expect(
        pickBatchVerifyCompatibleRuntimeKey(
          reversed ? [vip, auto] : [auto, vip],
          item,
        )?.id,
      ).toBe(vip.id)
    },
  )

  it.each([false, true])(
    "prefers a known VIP key over an inherited auto key (reversed %s)",
    (reversed) => {
      const auto = runtimeKeyFromToken({
        id: 1,
        group: "auto",
        auto_groups: null,
      })
      const vip = runtimeKeyFromToken({ id: 2, group: "vip" })
      const item = { modelId: "gpt-4o", enableGroups: ["vip"] }

      expect(
        pickBatchVerifyCompatibleRuntimeKey(
          reversed ? [vip, auto] : [auto, vip],
          item,
        )?.id,
      ).toBe(vip.id)
    },
  )

  it("omits rows whose source cannot provide verification credentials", () => {
    const supportedSource = createAccountSource(
      createAccountFixture("supported-account"),
    )
    const unsupportedSource = {
      ...createAccountSource(createAccountFixture("unsupported-account")),
      capabilities: {
        ...supportedSource.capabilities,
        supportsBatchCredentialVerification: false,
      },
    }

    const result = createBatchVerifyModelItems([
      createCalculatedModelItem({
        source: supportedSource,
      }),
      createCalculatedModelItem({
        model: { model_name: "gpt-unavailable" },
        source: unsupportedSource,
      }),
    ])

    expect(result.map((item) => item.key)).toEqual([
      "account:supported-account:gpt-4o",
    ])
  })

  it.each([
    {
      modelId: "custom-deployment",
      supportedEndpointTypes: ["responses"],
      expected: API_TYPES.OPENAI,
    },
    {
      modelId: "claude-alias",
      supportedEndpointTypes: ["/v1/responses"],
      expected: API_TYPES.OPENAI,
    },
    {
      modelId: "custom-deployment",
      supportedEndpointTypes: ["/v1beta/models/custom:embedContent"],
      expected: API_TYPES.GOOGLE,
    },
    {
      modelId: "claude-alias",
      supportedEndpointTypes: ["openai"],
      expected: API_TYPES.OPENAI_COMPATIBLE,
    },
    {
      modelId: "gemini-alias",
      supportedEndpointTypes: ["/v1/chat/completions"],
      expected: API_TYPES.OPENAI_COMPATIBLE,
    },
    {
      modelId: "custom-deployment",
      supportedEndpointTypes: ["anthropic"],
      expected: API_TYPES.ANTHROPIC,
    },
    {
      modelId: "custom-deployment",
      supportedEndpointTypes: ["gemini"],
      expected: API_TYPES.GOOGLE,
    },
    {
      modelId: "claude-alias",
      supportedEndpointTypes: ["anthropic", "chat"],
      expected: API_TYPES.OPENAI_COMPATIBLE,
    },
  ])(
    "uses declared endpoints before model names for $modelId",
    ({ modelId, supportedEndpointTypes, expected }) => {
      expect(
        resolveBatchVerifyApiType(
          MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES.AUTO,
          modelId,
          { supportedEndpointTypes },
        ),
      ).toBe(expected)
    },
  )

  it("keeps explicit profile and user protocol choices ahead of inferred defaults", () => {
    expect(
      resolveBatchVerifyApiType(
        MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES.AUTO,
        "claude-alias",
        {
          apiType: API_TYPES.OPENAI_COMPATIBLE,
          supportedEndpointTypes: ["anthropic"],
        },
      ),
    ).toBe(API_TYPES.OPENAI_COMPATIBLE)
    expect(
      resolveBatchVerifyApiType(API_TYPES.GOOGLE, "claude-alias", {
        apiType: API_TYPES.OPENAI_COMPATIBLE,
      }),
    ).toBe(API_TYPES.GOOGLE)
  })

  it("uses model names only when no protocol facts are supplied", () => {
    expect(
      resolveBatchVerifyApiType(
        MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES.AUTO,
        "claude-3-5-sonnet",
      ),
    ).toBe(API_TYPES.ANTHROPIC)
    expect(
      resolveBatchVerifyApiType(
        MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES.AUTO,
        "gemini-2.5-flash",
      ),
    ).toBe(API_TYPES.GOOGLE)
    expect(
      resolveBatchVerifyApiType(
        MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES.AUTO,
        "gpt-4o-mini",
      ),
    ).toBe(API_TYPES.OPENAI_COMPATIBLE)
    expect(resolveBatchVerifyApiType(API_TYPES.OPENAI, "gpt-4o-mini")).toBe(
      API_TYPES.OPENAI,
    )
  })

  it("selects the first enabled token compatible with model and group", () => {
    const tokens = [
      {
        id: 1,
        status: 0,
        group: DEFAULT_MODEL_GROUP,
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
      {
        id: 2,
        status: 1,
        group: "vip",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
      {
        id: 3,
        status: 1,
        group: DEFAULT_MODEL_GROUP,
        model_limits_enabled: true,
        model_limits: "gpt-4o-mini",
        models: "",
      },
      {
        id: 4,
        status: 1,
        group: DEFAULT_MODEL_GROUP,
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ] as any

    expect(
      pickBatchVerifyCompatibleRuntimeKey(
        tokens.map((token: Partial<NewApiToken>) => runtimeKeyFromToken(token)),
        {
          modelId: "gpt-4o-mini",
          enableGroups: [DEFAULT_MODEL_GROUP],
        },
      )?.id,
    ).toBe(buildNewApiRuntimeKeyId("account-1", 3))
  })

  it("selects an enabled token when model group metadata is unavailable", () => {
    const tokens = [
      {
        id: 1,
        status: 1,
        group: "vip",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ] as any

    expect(
      pickBatchVerifyCompatibleRuntimeKey(
        tokens.map((token: Partial<NewApiToken>) => runtimeKeyFromToken(token)),
        {
          modelId: "gpt-4o-mini",
          enableGroups: null,
        },
      )?.id,
    ).toBe(buildNewApiRuntimeKeyId("account-1", 1))
  })

  it("returns null when no enabled token is model-compatible", () => {
    const tokens = [
      {
        id: 1,
        status: 1,
        group: "vip",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ] as any

    expect(
      pickBatchVerifyCompatibleRuntimeKey(
        tokens.map((token: Partial<NewApiToken>) => runtimeKeyFromToken(token)),
        {
          modelId: "gpt-4o-mini",
          enableGroups: [DEFAULT_MODEL_GROUP],
        },
      ),
    ).toBeNull()
  })

  it("selects a matching service-credential runtime key without token group filtering", () => {
    const runtimeKey = buildServiceCredentialRuntimeKey(
      buildAccountRuntimeKeyAccount({
        ...createAccountFixture("acc-1"),
        siteType: SITE_TYPES.SHAREDCHAT,
      }),
      {
        kind: "singleton_service_key",
        service: "codex",
        label: "Codex",
        key: "sk-service",
        isAuthenticated: true,
        baseUrl: "https://runtime.example.invalid",
      },
    )

    expect(
      pickBatchVerifyCompatibleRuntimeKey([runtimeKey], {
        modelId: "vip-only-model",
        enableGroups: ["vip"],
        sourceIdentity: {
          kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_RUNTIME_KEY,
          id: "acc-1:runtime-key:service_credential:acc-1:codex",
          runtimeKeyId: "service_credential:acc-1:codex",
          runtimeKeyName: "Codex",
        },
      }),
    ).toBe(runtimeKey)

    expect(
      pickBatchVerifyCompatibleRuntimeKey([runtimeKey], {
        modelId: "empty-groups-model",
        enableGroups: [],
        sourceIdentity: {
          kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_RUNTIME_KEY,
          id: "acc-1:runtime-key:service_credential:acc-1:codex",
          runtimeKeyId: "service_credential:acc-1:codex",
          runtimeKeyName: "Codex",
        },
      }),
    ).toBe(runtimeKey)
  })

  it("keeps account-token runtime keys constrained by token compatibility", () => {
    const runtimeKeys = [
      {
        id: "account_token:acc-1:1",
        source: "account_token",
        label: "Default key",
        secret: "sk-default",
        status: "active",
        tokenId: 1,
        token: {
          id: 1,
          name: "Default key",
          key: "sk-default",
          status: 1,
          group: DEFAULT_MODEL_GROUP,
          model_limits_enabled: false,
          model_limits: "",
          models: "",
        },
      },
      {
        id: "account_token:acc-1:2",
        source: "account_token",
        label: "VIP key",
        secret: "sk-vip",
        status: "active",
        tokenId: 2,
        token: {
          id: 2,
          name: "VIP key",
          key: "sk-vip",
          status: 1,
          group: "vip",
          model_limits_enabled: false,
          model_limits: "",
          models: "",
        },
      },
    ].map((entry) =>
      runtimeKeyFromToken(entry.token, createAccountFixture("acc-1")),
    )

    expect(
      pickBatchVerifyCompatibleRuntimeKey(runtimeKeys, {
        modelId: "shared-model",
        enableGroups: [DEFAULT_MODEL_GROUP],
        sourceIdentity: {
          kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_RUNTIME_KEY,
          id: `acc-1:runtime-key:${atIndex(runtimeKeys, 1).id}`,
          runtimeKeyId: atIndex(runtimeKeys, 1).id,
          runtimeKeyName: "VIP key",
        },
      }),
    ).toBeNull()

    expect(
      pickBatchVerifyCompatibleRuntimeKey(runtimeKeys, {
        modelId: "shared-model",
        enableGroups: ["vip"],
        sourceIdentity: {
          kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_RUNTIME_KEY,
          id: `acc-1:runtime-key:${atIndex(runtimeKeys, 1).id}`,
          runtimeKeyId: atIndex(runtimeKeys, 1).id,
          runtimeKeyName: "VIP key",
        },
      }),
    ).toBe(runtimeKeys[1])
  })

  it("does not substitute another resource for a removed runtime key", () => {
    const key = buildAccountKeyResourceRuntimeKey(createAccountFixture(), {
      ref: {
        accountId: "acc-1",
        siteType: SITE_TYPES.NEW_API,
        scopeKey: "account",
        resourceId: "remaining",
      },
      label: "Remaining",
      secret: "sk-remaining",
      status: "active",
    })
    const item = { modelId: "model", enableGroups: null }
    expect(pickBatchVerifyCompatibleRuntimeKey([key], item)).toBe(key)
    expect(
      pickBatchVerifyCompatibleRuntimeKey([key], {
        ...item,
        sourceIdentity: {
          kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_RUNTIME_KEY,
          id: "gone",
          runtimeKeyId: "gone",
          runtimeKeyName: "Gone",
        },
      }),
    ).toBeNull()
  })

  it("preserves exact matching for legacy account-token source identities", () => {
    const runtimeKeys = [
      {
        id: "account_token:acc-1:51",
        source: "account_token",
        label: "First key",
        secret: "sk-first",
        status: "active",
        tokenId: 51,
        token: {
          id: 51,
          name: "First key",
          key: "sk-first",
          status: 1,
          group: DEFAULT_MODEL_GROUP,
          model_limits_enabled: false,
          model_limits: "",
          models: "",
        },
      },
      {
        id: "account_token:acc-1:52",
        source: "account_token",
        label: "Second key",
        secret: "sk-second",
        status: "active",
        tokenId: 52,
        token: {
          id: 52,
          name: "Second key",
          key: "sk-second",
          status: 1,
          group: DEFAULT_MODEL_GROUP,
          model_limits_enabled: false,
          model_limits: "",
          models: "",
        },
      },
    ].map((entry) =>
      runtimeKeyFromToken(entry.token, createAccountFixture("acc-1")),
    )

    expect(
      pickBatchVerifyCompatibleRuntimeKey(runtimeKeys, {
        modelId: "shared-model",
        enableGroups: [DEFAULT_MODEL_GROUP],
        sourceIdentity: {
          kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN,
          id: "acc-1:token:52",
          tokenId: 52,
          tokenName: "Second key",
        },
      }),
    ).toBe(runtimeKeys[1])

    expect(
      pickBatchVerifyCompatibleRuntimeKey(runtimeKeys, {
        modelId: "shared-model",
        enableGroups: [DEFAULT_MODEL_GROUP],
        sourceIdentity: {
          kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN,
          id: "acc-1:token:53",
          tokenId: 53,
          tokenName: "Missing key",
        },
      }),
    ).toBeNull()
  })
})

describe("favorites before catalog selection", () => {
  it("requires an explicit account and key for a current shared provider quote", () => {
    const account = { ...createAccountFixture(), siteType: SITE_TYPES.APIONE }
    const row = createCalculatedModelItem({
      source: createAccountSource(account),
    })
    expect(
      createFavoriteTestItems("gpt-4o", [row], undefined, [account]),
    ).toEqual([])
  })

  it.each([true, false])(
    "preserves account identity and discards a stale test quotation time (stale=%s)",
    (stale) => {
      const account = createAccountFixture("acct")
      const row = createCalculatedModelItem({
        source: createAccountSource(account),
      })
      const [current] = createFavoriteTestItems(
        "gpt-4o",
        [row],
        {
          modelId: "gpt-4o",
          capturedAt: 123,
          sources: [
            { id: "account:acct:", name: "Saved", accountId: "acct", stale },
          ],
        },
        [account],
      )
      expect(current?.favorite?.quotedAt).toBe(stale ? undefined : 123)
      const [saved] = createFavoriteTestItems(
        "gpt-4o",
        [],
        {
          modelId: "gpt-4o",
          capturedAt: 123,
          sources: [
            { id: "account:acct:", name: "Saved", accountId: "acct", stale },
          ],
        },
        [account],
      )
      expect(saved?.favorite?.quotedAt).toBe(stale ? undefined : 123)
      expect(saved?.sourceIdentity).toMatchObject({
        kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT,
      })
      expect(saved?.favorite?.chooseFrom).toBeUndefined()
    },
  )

  it("does not reinterpret an unknown saved source as an account source", () => {
    const account = createAccountFixture("acct")
    expect(
      createFavoriteTestItems(
        "gpt-4o",
        [],
        {
          modelId: "gpt-4o",
          sources: [
            { id: "unknown:", accountId: "acct", name: "Saved", stale: false },
          ],
        },
        [account],
      ),
    ).toEqual([])
  })

  it("ignores a manual row if its account has since been removed", () => {
    expect(
      createFavoriteTestItems(
        "gpt-4o",
        [createCalculatedModelItem()],
        undefined,
        [],
      ),
    ).toEqual([])
  })
  it("respects a shared row that explicitly disallows verification", () => {
    const account = { ...createAccountFixture(), siteType: SITE_TYPES.APIONE }
    const source = createAccountSource(account)
    source.capabilities = {
      ...source.capabilities,
      supportsBatchCredentialVerification: false,
    }
    const row = createCalculatedModelItem({ source })
    expect(
      createFavoriteTestItems(
        "gpt-4o",
        [row],
        {
          modelId: "gpt-4o",
          sources: [
            {
              id: "provider-catalog:" + SITE_TYPES.APIONE + ":",
              name: "APIONE",
              stale: false,
            },
          ],
        },
        [account],
      ),
    ).toEqual([])
  })
  it("deduplicates duplicate current rows from the same account", () => {
    const account = createAccountFixture("acct")
    const row = createCalculatedModelItem({
      source: createAccountSource(account),
    })

    expect(
      createFavoriteTestItems("gpt-4o", [row, row], undefined, [account]),
    ).toHaveLength(1)
  })
  it("keeps a saved key scoped to the same account, even when the key disappears", () => {
    const account = {
      ...createAccountFixture("acct"),
      siteType: SITE_TYPES.SUB2API,
    }
    const first = runtimeKeyFromToken({ id: 1 }, account)
    const chosen = runtimeKeyFromToken({ id: 2 }, account)
    const targets = createFavoriteTestItems(
      "terra",
      [],
      {
        modelId: "terra",
        capturedAt: 123,
        sources: [
          {
            id: "acct:default",
            accountId: "acct",
            name: "Plaza",
            stale: false,
            group: "default",
          },
          {
            id: `acct:runtime-key:${chosen.id}:default`,
            accountId: "acct",
            name: "Old name",
            stale: false,
            group: "default",
          },
        ],
      },
      [account],
    )
    expect(targets).toHaveLength(1)
    const target = atIndex(targets, 0)
    expect(
      selectBatchVerifyRuntimeKeys([first, chosen], target).defaultRuntimeKey,
    ).toBe(chosen)
    expect(
      selectBatchVerifyRuntimeKeys([first], target).defaultRuntimeKey,
    ).toBeNull()
    expect(target.favorite).toMatchObject({ group: "default", quotedAt: 123 })
  })
  it.each([
    {
      label: "a legacy token identity",
      account: createAccountFixture("acct"),
      id: "acct:token:53",
      identity: {
        kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN,
        id: "acct:token:53",
        tokenId: 53,
      },
    },
    {
      label: "a personalized catalog identity",
      account: {
        ...createAccountFixture("acct"),
        siteType: SITE_TYPES.APIONE,
      },
      id: "personalized-catalog:acct",
      identity: {
        kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.PERSONALIZED_CATALOG,
        id: "personalized-catalog:acct",
        accountId: "acct",
      },
    },
  ])("restores $label from a saved quote", ({ account, id, identity }) => {
    const [target] = createFavoriteTestItems(
      "terra",
      [],
      {
        modelId: "terra",
        capturedAt: 123,
        sources: [
          { id, accountId: account.id, name: "Saved source", stale: false },
        ],
      },
      [account],
    )

    expect(target).toMatchObject({
      sourceIdentity: identity,
      favorite: { quotedAt: 123 },
    })
  })
  it("does not use names, deleted accounts, or a catalog-only route as identity", () => {
    const account = {
      ...createAccountFixture(),
      siteType: SITE_TYPES.RIGHT_CODE,
    }
    expect(
      createFavoriteTestItems(
        "terra",
        [],
        {
          modelId: "terra",
          sources: [undefined, "deleted", account.id].map((accountId) => ({
            id: (accountId ?? "legacy") + ":",
            name: account.name,
            accountId,
            stale: false,
          })),
        },
        [account],
      ),
    ).toEqual([])
  })
})
