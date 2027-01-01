import { createInstance, type TFunction } from "i18next"
import { describe, expect, it } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import {
  getAccountKeyResourceCardAdapter,
  getAccountKeyScopeMessages,
  shouldShowAccountKeyScopeSelector,
} from "~/features/KeyManagement/presentation/accountKeyResourcePresentation"
import { formatKeyFinancialFact } from "~/features/KeyManagement/presentation/keyBudgetPresentation"
import {
  KEY_RESOURCE_CARD_STATUSES,
  KEY_RESOURCE_FACT_LAYOUTS,
} from "~/features/KeyManagement/presentation/keyResourceCard"
import {
  getKeyResourcePresentationPolicy,
  KEY_RESOURCE_CARD_KINDS,
} from "~/features/KeyManagement/presentation/keyResourcePresentationPolicy"
import { buildNewApiFamilyFields } from "~/features/KeyManagement/presentation/newApiFamilyKeyResourceFieldPolicy"
import { openRouterKeyResourceCardAdapter } from "~/features/KeyManagement/presentation/openRouterKeyResourceCard"
import {
  KEY_MANAGEMENT_DISPLAY_ROW_KINDS,
  type NativeKeyManagementRow,
} from "~/features/KeyManagement/types"
import { getResourceFieldOptionLabel } from "~/features/ResourceEditor/model/resourceFieldPolicy"
import enKeyManagement from "~/locales/en/keyManagement.json"
import { balancePosition } from "~/services/amounts/balance"
import {
  ASSET_KINDS,
  BUDGET_AMOUNT_FIELDS,
  BUDGET_LIMIT_STATES,
  BUDGET_PERIODS,
  BUDGET_WINDOW_KINDS,
} from "~/services/amounts/financialConstants"
import { keyBudgetFact } from "~/services/apiAdapters/accountKeyResources/budgetFacts"
import {
  ACCOUNT_KEY_DETAIL_AVAILABILITIES,
  ACCOUNT_KEY_DISPLAY_FACT_KINDS,
  ACCOUNT_KEY_EXPIRY_STATES,
  ACCOUNT_KEY_GROUP_EMPTY_VALUES,
  ACCOUNT_KEY_PERMISSION_ROLES,
  ACCOUNT_KEY_RESOURCE_STATUSES,
  ACCOUNT_KEY_RESTRICTION_ROLES,
  type AccountKeyResourceStatus,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { RESOURCE_DISPLAY_FACT_KINDS } from "~/services/apiAdapters/contracts/resourceNative"
import { createPointsKeyEditor } from "~/services/apiAdapters/newApi/keys/qulinkEditor"
import {
  POINTS_KEY_FIELDS,
  POINTS_KEY_STRATEGIES,
} from "~/services/apiAdapters/newApi/keys/qulinkKeyFields"
import {
  NOFXONE_KEY_FIELDS,
  NOFXONE_POINTS_ASSET,
} from "~/services/apiService/nofxone/constants"
import { formatLocaleDateTime } from "~/utils/core/formatters"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const fixtureBudget = (
  input: Omit<Parameters<typeof keyBudgetFact>[2], "operation">,
) =>
  keyBudgetFact(
    {
      accountId: "a",
      siteType: SITE_TYPES.NEW_API,
      scopeKey: "account",
      resourceId: "1",
    },
    { authority: "https://fixture.example", observedAt: 1 },
    { operation: "fixture", ...input },
  )

const t = ((key: string) => key) as TFunction

it("uses native account-key facts for NofxOne instead of hiding its group and points quota", () => {
  const policy = getKeyResourcePresentationPolicy(SITE_TYPES.NOFXONE)
  const row = {
    kind: KEY_MANAGEMENT_DISPLAY_ROW_KINDS.AccountKeyResource,
    rowKey: "nofxone-key",
    accountId: "user-1",
    accountName: "NofxOne",
    scopeName: "NofxOne",
    facts: {
      ref: {
        accountId: "user-1",
        siteType: SITE_TYPES.NOFXONE,
        scopeKey: "account",
        resourceId: "1",
      },
      displayName: "Project key",
      maskedLabel: "secret…last",
      status: ACCOUNT_KEY_RESOURCE_STATUSES.Disabled,
      detailAvailability: ACCOUNT_KEY_DETAIL_AVAILABILITIES.Complete,
      displayFacts: [
        fixtureBudget({
          fieldId: NOFXONE_KEY_FIELDS.Quota,
          asset: NOFXONE_POINTS_ASSET,
          limitState: BUDGET_LIMIT_STATES.Unconfigured,
          window: { kind: BUDGET_WINDOW_KINDS.Lifetime },
        }),
        {
          fieldId: "group",
          kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Group,
          value: "GPT group",
          emptyValue: ACCOUNT_KEY_GROUP_EMPTY_VALUES.AccountGroup,
        },
      ],
      fields: [],
      actions: { canUpdate: false, canDelete: false },
    },
  } as NativeKeyManagementRow

  const card = getAccountKeyResourceCardAdapter(
    SITE_TYPES.NOFXONE,
  ).buildPresentation(row, t, { hasAssociatedSecret: true })

  expect(card.summaryFacts.map((f) => f.id)).toEqual([
    "group",
    NOFXONE_KEY_FIELDS.Quota,
  ])
  expect(card.summaryFacts[1]).toMatchObject({
    budget: { limitState: BUDGET_LIMIT_STATES.Unconfigured },
  })
  expect(card.summaryFacts[1]).not.toHaveProperty("layout")
  expect(card.detailFacts.map((f) => f.id)).toEqual([NOFXONE_KEY_FIELDS.Quota])
  const withLimit = getAccountKeyResourceCardAdapter(
    SITE_TYPES.NOFXONE,
  ).buildPresentation(
    {
      ...row,
      facts: {
        ...row.facts,
        displayFacts: [
          ...row.facts.displayFacts!,
          {
            fieldId: NOFXONE_KEY_FIELDS.Expiry,
            kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Expiry,
            timestampMs: ACCOUNT_KEY_EXPIRY_STATES.Never,
          },
          ...(
            [
              [NOFXONE_KEY_FIELDS.FiveHours, BUDGET_PERIODS.FiveHours],
              [NOFXONE_KEY_FIELDS.Day, BUDGET_PERIODS.Day],
              [NOFXONE_KEY_FIELDS.Week, BUDGET_PERIODS.Week],
            ] as const
          ).map(([fieldId, period]) =>
            fixtureBudget({
              fieldId,
              asset: NOFXONE_POINTS_ASSET,
              limitState: BUDGET_LIMIT_STATES.Finite,
              limit: "12",
              window: {
                kind: BUDGET_WINDOW_KINDS.Unknown,
                period,
              },
            }),
          ),
        ],
      },
    },
    t,
    { hasAssociatedSecret: false },
  )
  expect(withLimit.summaryFacts.map((f) => f.id)).toEqual([
    "group",
    NOFXONE_KEY_FIELDS.Expiry,
    NOFXONE_KEY_FIELDS.Quota,
  ])
  expect(withLimit.detailFacts.map((f) => f.id)).toEqual([
    NOFXONE_KEY_FIELDS.Quota,
    NOFXONE_KEY_FIELDS.FiveHours,
    NOFXONE_KEY_FIELDS.Day,
    NOFXONE_KEY_FIELDS.Week,
  ])
  expect(withLimit.detailFacts.slice(1).map((f) => f.label)).toEqual([
    "keyManagement:financial.period.5h",
    "keyManagement:financial.period.day",
    "keyManagement:financial.period.week",
  ])
  expect(policy.card).toBe(KEY_RESOURCE_CARD_KINDS.Native)
  expect(policy.createUnavailableReason?.(t)).toBe(
    "keyManagement:native.editor.nofxone.createUnavailable",
  )
  expect(card.contextFact).toMatchObject({
    label: "keyManagement:keyDetails.group",
    value: "GPT group",
  })

  const incompleteWithoutBudget = getAccountKeyResourceCardAdapter(
    SITE_TYPES.NOFXONE,
  ).buildPresentation(
    {
      ...row,
      facts: {
        ...row.facts,
        detailAvailability: undefined,
        displayFacts: [],
        fields: [
          {
            fieldId: NOFXONE_KEY_FIELDS.Quota,
            kind: RESOURCE_DISPLAY_FACT_KINDS.Text,
            value: "quota unavailable",
          },
        ],
      },
    },
    t,
    { hasAssociatedSecret: false },
  )
  expect(incompleteWithoutBudget.summaryFacts).toContainEqual(
    expect.objectContaining({
      id: NOFXONE_KEY_FIELDS.Quota,
      value: "quota unavailable",
    }),
  )
  expect(
    incompleteWithoutBudget.summaryFacts.find(
      (fact) => fact.id === NOFXONE_KEY_FIELDS.Quota,
    ),
  ).not.toHaveProperty("preserveExactBudgetSummary")

  const differentBudget = keyBudgetFact(
    {
      accountId: "user-1",
      siteType: SITE_TYPES.NOFXONE,
      scopeKey: "account",
      resourceId: "1",
    },
    { authority: "https://fixture.example", observedAt: 1 },
    {
      fieldId: NOFXONE_KEY_FIELDS.Day,
      operation: "fixture",
      asset: NOFXONE_POINTS_ASSET,
      limitState: BUDGET_LIMIT_STATES.Finite,
      limit: "12",
      window: { kind: BUDGET_WINDOW_KINDS.Unknown, period: BUDGET_PERIODS.Day },
    },
  )
  const differentBudgetCard = getAccountKeyResourceCardAdapter(
    SITE_TYPES.NOFXONE,
  ).buildPresentation(
    {
      ...row,
      facts: {
        ...row.facts,
        detailAvailability: undefined,
        displayFacts: [differentBudget],
        fields: [],
      },
    },
    t,
    { hasAssociatedSecret: false },
  )
  expect(differentBudgetCard.summaryFacts[0]).toMatchObject({
    id: NOFXONE_KEY_FIELDS.Day,
    budget: expect.anything(),
  })
  expect(differentBudgetCard.summaryFacts[0]).not.toHaveProperty(
    "preserveExactBudgetSummary",
  )

  const genericBudgetCard = getAccountKeyResourceCardAdapter(
    SITE_TYPES.NEW_API,
  ).buildPresentation(
    {
      ...row,
      facts: {
        ...row.facts,
        ref: { ...row.facts.ref, siteType: SITE_TYPES.NEW_API },
        detailAvailability: undefined,
        displayFacts: [
          fixtureBudget({
            fieldId: "generic",
            asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
            limitState: BUDGET_LIMIT_STATES.Finite,
            limit: 12,
          }),
        ],
        fields: [],
      },
    },
    t,
    { hasAssociatedSecret: false },
  )
  expect(genericBudgetCard.summaryFacts[0]).toMatchObject({
    id: "generic",
    budget: expect.anything(),
  })
  expect(genericBudgetCard.summaryFacts[0]).not.toHaveProperty(
    "preserveExactBudgetSummary",
  )
})

it("renders a localized budget period from the extracted application resources", async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: "en",
    resources: { en: { keyManagement: enKeyManagement } },
  })
  const fact = fixtureBudget({
    fieldId: "monthly",
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
    limitState: BUDGET_LIMIT_STATES.Finite,
    window: {
      kind: BUDGET_WINDOW_KINDS.Periodic,
      period: BUDGET_PERIODS.Month,
    },
    limit: 25,
  })
  expect(formatKeyFinancialFact(fact, i18n.t)).toContain("Monthly")
})

it("labels Dahl's funded key Tokens as an allocation", () => {
  const ref = {
    accountId: "a",
    siteType: SITE_TYPES.DAHL,
    scopeKey: "account",
    resourceId: "1",
  }
  const basis = fixtureBudget({
    fieldId: "test",
    asset: { kind: "currency", code: "USD" },
    limitState: BUDGET_LIMIT_STATES.Finite,
    limit: "1",
  }).budget
  const source = basis.limit.source
  const position = balancePosition({
    id: "funded-key",
    asset: {
      kind: "quota",
      id: "dahl:tokens",
      label: "Token",
      displayScale: 1,
      displayLabel: "Token",
    },
    scope: basis.scope,
    value: "25.5",
    observedAt: 1,
    source,
  })

  expect(
    getAccountKeyResourceCardAdapter(SITE_TYPES.DAHL).buildDetailFacts(
      {
        ref,
        displayName: "Funded key",
        maskedLabel: "masked",
        status: "enabled",
        actions: { canUpdate: true, canDelete: true },
        fields: [],
        displayFacts: [
          {
            kind: "allocation",
            fieldId: "available_tokens",
            position,
            parent: {
              id: "total",
              collectionKey: "/v1/account",
              scope: basis.scope,
              source,
            },
          },
        ],
      },
      t,
    ),
  ).toEqual([
    {
      id: "available_tokens",
      label: "keyManagement:financial.allocation",
      value: "25.5 Token",
    },
  ])
})

it("labels NanoGPT provider limits in key details and explains missing management configuration", () => {
  const details = getAccountKeyResourceCardAdapter(
    SITE_TYPES.NANOGPT,
  ).buildDetailFacts(
    {
      ref: {
        accountId: "nano",
        siteType: SITE_TYPES.NANOGPT,
        scopeKey: "account",
        resourceId: "17",
      },
      displayName: "fixture",
      maskedLabel: "#17",
      status: "enabled",
      actions: { canUpdate: true, canDelete: true },
      fields: [
        { fieldId: "daily_usd_limit", kind: "number", value: 4 },
        { fieldId: "zdr_policy", kind: "text", value: "off" },
        { fieldId: "unknown", kind: "text", value: "hidden" },
      ],
    },
    t,
  )
  expect(details).toEqual(
    expect.arrayContaining([
      {
        id: "daily_usd_limit",
        label: "keyManagement:native.editor.nanogpt.dailySpend",
        value: "4",
      },
      {
        id: "zdr_policy",
        label: "keyManagement:native.editor.nanogpt.zdrPolicy",
        value: "off",
      },
    ]),
  )
  expect(details.some((detail) => detail.id === "unknown")).toBe(false)
  expect(
    getKeyResourcePresentationPolicy(
      SITE_TYPES.NANOGPT,
    ).createUnavailableReason?.(t),
  ).toBe("keyManagement:native.scope.nanoGptManagementOptional")
})

it.each([
  [1, "1 day"],
  [10, "10 days"],
] as const)(
  "formats APIONE inactivity for %i days",
  async (idleDays, expected) => {
    const i18n = createInstance()
    await i18n.init({
      lng: "en",
      resources: { en: { keyManagement: enKeyManagement } },
    })
    const siteType = SITE_TYPES.APIONE
    const row: NativeKeyManagementRow = {
      kind: KEY_MANAGEMENT_DISPLAY_ROW_KINDS.AccountKeyResource,
      accountId: "a",
      rowKey: "a1",
      accountName: "APIONE",
      scopeName: "Account",
      facts: {
        ref: { siteType, accountId: "a", scopeKey: "account", resourceId: "1" },
        displayName: "Personal",
        maskedLabel: "masked",
        status: "enabled",
        detailAvailability: "complete",
        displayFacts: [
          {
            fieldId: "expiresAt",
            kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Expiry,
            idleDays,
            timestampMs: null,
          },
        ],
        fields: [],
        actions: { canUpdate: true, canDelete: true },
      },
    }
    const card = getAccountKeyResourceCardAdapter(siteType).buildPresentation(
      row,
      i18n.t,
      { hasAssociatedSecret: false },
    )
    expect([...card.summaryFacts, ...card.detailFacts]).toContainEqual(
      expect.objectContaining({
        value: "After first use, expires after " + expected + " of inactivity",
      }),
    )
  },
)

it("keeps Qulink metadata actions and compact route summaries while disclosing every model in details", async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: "en",
    resources: { en: { keyManagement: enKeyManagement } },
  })
  const siteType = SITE_TYPES.QULINK
  const adapter = getAccountKeyResourceCardAdapter(siteType)
  const models = Array.from({ length: 214 }, (_, i) => "model-" + i)
  const row: NativeKeyManagementRow = {
    kind: KEY_MANAGEMENT_DISPLAY_ROW_KINDS.AccountKeyResource,
    accountId: "q",
    rowKey: "q1",
    accountName: "Qulink",
    scopeName: "Account",
    facts: {
      ref: {
        siteType,
        accountId: "q",
        scopeKey: "account",
        resourceId: "free:1",
      },
      displayName: "First",
      maskedLabel: "masked",
      status: "enabled",
      detailAvailability: "complete",
      fields: [
        {
          fieldId: POINTS_KEY_FIELDS.Strategy,
          kind: "text",
          value: POINTS_KEY_STRATEGIES.Marketplace,
        },
        {
          fieldId: POINTS_KEY_FIELDS.Preference,
          kind: "text",
          value: "price_first",
        },
      ],
      runtimeKey: {
        secretAvailable: false,
        modelAccess: {
          groups: null,
          allowedModelIds: models,
          suggestedModelIds: [],
        },
      },
      actions: { canUpdate: true, canDelete: true, canDisable: true },
    },
  }
  const card = adapter.buildPresentation(row, i18n.t, {
    hasAssociatedSecret: false,
  })
  expect(card.actions).toMatchObject({
    copySecret: false,
    verifySecret: false,
    revealSecret: false,
    exportSecret: false,
    batchSelect: false,
    edit: true,
    delete: true,
    disable: true,
  })
  expect(card.summaryFacts.map((f) => f.value)).toEqual(
    expect.arrayContaining([
      "214 models",
      expect.stringContaining("Price first"),
    ]),
  )
  expect(JSON.stringify(card.summaryFacts)).not.toContain("model-213")
  for (const [strategy, preference, label] of [
    ["marketplace", "unknown", "All points providers (auto-route)"],
    ["marketplace", "stability_first", "Success rate first"],
    ["fixed", "", "Fixed provider · seller"],
  ] as const) {
    const configured = adapter.buildPresentation(
      {
        ...row,
        facts: {
          ...row.facts,
          fields: [
            {
              fieldId: POINTS_KEY_FIELDS.Strategy,
              kind: "text",
              value: strategy,
            },
            {
              fieldId: POINTS_KEY_FIELDS.Preference,
              kind: "text",
              value: preference,
            },
            {
              fieldId: POINTS_KEY_FIELDS.Choice,
              kind: "text",
              value: "seller",
            },
          ],
        },
      },
      i18n.t,
      { hasAssociatedSecret: false },
    )
    expect(configured.summaryFacts.map((f) => f.value)).toContainEqual(
      preference === "unknown" ? label : expect.stringContaining(label),
    )
  }
  const unknownScope = adapter.buildPresentation(
    {
      ...row,
      facts: {
        ...row.facts,
        runtimeKey: {
          modelAccess: {
            groups: null,
            allowedModelIds: undefined,
            suggestedModelIds: [],
          },
        },
      },
    },
    t,
    { hasAssociatedSecret: false },
  )
  expect(unknownScope.summaryFacts).toContainEqual(
    expect.objectContaining({
      id: "modelCount",
      value: "common:labels.notAvailable",
    }),
  )
  expect(unknownScope.detailFacts.some((fact) => fact.id === "models")).toBe(
    false,
  )
  for (const details of [
    card.detailFacts,
    adapter.buildDetailFacts(row.facts, i18n.t),
  ]) {
    expect(details).toContainEqual(
      expect.objectContaining({
        value: models.join(", "),
        layout: KEY_RESOURCE_FACT_LAYOUTS.Scrollable,
      }),
    )
  }
})

it("localizes the automatic route and distinguishes Qulink providers with the same code", async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: "en",
    resources: { en: { keyManagement: enKeyManagement } },
  })
  const { fields } = createPointsKeyEditor({
    maxPoints: 1250,
    routes: ["a", "b"].map((id) => ({
      id,
      asset: "free",
      public_code: "P1",
      models: ["one", "two"],
    })),
  })
  const policy = buildNewApiFamilyFields(fields).fields.find(
    (f) => f.fieldId === POINTS_KEY_FIELDS.Route,
  )!
  expect(policy.resolveLabel?.(i18n.t)).toBe("Points provider")
  const cap = buildNewApiFamilyFields(fields).fields.find(
    (f) => f.fieldId === POINTS_KEY_FIELDS.Cap,
  )!
  expect(cap.resolveLabel?.(i18n.t)).toBe("Lifetime limit (points)")
  expect(getResourceFieldOptionLabel(policy, "removed", i18n.t)).toBe("removed")
  const field = fields.find((f) => f.fieldId === POINTS_KEY_FIELDS.Route)!
  if (!("options" in field)) throw Error("Missing provider options")
  expect(
    field.options.map(
      (o) =>
        o.displayLabel ?? getResourceFieldOptionLabel(policy, o.value, i18n.t),
    ),
  ).toEqual([
    "All points providers (auto-route)",
    "P1 · 2 models (a)",
    "P1 · 2 models (b)",
  ])
})

it("directs NanoGPT users to website verification for existing secrets", () => {
  const row: NativeKeyManagementRow = {
    kind: KEY_MANAGEMENT_DISPLAY_ROW_KINDS.AccountKeyResource,
    rowKey: "nano-key",
    accountId: "nano",
    accountName: "NanoGPT",
    scopeName: "Account",
    facts: {
      ref: {
        accountId: "nano",
        siteType: SITE_TYPES.NANOGPT,
        scopeKey: "account",
        resourceId: "17",
      },
      displayName: "Existing key",
      maskedLabel: "#17",
      status: "enabled",
      fields: [],
      actions: { canUpdate: true, canDelete: true },
    },
  }
  const adapter = getAccountKeyResourceCardAdapter(SITE_TYPES.NANOGPT)
  const card = adapter.buildPresentation(row, t, { hasAssociatedSecret: false })
  expect(card.secretAvailabilityMessage).toBe(
    "keyManagement:keyDetails.websiteVerificationSecret",
  )
  expect(card.actions.copySecret).toBe(false)
  expect(
    adapter.buildPresentation(row, t, { hasAssociatedSecret: true })
      .secretAvailabilityMessage,
  ).toBeUndefined()
})

it("explains custom, inherited and unavailable Vercel spending budgets", () => {
  const facts: NativeKeyManagementRow["facts"] = {
    ref: {
      accountId: "a",
      siteType: SITE_TYPES.VERCEL_AI_GATEWAY,
      scopeKey: "account",
      resourceId: "k",
    },
    displayName: "Key",
    maskedLabel: "masked",
    status: "enabled",
    fields: [],
    actions: { canUpdate: true, canDelete: true },
    displayFacts: [
      fixtureBudget({
        fieldId: "custom",
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        limitState: BUDGET_LIMIT_STATES.Finite,
        limit: 10,
        used: 3,
        window: {
          kind: BUDGET_WINDOW_KINDS.Periodic,
          period: BUDGET_PERIODS.Month,
        },
      }),
      fixtureBudget({
        fieldId: "default",
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        limitState: BUDGET_LIMIT_STATES.Inherited,
        limit: 20,
        window: {
          kind: BUDGET_WINDOW_KINDS.Periodic,
          period: BUDGET_PERIODS.Week,
        },
      }),
      fixtureBudget({
        fieldId: "unknown",
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        limitState: BUDGET_LIMIT_STATES.Unknown,
      }),
      fixtureBudget({
        fieldId: "none",
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        limitState: BUDGET_LIMIT_STATES.Unconfigured,
      }),
      fixtureBudget({
        fieldId: "daily",
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        limitState: BUDGET_LIMIT_STATES.Finite,
        limit: 5,
        enabled: false,
        window: {
          kind: BUDGET_WINDOW_KINDS.Periodic,
          period: BUDGET_PERIODS.Day,
        },
      }),
      {
        fieldId: "user",
        kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Attribution,
        value: "user",
      },
      {
        fieldId: "team",
        kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Attribution,
        value: "team",
      },
      {
        fieldId: "custom-attribution",
        kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Attribution,
        value: "future-value",
      },
    ],
  }
  const details = getAccountKeyResourceCardAdapter(
    SITE_TYPES.VERCEL_AI_GATEWAY,
  ).buildDetailFacts(facts, t)
  expect(details).toHaveLength(8)
  expect(details[0]?.value).toMatch(/USD\s+3/)
  expect(details[0]?.value).toMatch(/USD\s+10/)
  expect(details[1]?.value).toContain("keyManagement:financial.inherited")
  expect(details[2]?.value).toContain("common:labels.notAvailable")
  expect(details[3]?.value).toContain("keyManagement:financial.unconfigured")
  expect(details[4]?.value).toContain("keyManagement:financial.disabled")
  expect(details[4]?.value).toContain("keyManagement:financial.period.day")
  expect(details[5]?.value).toBe(
    "keyManagement:native.editor.vercelAiGateway.attribution.user",
  )
  expect(details[6]?.value).toBe(
    "keyManagement:native.editor.vercelAiGateway.attribution.team",
  )
  expect(details[7]?.value).toBe("future-value")
})

it("distinguishes account-following allowance, explicit rate limits and budget reset windows", () => {
  const facts: NativeKeyManagementRow["facts"] = {
    ref: {
      accountId: "a",
      siteType: SITE_TYPES.RELAYFOR,
      scopeKey: "default",
      resourceId: "1",
    },
    displayName: "Key",
    maskedLabel: "masked",
    status: "enabled",
    fields: [],
    actions: { canUpdate: true, canDelete: true },
    displayFacts: [
      fixtureBudget({
        fieldId: "quota",
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        limitState: BUDGET_LIMIT_STATES.Inherited,
        metric: BUDGET_AMOUNT_FIELDS.Remaining,
      }),
      {
        fieldId: "inherited",
        kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.RateLimit,
        rpm: 0,
        concurrency: 0,
      },
      {
        fieldId: "explicit",
        kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.RateLimit,
        rpm: 20,
        concurrency: 3,
      },
      ...(["5h", "day", "week", "month"] as const).map((window) =>
        fixtureBudget({
          fieldId: window,
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          limitState: BUDGET_LIMIT_STATES.Finite,
          limit: 2,
          used: 1,
          remaining: 0.8,
          reserved: 0.2,
          window:
            window === BUDGET_PERIODS.Day
              ? {
                  kind: BUDGET_WINDOW_KINDS.Periodic,
                  period: window,
                  resetsAt: Date.parse("2027-01-01T16:00:00Z"),
                }
              : { kind: BUDGET_WINDOW_KINDS.Rolling, period: window },
        }),
      ),
    ],
  }
  const details = getAccountKeyResourceCardAdapter(
    SITE_TYPES.RELAYFOR,
  ).buildDetailFacts(facts, t)
  expect(details[0]?.value).toBe("keyManagement:financial.inherited")
  expect(details[1]?.value).toBe(
    "RPM keyManagement:native.editor.followsAccount · keyManagement:native.editor.keyConcurrency: keyManagement:native.editor.followsAccount",
  )
  expect(details[2]?.value).toContain(
    "RPM 20 · keyManagement:native.editor.keyConcurrency: 3",
  )
  expect(details.slice(3).map((f) => f.label)).toEqual([
    ...Array(4).fill("keyManagement:financial.budget"),
  ])
  expect(details[3]?.value).toContain("keyManagement:financial.rolling")
  expect(details[4]?.value).toContain("keyManagement:financial.reset")
  expect(details[4]?.value).toContain(
    new Date("2027-01-01T16:00:00Z").toLocaleString(undefined, {
      timeZoneName: "short",
    }),
  )
})

it.each([
  {
    usesDefault: true,
    value: ["Openai 官渠"],
    expected: "keyManagement:keyDetails.defaultChannels (Openai 官渠)",
  },
  { usesDefault: false, value: ["Openai 官渠"], expected: "Openai 官渠" },
  {
    usesDefault: true,
    value: [],
    expected: "keyManagement:keyDetails.defaultChannels",
  },
  { usesDefault: false, value: [], expected: "common:labels.notAvailable" },
])(
  "renders billing channels independently of account groups ($expected)",
  ({ usesDefault, value, expected }) => {
    const row: NativeKeyManagementRow = {
      kind: "account-key-resource",
      rowKey: "krill",
      accountId: "a",
      accountName: "Krill",
      scopeName: "Account",
      facts: {
        ref: {
          accountId: "a",
          siteType: SITE_TYPES.KRILL,
          scopeKey: "account",
          resourceId: "1",
        },
        displayName: "Key",
        maskedLabel: "masked",
        status: "enabled",
        fields: [],
        actions: { canUpdate: true, canDelete: true },
        displayFacts: [
          {
            fieldId: "channels",
            kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Channels,
            value,
            usesDefault,
          },
        ],
      },
    }
    const card = getAccountKeyResourceCardAdapter(
      SITE_TYPES.KRILL,
    ).buildPresentation(row, t, { hasAssociatedSecret: false })
    expect(card.contextFact).toEqual({
      id: "channels",
      label: "keyManagement:keyDetails.channels",
      value: expected,
    })
    expect(JSON.stringify(card)).not.toContain("followsAccountGroup")
  },
)

it("renders spend attribution as a billing fact without inventing a group", () => {
  const row: NativeKeyManagementRow = {
    kind: "account-key-resource",
    rowKey: "vercel",
    accountId: "a",
    accountName: "Vercel AI Gateway",
    scopeName: "Account",
    facts: {
      ref: {
        accountId: "a",
        siteType: SITE_TYPES.VERCEL_AI_GATEWAY,
        scopeKey: "account",
        resourceId: "key_1",
      },
      displayName: "Production",
      maskedLabel: "vck_••••••••abc123",
      status: "enabled",
      fields: [],
      actions: { canUpdate: false, canDelete: true },
      displayFacts: [
        {
          fieldId: "spend_attribution",
          kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Attribution,
          value: "team",
        },
      ],
    },
  }
  const card = getAccountKeyResourceCardAdapter(
    SITE_TYPES.VERCEL_AI_GATEWAY,
  ).buildPresentation(row, t, { hasAssociatedSecret: false })
  // Attribution is billing metadata, not a model-access group.
  expect(card.contextFact).toBeUndefined()
  expect(card.summaryFacts).not.toContainEqual(
    expect.objectContaining({ id: "group" }),
  )
  const attribution = getAccountKeyResourceCardAdapter(
    SITE_TYPES.VERCEL_AI_GATEWAY,
  ).buildDetailFacts(row.facts, t)
  expect(attribution).toContainEqual({
    id: "spend_attribution",
    label: "keyManagement:native.editor.vercelAiGateway.spendAttribution",
    value: "keyManagement:native.editor.vercelAiGateway.attribution.team",
  })
})

it("allocates complete inventory facts to summary or additional detail without overlap", () => {
  const facts: NativeKeyManagementRow["facts"] = {
    ref: {
      accountId: "a",
      siteType: SITE_TYPES.DAHL,
      scopeKey: "default",
      resourceId: "7",
    },
    detailAvailability: ACCOUNT_KEY_DETAIL_AVAILABILITIES.Complete,
    displayName: "Key",
    maskedLabel: "masked",
    status: "enabled",
    actions: { canUpdate: true, canDelete: true },
    fields: [],
    displayFacts: [
      fixtureBudget({
        fieldId: "credits",
        asset: {
          kind: ASSET_KINDS.Quota,
          id: "fixture:credits",
          label: "Credits",
          displayLabel: "Credits",
          displayScale: 1,
        },
        limitState: BUDGET_LIMIT_STATES.Finite,
        remaining: 100,
        metric: BUDGET_AMOUNT_FIELDS.Remaining,
      }),
      fixtureBudget({
        fieldId: "used",
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        limitState: BUDGET_LIMIT_STATES.Unknown,
        used: 1,
        metric: BUDGET_AMOUNT_FIELDS.Used,
      }),
      {
        fieldId: "expires",
        kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Expiry,
        timestampMs: ACCOUNT_KEY_EXPIRY_STATES.Never,
      },
      {
        fieldId: "models",
        kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Restriction,
        role: ACCOUNT_KEY_RESTRICTION_ROLES.Models,
        value: ["model-a"],
      },
    ],
    runtimeKey: {
      createdAt: 1,
      notes: "Extra note",
      modelAccess: { groups: [], allowedModelIds: null, suggestedModelIds: [] },
    },
  }
  const card = getAccountKeyResourceCardAdapter(
    SITE_TYPES.DAHL,
  ).buildPresentation(
    {
      kind: "account-key-resource",
      rowKey: "row",
      accountId: "a",
      accountName: "A",
      scopeName: "Account",
      facts,
    },
    t,
    { hasAssociatedSecret: false },
  )
  expect(card.summaryFacts.map((fact) => fact.id)).toEqual([
    "credits",
    "used",
    "expires",
    "models",
  ])
  expect(card.detailFacts.map((fact) => fact.id)).toEqual(["createdAt", "note"])
})

it("renders declared restriction and group semantics independently of native field names", () => {
  const row: NativeKeyManagementRow = {
    kind: "account-key-resource",
    rowKey: "row",
    accountId: "a",
    accountName: "A",
    scopeName: "Account",
    facts: {
      ref: {
        accountId: "a",
        siteType: SITE_TYPES.NEW_API,
        scopeKey: "account",
        resourceId: "1",
      },
      displayName: "Key",
      maskedLabel: "sk-masked",
      status: "enabled",
      actions: { canUpdate: true, canDelete: true },
      fields: [
        { fieldId: "group", kind: "text", value: "misleading" },
        { fieldId: "models", kind: "text", value: "misleading" },
        { fieldId: "allow_ips", kind: "text", value: "misleading" },
        { fieldId: "subnet", kind: "text", value: "misleading" },
      ],
      displayFacts: [
        {
          fieldId: "routing",
          kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Group,
          value: ["alpha", "beta"],
          emptyValue: ACCOUNT_KEY_GROUP_EMPTY_VALUES.Ungrouped,
        },
        {
          fieldId: "permitted",
          kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Restriction,
          role: ACCOUNT_KEY_RESTRICTION_ROLES.Models,
          value: ["model-a", "model-b"],
        },
        {
          fieldId: "network",
          kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Restriction,
          role: ACCOUNT_KEY_RESTRICTION_ROLES.Ip,
          value: "192.0.2.1",
        },
        {
          fieldId: "empty",
          kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Restriction,
          role: ACCOUNT_KEY_RESTRICTION_ROLES.Subnet,
          value: [],
        },
      ],
    },
  }
  const adapter = getAccountKeyResourceCardAdapter(SITE_TYPES.NEW_API)
  const build = (facts: NativeKeyManagementRow["facts"]) =>
    adapter.buildPresentation({ ...row, facts }, t, {
      hasAssociatedSecret: false,
    })
  const card = build(row.facts)
  expect(card.contextFact?.value).toBe("alpha, beta")
  expect(card.detailFacts).toEqual([
    {
      id: "permitted",
      label: "keyManagement:keyDetails.models",
      value: "model-a, model-b",
    },
    {
      id: "network",
      label: "keyManagement:keyDetails.ipLimits",
      value: "192.0.2.1",
    },
  ])
  expect(
    build({
      ...row.facts,
      displayFacts: [
        {
          fieldId: "routing",
          kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Group,
          value: "",
          emptyValue: ACCOUNT_KEY_GROUP_EMPTY_VALUES.Ungrouped,
        },
      ],
    }).contextFact?.value,
  ).toBe("keyManagement:keyDetails.ungrouped")
  const undeclared = build({ ...row.facts, displayFacts: undefined })
  expect(undeclared.contextFact).toBeUndefined()
  expect(undeclared.detailFacts).toEqual([])
})

describe("native resource card presentation", () => {
  it("preserves each adapter's fallback for an unrecognized runtime status", () => {
    for (const [siteType, expectedStatus] of [
      [SITE_TYPES.AIHUBMIX, KEY_RESOURCE_CARD_STATUSES.Inactive],
      [SITE_TYPES.SHAREDCHAT, KEY_RESOURCE_CARD_STATUSES.Inactive],
      [SITE_TYPES.OPENROUTER, KEY_RESOURCE_CARD_STATUSES.Unknown],
    ] as const) {
      const row: NativeKeyManagementRow = {
        kind: KEY_MANAGEMENT_DISPLAY_ROW_KINDS.AccountKeyResource,
        rowKey: "unexpected-status",
        accountId: "account",
        accountName: "Account",
        scopeName: "Scope",
        facts: {
          ref: {
            accountId: "account",
            siteType,
            scopeKey: "scope",
            resourceId: "key",
          },
          displayName: "Key",
          maskedLabel: "masked-key",
          // Malformed runtime data must retain the adapter's existing fallback.
          status: "unexpected" as AccountKeyResourceStatus,
          fields: [],
          actions: { canUpdate: false, canDelete: false },
        },
      }
      expect(
        getAccountKeyResourceCardAdapter(siteType).buildPresentation(row, t, {
          hasAssociatedSecret: false,
        }),
        siteType,
      ).toMatchObject({
        status: expectedStatus,
        statusLabel: "keyManagement:native.status.unknown",
      })
    }
  })

  it("uses common facts without assigning another provider's meaning to fields", () => {
    const row: NativeKeyManagementRow = {
      kind: "account-key-resource",
      rowKey: "example-row",
      accountId: "account-example",
      accountName: "Example account",
      scopeName: "Production project",
      facts: {
        ref: {
          accountId: "account-example",
          siteType: SITE_TYPES.SHAREDCHAT,
          scopeKey: "project-id",
          resourceId: "key-id",
        },
        displayName: "Production key",
        maskedLabel: "masked-key",
        status: "enabled",
        fields: [
          {
            fieldId: "workspace_id",
            kind: "text",
            value: "Unrelated provider field",
          },
          { fieldId: "limit", kind: "number", value: 42 },
        ],
        actions: { canUpdate: false, canDelete: true },
      },
    }
    const adapter = getAccountKeyResourceCardAdapter(row.facts.ref.siteType)
    const card = adapter.buildPresentation(row, t, {
      hasAssociatedSecret: false,
    })
    expect(card).toMatchObject({
      title: "Production key",
      accountLabel: "Example account",
      status: "active",
      contextFact: { id: "scope", value: "Production project" },
      actions: {
        edit: false,
        delete: true,
        copySecret: false,
        revealSecret: false,
        exportSecret: false,
      },
    })
    expect(card.summaryFacts).toEqual([card.contextFact])
    expect(adapter.buildDetailFacts(row.facts, t)).toEqual([])
    expect(
      adapter.buildPresentation(row, t, { hasAssociatedSecret: true }).actions,
    ).toMatchObject({
      copySecret: true,
      revealSecret: true,
      exportSecret: true,
    })
  })

  it("preserves explicitly registered provider presentation", () => {
    expect(getAccountKeyResourceCardAdapter("openrouter")).toBe(
      openRouterKeyResourceCardAdapter,
    )
  })

  it.each([
    SITE_TYPES.NEW_API,
    SITE_TYPES.SUB2API,
    SITE_TYPES.VO_API_V2,
    SITE_TYPES.AIHUBMIX,
  ])("does not repeat the implicit account scope on %s cards", (siteType) => {
    const row: NativeKeyManagementRow = {
      kind: "account-key-resource",
      rowKey: "account-key",
      accountId: "account-example",
      accountName: "Example account",
      scopeName: "Example account",
      facts: {
        ref: {
          accountId: "account-example",
          siteType,
          scopeKey: "account",
          resourceId: "1",
        },
        displayName: "Example key",
        maskedLabel: "sk-••••example",
        status: "enabled",
        fields: [],
        actions: { canUpdate: true, canDelete: true },
      },
    }
    const presentation = getAccountKeyResourceCardAdapter(
      siteType,
    ).buildPresentation(row, t, {
      hasAssociatedSecret: false,
    })

    expect(presentation.accountLabel).toBe("Example account")
    expect(presentation.contextFact).toBeUndefined()
    expect(presentation.summaryFacts).not.toContainEqual(
      expect.objectContaining({ id: "scope" }),
    )
  })

  it.each([
    [
      ACCOUNT_KEY_RESOURCE_STATUSES.Enabled,
      KEY_RESOURCE_CARD_STATUSES.Active,
      "keyManagement:native.status.enabled",
    ],
    [
      ACCOUNT_KEY_RESOURCE_STATUSES.Disabled,
      KEY_RESOURCE_CARD_STATUSES.Inactive,
      "keyManagement:native.status.disabled",
    ],
    [
      ACCOUNT_KEY_RESOURCE_STATUSES.Expired,
      KEY_RESOURCE_CARD_STATUSES.Inactive,
      "keyManagement:native.status.expired",
    ],
    [
      ACCOUNT_KEY_RESOURCE_STATUSES.Unknown,
      KEY_RESOURCE_CARD_STATUSES.Unknown,
      "keyManagement:native.status.unknown",
    ],
  ] as const)(
    "maps the %s provider status without inventing provider-specific labels",
    (status, expectedStatus, expectedStatusLabel) => {
      const row: NativeKeyManagementRow = {
        kind: "account-key-resource",
        rowKey: `aihubmix-${status}`,
        accountId: "account-aihubmix",
        accountName: "AIHubMix account",
        scopeName: "Default scope",
        facts: {
          ref: {
            accountId: "account-aihubmix",
            siteType: SITE_TYPES.AIHUBMIX,
            scopeKey: "default",
            resourceId: `key-${status}`,
          },
          displayName: `${status} key`,
          maskedLabel: "sk-••••example",
          status,
          fields: [],
          actions: { canUpdate: true, canDelete: false },
        },
      }
      // Exercise both native and generic projection before sharing their mapping.
      for (const siteType of [SITE_TYPES.AIHUBMIX, SITE_TYPES.SHAREDCHAT]) {
        const adapter = getAccountKeyResourceCardAdapter(siteType)
        expect(
          adapter.buildPresentation(
            {
              ...row,
              facts: { ...row.facts, ref: { ...row.facts.ref, siteType } },
            },
            t,
            { hasAssociatedSecret: false },
          ),
          siteType,
        ).toMatchObject({
          status: expectedStatus,
          statusLabel: expectedStatusLabel,
        })
        expect(adapter.getDetailsLoadFailedMessage(t)).toBe(
          "keyManagement:native.detailsLoadFailed",
        )
      }
    },
  )
})

it.each([SITE_TYPES.NEW_API, SITE_TYPES.AIHUBMIX])(
  "retains creation and last-use date and time for %s",
  (siteType) => {
    const createdAt = Date.parse("2026-09-15T01:23:45Z")
    const accessedAt = Date.parse("2026-09-15T05:43:21Z")
    const facts = {
      ref: { accountId: "a", siteType, scopeKey: "account", resourceId: "1" },
      displayName: "Example",
      maskedLabel: "masked",
      status: "enabled" as const,
      fields: [
        {
          fieldId: "accessed_time",
          kind: "number" as const,
          value: accessedAt / 1000,
        },
      ],
      actions: { canUpdate: true, canDelete: true },
      runtimeKey: {
        createdAt,
        modelAccess: {
          groups: null,
          allowedModelIds: null,
          suggestedModelIds: [],
        },
      },
    }
    const adapter = getAccountKeyResourceCardAdapter(siteType)
    const displayFacts = [
      {
        fieldId: "accessed_time",
        kind: "last-used" as const,
        timestampMs: accessedAt,
      },
    ]
    expect(adapter.buildDetailFacts({ ...facts, displayFacts }, t)).toEqual(
      expect.arrayContaining([
        {
          id: "createdAt",
          label: "keyManagement:keyDetails.createTime",
          value: formatLocaleDateTime(createdAt),
          timestamp: { value: createdAt, mode: TIME_DISPLAY_MODES.Auto },
        },
        {
          id: "accessed_time",
          label: "keyManagement:keyDetails.lastUsedTime",
          value: formatLocaleDateTime(accessedAt),
          timestamp: { value: accessedAt, mode: TIME_DISPLAY_MODES.Relative },
        },
      ]),
    )
    expect(
      adapter.buildDetailFacts(
        {
          ...facts,
          displayFacts: [],
          fields: [{ ...atIndex(facts.fields, 0), value: 0 }],
        },
        t,
      ),
    ).not.toContainEqual(expect.objectContaining({ id: "accessed_time" }))
  },
)

it.each([SITE_TYPES.NEW_API, SITE_TYPES.SUB2API])(
  "formats native quota and restrictions for %s without dropping group context",
  (siteType) => {
    const facts: NativeKeyManagementRow["facts"] = {
      ref: { accountId: "a", siteType, scopeKey: "account", resourceId: "1" },
      displayName: "Example",
      maskedLabel: "sk-masked",
      status: "enabled",
      actions: { canUpdate: true, canDelete: true },
      runtimeKey: {
        notes: "Keep this restriction",
        modelAccess: {
          groups: null,
          allowedModelIds: null,
          suggestedModelIds: [],
        },
      },
      displayFacts: [
        {
          fieldId: "provider_group",
          kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Group,
          value: [],
          emptyValue:
            siteType === SITE_TYPES.NEW_API
              ? ACCOUNT_KEY_GROUP_EMPTY_VALUES.AccountGroup
              : ACCOUNT_KEY_GROUP_EMPTY_VALUES.Ungrouped,
        },
        {
          fieldId: "models",
          kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Restriction,
          role: ACCOUNT_KEY_RESTRICTION_ROLES.Models,
          value: ["model-a", "model-b"],
        },
        {
          fieldId: "ip_whitelist",
          kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Restriction,
          role: ACCOUNT_KEY_RESTRICTION_ROLES.Ip,
          value: "192.0.2.1",
        },
        {
          fieldId: "tools",
          kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Restriction,
          role: ACCOUNT_KEY_RESTRICTION_ROLES.Tools,
          value: ["search/web"],
        },
        {
          fieldId: "subnet",
          kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Restriction,
          role: ACCOUNT_KEY_RESTRICTION_ROLES.Subnet,
          value: "192.0.2.0/24",
        },
        fixtureBudget({
          fieldId: "quota",
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          limitState: BUDGET_LIMIT_STATES.Unlimited,
          limit: 2,
          metric: BUDGET_AMOUNT_FIELDS.Limit,
        }),
        {
          fieldId: "expires_at",
          kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Expiry,
          timestampMs: Date.parse("2030-01-01T00:00:00Z"),
        },
      ],
      fields: [
        { fieldId: "group", kind: "text", value: "" },
        { fieldId: "quota", kind: "number", value: 2 },
        { fieldId: "unlimited_quota", kind: "boolean", value: true },
        { fieldId: "expires_at", kind: "text", value: "2030-01-01T00:00:00Z" },
        { fieldId: "models", kind: "list", value: ["model-a", "model-b"] },
        { fieldId: "ip_whitelist", kind: "list", value: ["192.0.2.1"] },
        { fieldId: "subnet", kind: "text", value: "192.0.2.0/24" },
      ],
    }
    const adapter = getAccountKeyResourceCardAdapter(siteType)
    const card = adapter.buildPresentation(
      {
        kind: "account-key-resource",
        rowKey: "row",
        accountId: "a",
        accountName: "A",
        scopeName: "Account",
        facts,
      },
      t,
      { hasAssociatedSecret: false },
    )
    expect(card.contextFact?.value).toBe(
      siteType === SITE_TYPES.NEW_API
        ? "keyManagement:keyDetails.followsAccountGroup"
        : "keyManagement:keyDetails.ungrouped",
    )
    expect(card.summaryFacts[0]).toEqual(card.contextFact)
    expect(card.detailFacts).toEqual(
      expect.arrayContaining([
        {
          id: "quota",
          label: "keyManagement:financial.limit",
          value: "keyManagement:dialog.unlimitedQuota",
        },
        {
          id: "models",
          label: "keyManagement:keyDetails.models",
          value: "model-a, model-b",
        },
        {
          id: "tools",
          label: "keyManagement:keyDetails.tools",
          value: "search/web",
        },
        {
          id: "ip_whitelist",
          label: "keyManagement:keyDetails.ipLimits",
          value: "192.0.2.1",
        },
        {
          id: "subnet",
          label: "keyManagement:dialog.subnetLimits",
          value: "192.0.2.0/24",
        },
        {
          id: "note",
          label: "keyManagement:keyDetails.note",
          value: "Keep this restriction",
        },
      ]),
    )
    expect(
      adapter.buildDetailFacts(
        {
          ...facts,
          fields: [{ fieldId: "expires_at", kind: "text", value: "" }],
          displayFacts: [
            {
              fieldId: "expires_at",
              kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Expiry,
              timestampMs: ACCOUNT_KEY_EXPIRY_STATES.Never,
            },
          ],
        },
        t,
      ),
    ).toContainEqual(
      expect.objectContaining({
        id: "expires_at",
        value: "keyManagement:keyDetails.neverExpires",
      }),
    )
  },
)

it.each([
  SITE_TYPES.OPENROUTER,
  SITE_TYPES.NEW_API,
  SITE_TYPES.KIMI_GLOBAL,
  "unknown",
  undefined,
])("keeps scope visibility and terminology consistent for %s", (siteType) => {
  const workspace = siteType === SITE_TYPES.OPENROUTER
  const hasDiscoveredScopes =
    siteType === SITE_TYPES.OPENROUTER || siteType === SITE_TYPES.KIMI_GLOBAL
  expect(shouldShowAccountKeyScopeSelector(siteType, 0)).toBe(
    hasDiscoveredScopes,
  )
  expect(shouldShowAccountKeyScopeSelector(siteType, 1)).toBe(
    hasDiscoveredScopes,
  )
  expect(shouldShowAccountKeyScopeSelector(siteType, 2)).toBe(true)
  const messages = getAccountKeyScopeMessages(siteType, t)
  const prefix = workspace
    ? "keyManagement:openRouter.workspace"
    : "keyManagement:native.scope"
  for (const [name, value] of Object.entries(messages))
    expect(value).toBe(`${prefix}.${name}`)
})

it("formats explicit display facts without guessing monetary or time units from native field names", () => {
  const facts = {
    ref: {
      accountId: "a",
      siteType: SITE_TYPES.NEW_API,
      scopeKey: "account",
      resourceId: "1",
    },
    displayName: "Example",
    maskedLabel: "masked",
    status: "enabled" as const,
    fields: [
      { fieldId: "remainingQuota", kind: "number" as const, value: 9000000 },
    ],
    actions: { canUpdate: true, canDelete: true },
    displayFacts: [
      fixtureBudget({
        fieldId: "balance",
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        limitState: BUDGET_LIMIT_STATES.Finite,
        remaining: 2.5,
        metric: BUDGET_AMOUNT_FIELDS.Remaining,
      }),
      { fieldId: "old-expiry", kind: "expiry" as const, timestampMs: 86400000 },
      {
        fieldId: "no-expiry",
        kind: "expiry" as const,
        timestampMs: "never" as const,
      },
      { fieldId: "invalid-expiry", kind: "expiry" as const, timestampMs: null },
    ],
  }
  expect(
    getAccountKeyResourceCardAdapter(SITE_TYPES.NEW_API).buildDetailFacts(
      facts,
      t,
    ),
  ).toEqual([
    {
      id: "balance",
      label: "keyManagement:financial.remaining",
      value: expect.stringMatching(/USD\s+2\.5/),
    },
    {
      id: "old-expiry",
      label: "keyManagement:keyDetails.expireTime",
      value: formatLocaleDateTime(new Date(86400000)),
      timestamp: { value: 86400000, mode: TIME_DISPLAY_MODES.Absolute },
    },
    {
      id: "no-expiry",
      label: "keyManagement:keyDetails.expireTime",
      value: "keyManagement:keyDetails.neverExpires",
    },
    {
      id: "invalid-expiry",
      label: "keyManagement:keyDetails.expireTime",
      value: "common:labels.notAvailable",
    },
  ])
})

it("keeps credit allowances distinct from dollars and preserves unlimited allowances", () => {
  const facts = {
    ref: {
      accountId: "a",
      siteType: SITE_TYPES.GRSAI,
      scopeKey: "account",
      resourceId: "1",
    },
    displayName: "Example",
    maskedLabel: "masked",
    status: "enabled" as const,
    fields: [],
    actions: { canUpdate: true, canDelete: true },
    displayFacts: [
      fixtureBudget({
        fieldId: "credits",
        asset: {
          kind: ASSET_KINDS.Quota,
          id: "fixture:credits",
          label: "Credits",
          displayLabel: "Credits",
          displayScale: 1,
        },
        limitState: BUDGET_LIMIT_STATES.Finite,
        remaining: 250,
        metric: BUDGET_AMOUNT_FIELDS.Remaining,
      }),
      fixtureBudget({
        fieldId: "unlimited",
        asset: {
          kind: ASSET_KINDS.Quota,
          id: "fixture:credits",
          label: "Credits",
          displayLabel: "Credits",
          displayScale: 1,
        },
        limitState: BUDGET_LIMIT_STATES.Unlimited,
        remaining: 250,
        metric: BUDGET_AMOUNT_FIELDS.Remaining,
      }),
    ],
  }
  expect(
    getAccountKeyResourceCardAdapter(SITE_TYPES.GRSAI).buildDetailFacts(
      facts,
      t,
    ),
  ).toEqual([
    {
      id: "credits",
      label: "keyManagement:financial.remaining",
      value: "250 Credits",
    },
    {
      id: "unlimited",
      label: "keyManagement:financial.remaining",
      value: "keyManagement:dialog.unlimitedQuota",
    },
  ])
})

it("formats native Token facts with their asset unit and quota role", () => {
  const facts: NativeKeyManagementRow["facts"] = {
    ref: {
      accountId: "a",
      siteType: SITE_TYPES.EMRANK,
      scopeKey: "account",
      resourceId: "1",
    },
    displayName: "Key",
    maskedLabel: "masked",
    status: "enabled",
    fields: [],
    actions: { canUpdate: true, canDelete: true },
    displayFacts: [
      fixtureBudget({
        fieldId: "used",
        asset: {
          kind: ASSET_KINDS.Quota,
          ...{
            id: "https://emrank.tech/token",
            label: "Token",
            displayScale: 1000000,
            displayLabel: "M Token",
          },
        },
        limitState: BUDGET_LIMIT_STATES.Unknown,
        used: 1234567,
        metric: BUDGET_AMOUNT_FIELDS.Used,
      }),
    ],
  }
  expect(
    getAccountKeyResourceCardAdapter(SITE_TYPES.EMRANK).buildDetailFacts(
      facts,
      t,
    ),
  ).toContainEqual({
    id: "used",
    label: "keyManagement:financial.used",
    value: "1.234567 M Token",
  })
  expect(
    getAccountKeyResourceCardAdapter(SITE_TYPES.EMRANK).buildDetailFacts(
      {
        ...facts,
        displayFacts: [
          fixtureBudget({
            fieldId: "total",
            asset: {
              kind: "quota",
              ...{
                id: "token",
                label: "Token",
                displayScale: 1000000,
                displayLabel: "M Token",
              },
            },
            limitState: "finite",
            limit: 1234567,
            metric: "limit",
          }),
        ],
      },
      t,
    ),
  ).toContainEqual({
    id: "total",
    label: "keyManagement:financial.limit",
    value: "1.234567 M Token",
  })
})

describe("Requesty key highlights", () => {
  const requestyRow = (
    overrides: Partial<NativeKeyManagementRow["facts"]> = {},
  ): NativeKeyManagementRow => ({
    kind: KEY_MANAGEMENT_DISPLAY_ROW_KINDS.AccountKeyResource,
    rowKey: "row-1",
    accountId: "account-1",
    accountName: "Requesty",
    scopeName: "Requesty",
    facts: {
      ref: {
        accountId: "account-1",
        siteType: SITE_TYPES.REQUESTY,
        scopeKey: "default",
        resourceId: "key-1",
      },
      displayName: "hub-probe",
      maskedLabel: "masked",
      status: "enabled",
      detailAvailability: ACCOUNT_KEY_DETAIL_AVAILABILITIES.Complete,
      fields: [],
      actions: { canUpdate: true, canDelete: true },
      displayFacts: [
        {
          fieldId: "permissions",
          kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Permission,
          role: ACCOUNT_KEY_PERMISSION_ROLES.Manage,
          granted: true,
        },
      ],
      ...overrides,
    },
  })
  const adapter = getAccountKeyResourceCardAdapter(SITE_TYPES.REQUESTY)

  it("labels a possible account credential without granting secret access", () => {
    const row = requestyRow({
      accountCredentialIdentity: { status: "possible", source: "masked-key" },
      displayFacts: [],
    })
    row.facts = {
      ...row.facts,
      ref: { ...row.facts.ref, siteType: SITE_TYPES.NOVITA },
    }
    const presentation = getAccountKeyResourceCardAdapter(
      SITE_TYPES.NOVITA,
    ).buildPresentation(row, t, { hasAssociatedSecret: false })
    expect(presentation.badges).toEqual([
      {
        id: "account-credential-candidate",
        label: "keyManagement:native.badges.accountCredentialCandidate",
        variant: "outline",
        title: "keyManagement:native.credentialRole.candidateTitle",
      },
    ])
    expect(presentation.actions).toMatchObject({
      copySecret: false,
      revealSecret: false,
      exportSecret: false,
      batchSelect: false,
    })
  })

  it("labels Requesty's cap with its monthly window", () => {
    const details = adapter.buildDetailFacts(
      requestyRow({
        displayFacts: [
          fixtureBudget({
            fieldId: "monthly_limit",
            asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
            limitState: BUDGET_LIMIT_STATES.Finite,
            limit: 10,
            metric: BUDGET_AMOUNT_FIELDS.Limit,
          }),
        ],
      }).facts,
      t,
    )
    expect(details).toContainEqual({
      id: "monthly_limit",
      label: "keyManagement:native.editor.requestyMonthlyLimit",
      value: expect.stringMatching(/USD\s+10/),
    })
  })

  it("labels management access as a permission instead of a model restriction", () => {
    const details = adapter.buildDetailFacts(requestyRow().facts, t)
    expect(details).toContainEqual({
      id: "permissions",
      label: "keyManagement:native.permission.manage",
      value: "keyManagement:native.permission.manageGranted",
    })
  })

  it("combines current account usage and management permission in a single badge", () => {
    const manageOnly = adapter.buildPresentation(requestyRow(), t, {
      hasAssociatedSecret: false,
    })
    expect(manageOnly.badges).toEqual([
      {
        id: "manage-permission",
        label: "keyManagement:native.badges.managePermission",
        variant: "warning",
        title: "keyManagement:native.permission.manageBadgeTitle",
      },
    ])

    const credential = adapter.buildPresentation(
      requestyRow({
        accountCredentialIdentity: { status: "confirmed", source: "provider" },
      }),
      t,
      { hasAssociatedSecret: false },
    )
    expect(credential.badges).toEqual([
      {
        id: "manage-permission",
        label: "keyManagement:native.badges.accountManagePermission",
        variant: "warning",
        title: "keyManagement:native.permission.accountManageBadgeTitle",
      },
    ])
  })

  it("does not infer management permission from current account usage alone", () => {
    const presentation = adapter.buildPresentation(
      requestyRow({
        accountCredentialIdentity: { status: "confirmed", source: "provider" },
        displayFacts: [],
      }),
      t,
      { hasAssociatedSecret: false },
    )
    expect(presentation.badges).toEqual([
      {
        id: "account-credential",
        label: "keyManagement:native.badges.accountCredential",
        variant: "info",
        title: "keyManagement:native.credentialRole.badgeTitle",
      },
    ])
  })

  it("leaves inference-only keys without highlights", () => {
    const presentation = adapter.buildPresentation(
      requestyRow({
        displayFacts: [
          {
            fieldId: "permissions",
            kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Permission,
            role: ACCOUNT_KEY_PERMISSION_ROLES.Manage,
            granted: false,
          },
        ],
      }),
      t,
      { hasAssociatedSecret: false },
    )
    expect(presentation.badges).toBeUndefined()
  })
})

describe("Requesty credential action policy", () => {
  const row = (
    overrides: Partial<NativeKeyManagementRow["facts"]> = {},
  ): NativeKeyManagementRow => ({
    kind: KEY_MANAGEMENT_DISPLAY_ROW_KINDS.AccountKeyResource,
    rowKey: "row-1",
    accountId: "account-1",
    accountName: "Requesty",
    scopeName: "Requesty",
    facts: {
      ref: {
        accountId: "account-1",
        siteType: SITE_TYPES.REQUESTY,
        scopeKey: "default",
        resourceId: "key-1",
      },
      displayName: "hub-probe",
      maskedLabel: "masked",
      status: "enabled",
      detailAvailability: ACCOUNT_KEY_DETAIL_AVAILABILITIES.Complete,
      fields: [],
      actions: { canUpdate: true, canDelete: true },
      runtimeKey: {
        modelAccess: {
          groups: null,
          allowedModelIds: null,
          suggestedModelIds: [],
        },
        ...overrides.runtimeKey,
      },
      ...overrides,
    },
  })
  const adapter = getAccountKeyResourceCardAdapter(SITE_TYPES.REQUESTY)
  const build = (target: NativeKeyManagementRow) =>
    adapter.buildPresentation(target, t, { hasAssociatedSecret: false })

  it("lets the account's own credential be read but never exported", () => {
    const actions = build(
      row({
        accountCredentialIdentity: { status: "confirmed", source: "provider" },
        runtimeKey: {
          modelAccess: {
            groups: null,
            allowedModelIds: null,
            suggestedModelIds: [],
          },
          inference: false,
        },
      }),
    ).actions
    expect(actions).toMatchObject({
      copySecret: true,
      revealSecret: true,
      verifySecret: true,
      exportSecret: false,
      batchSelect: false,
    })
  })

  it("keeps an ordinary inference key exportable once its secret is known", () => {
    const target = row({
      runtimeKey: {
        modelAccess: {
          groups: null,
          allowedModelIds: null,
          suggestedModelIds: [],
        },
        inference: true,
      },
    })
    const withSecret = adapter.buildPresentation(target, t, {
      hasAssociatedSecret: true,
    })
    expect(withSecret.actions).toMatchObject({
      copySecret: true,
      exportSecret: true,
      batchSelect: true,
    })

    // A management key with the same known secret still stays inside the extension.
    const manageTarget = row({
      runtimeKey: {
        modelAccess: {
          groups: null,
          allowedModelIds: null,
          suggestedModelIds: [],
        },
        inference: false,
      },
    })
    expect(
      adapter.buildPresentation(manageTarget, t, { hasAssociatedSecret: true })
        .actions,
    ).toMatchObject({
      copySecret: true,
      exportSecret: false,
      batchSelect: false,
    })
  })
})

it("does not warn that a saved account credential is lost when its verified plaintext is available", () => {
  const row = {
    kind: "account-key-resource",
    rowKey: "saved",
    accountId: "a",
    accountName: "AI/ML API",
    scopeName: "Account",
    facts: {
      ref: {
        accountId: "a",
        siteType: SITE_TYPES.AIMLAPI,
        scopeKey: "account",
        resourceId: "12345678",
      },
      displayName: "All API Hub regular",
      maskedLabel: "saved…secret",
      status: "enabled",
      runtimeSecret: "saved-regular-secret",
      accountCredentialIdentity: { status: "confirmed", source: "provider" },
      fields: [],
      displayFacts: [],
      actions: { canUpdate: true, canDelete: true },
    },
  } as NativeKeyManagementRow
  const card = getAccountKeyResourceCardAdapter(
    SITE_TYPES.AIMLAPI,
  ).buildPresentation(row, t, { hasAssociatedSecret: false })
  expect(card.secretAvailabilityMessage).toBeUndefined()
})
