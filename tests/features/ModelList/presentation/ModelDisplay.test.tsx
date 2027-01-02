import userEvent from "@testing-library/user-event"
import React from "react"
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import {
  createAccountSource,
  createProfileSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import {
  createModelGroupResolver,
  MODEL_GROUP_ACCESS_STATES,
  resolveActiveModelGroupContext,
} from "~/features/ModelList/groups/groupContext"
import { ModelDisplay } from "~/features/ModelList/presentation/ModelDisplay"
import type { CalculatedModelItem } from "~/features/ModelList/presentation/modelListItems"
import { ScenarioOfferSummary } from "~/features/ModelList/pricing/ScenarioOfferSummary"
import { MODEL_GROUP_ACCESS_EVIDENCE_KINDS } from "~/services/modelCatalog/snapshot"
import type {
  ModelPricing,
  PublishedUnitPrice,
} from "~/services/modelList/pricingModel"
import {
  CALCULATED_PRICE_KINDS,
  PRICE_RATE_UNITS,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_METERS,
  PRICING_PURPOSES,
  PRICING_SOURCE_KINDS,
  PRICING_USAGE_MODES,
  QUOTE_UNITS,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import { quoteModelPrice } from "~/services/modelPricing/quoteModelPrice"
import type { CalculatedPrice } from "~/services/models/utils/modelPricing"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import {
  createAccountModelVerificationHistoryTarget,
  createProfileModelVerificationHistoryTarget,
  serializeVerificationHistoryTarget,
  type ApiVerificationHistoryTarget,
} from "~/services/verification/verificationResultHistory"
import { AuthTypeEnum, SiteHealthStatus, type DisplaySiteData } from "~/types"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"
import { buildCompleteTodayStatsAvailability } from "~~/tests/test-utils/accountTodayStats"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { act, screen, waitFor, within } from "~~/tests/test-utils/render"
import { renderModelList as render } from "~~/tests/test-utils/renderModelList"

const { modelItemSpy, virtualWindow, scrollIntoViewSpy, pendingModelRender } =
  vi.hoisted(() => ({
    modelItemSpy: vi.fn(),
    virtualWindow: { enabled: false },
    scrollIntoViewSpy: vi.fn(),
    pendingModelRender: { current: null as Promise<void> | null },
  }))

const TEST_IDS = vi.hoisted(() => ({
  emptyState: "empty-state",
  virtuoso: "virtuoso",
  virtuosoList: "virtuoso-list",
  virtuosoItem: "virtuoso-item",
  modelItem: "model-item",
}))

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>()

  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string) => `modelList:${key}`,
    }),
  }
})

vi.mock("~/components/ui", () => ({
  Badge: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
  EmptyState: ({
    title,
    description,
    action,
    actions,
  }: {
    title: string
    description?: string
    action?: { label: string; onClick: () => void }
    actions?: { label: string; className?: string; onClick: () => void }[]
  }) => (
    <div data-testid={TEST_IDS.emptyState}>
      {title}
      {description}
      {action && <button onClick={action.onClick}>{action.label}</button>}
      <div>
        {actions?.map((item) => (
          <button
            key={item.label}
            className={item.className}
            onClick={item.onClick}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  ),
}))

vi.mock("react-virtuoso", () => ({
  Virtuoso: React.forwardRef(function MockVirtuoso(
    {
      className,
      data,
      itemContent,
      computeItemKey,
      components,
      style,
      useWindowScroll,
    }: {
      className?: string
      data: any[]
      itemContent: (index: number, item: any) => React.ReactNode
      computeItemKey?: (index: number, item: any) => React.Key
      components?: {
        Item?: React.ComponentType<any>
        List?: React.ComponentType<any>
      }
      style?: React.CSSProperties
      useWindowScroll?: boolean
    },
    ref: React.ForwardedRef<unknown>,
  ) {
    const [renderedData, setRenderedData] = React.useState(data)
    const [startIndex, setStartIndex] = React.useState(0)
    React.useLayoutEffect(() => {
      if (virtualWindow.enabled) setRenderedData(data)
    }, [data])
    React.useImperativeHandle(
      ref,
      () => ({
        scrollIntoView: (location: { index: number }) => {
          scrollIntoViewSpy(location)
          setStartIndex(location.index)
        },
      }),
      [],
    )
    // Virtuoso receives fresh callbacks before reconciling its internal data.
    const visibleData = virtualWindow.enabled
      ? renderedData.slice(startIndex, startIndex + 1)
      : data
    const Item = components?.Item ?? ((props: any) => <div {...props} />)
    const List = components?.List ?? ((props: any) => <div {...props} />)

    return (
      <div
        data-testid={TEST_IDS.virtuoso}
        data-window-scroll={useWindowScroll}
        className={className}
        style={style}
      >
        <List data-testid={TEST_IDS.virtuosoList}>
          {visibleData.map((item, visibleIndex) => {
            const index = virtualWindow.enabled
              ? startIndex + visibleIndex
              : visibleIndex
            return (
              <Item
                data-testid={TEST_IDS.virtuosoItem}
                key={
                  computeItemKey?.(index, item) ??
                  `${item.model.model_name}-${index}`
                }
              >
                {itemContent(index, item)}
              </Item>
            )
          })}
        </List>
      </div>
    )
  }),
}))

vi.mock("~/features/ModelList/presentation/ModelItem", () => ({
  default: (props: any) => {
    if (
      props.model.model_name === "incoming-model" &&
      pendingModelRender.current
    )
      throw pendingModelRender.current
    modelItemSpy(props)

    return (
      <div
        data-testid={TEST_IDS.modelItem}
        data-model-id={props.model.model_name}
        data-exchange-rate={String(props.exchangeRate)}
        data-effective-group={props.effectiveGroup ?? ""}
        data-summary-status={props.verificationSummary?.status ?? "none"}
        data-source-kind={props.source.kind}
        data-expanded={String(props.isExpanded ?? false)}
      >
        <button type="button" onClick={props.onToggleExpand}>
          toggle-{props.model.model_name}
        </button>
        <button type="button" onClick={() => props.onModelGroupChange?.("vip")}>
          change-group-
          {props.source.kind === "account"
            ? props.source.account.id
            : "profile"}
        </button>
        <button
          type="button"
          onClick={() =>
            props.onVerifyModel?.(
              props.source,
              props.model.model_name,
              props.effectiveGroup
                ? [props.effectiveGroup]
                : props.model.enable_groups,
            )
          }
        >
          verify-{props.model.model_name}
        </button>
        <button
          type="button"
          onClick={() =>
            props.onVerifyCliSupport?.(props.source, props.model.model_name)
          }
        >
          verify-cli-{props.model.model_name}
        </button>
        {props.source.kind === "account" ? (
          <button
            type="button"
            onClick={() =>
              props.onOpenModelKeyDialog?.(
                props.source.account,
                props.model.model_name,
                props.model.enable_groups,
              )
            }
          >
            key-{props.model.model_name}
          </button>
        ) : null}
      </div>
    )
  },
}))

const ACCOUNT_FIXTURE: DisplaySiteData = {
  id: "account-1",
  name: "Account One",
  username: "example-user",
  balance: { USD: 10, CNY: 80 },
  exchangeRate: 8,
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
}

const PROFILE_FIXTURE: ApiCredentialProfile = {
  id: "profile-1",
  name: "Reusable Profile",
  apiType: API_TYPES.OPENAI_COMPATIBLE,
  baseUrl: "https://profile.example.invalid",
  apiKey: "example-key",
  tagIds: [],
  notes: "",
  createdAt: 1,
  updatedAt: 1,
}

const ACCOUNT_SOURCE = createAccountSource(ACCOUNT_FIXTURE)
const PROFILE_SOURCE = createProfileSource(PROFILE_FIXTURE)

type CalculatedModelOverrides = {
  model?: Partial<ModelPricing>
  calculatedPrice?: {
    input?: number
    output?: number
    quote?: Extract<CalculatedPrice, { kind: "token" }>["quote"]
  }
  source?: CalculatedModelItem["source"]
  effectiveGroup?: string
  resolvedVendor?: CalculatedModelItem["resolvedVendor"]
  comparableModelIdentity?: CalculatedModelItem["comparableModelIdentity"]
  isLowestPrice?: boolean
  isPriceComparable?: boolean
}

function requireHistoryTarget(
  target: ApiVerificationHistoryTarget | null,
): ApiVerificationHistoryTarget {
  if (!target) {
    throw new Error("Expected verification history target to be created")
  }

  return target
}

const createCalculatedModel = (
  overrides: CalculatedModelOverrides,
): CalculatedModelItem => {
  const model: ModelPricing = {
    model_name: "gpt-4o-mini",
    model_description: "Test model",
    quota_type: 0,
    model_ratio: 1,
    model_price: 0,
    owner_by: "test-owner",
    completion_ratio: 1,
    enable_groups: ["default", "vip"],
    supported_endpoint_types: ["chat"],
    ...(overrides.model ?? {}),
  }

  const calculatedPrice: CalculatedPrice = {
    kind: CALCULATED_PRICE_KINDS.TOKEN,
    quote: overrides.calculatedPrice?.quote,
    usdPerMillionTokens: {
      input: overrides.calculatedPrice?.input ?? 1,
      output: overrides.calculatedPrice?.output ?? 2,
    },
  }

  const source = overrides.source ?? ACCOUNT_SOURCE
  const groupRatios = Object.fromEntries(
    model.enable_groups.map((group, index) => [group, index + 1]),
  )
  const groupContext = createModelGroupResolver({
    groupSemantics: source.groupSemantics,
    groupAccess: {
      kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
      usableGroups: model.enable_groups,
    },
    groupRatios,
  })(model)
  const activeGroupContext = resolveActiveModelGroupContext({
    context: groupContext,
    effectiveGroup: overrides.effectiveGroup,
  })

  if (
    overrides.effectiveGroup &&
    !activeGroupContext.actionGroups.includes(overrides.effectiveGroup)
  ) {
    throw new Error(
      `Effective group is not actionable for this fixture: ${overrides.effectiveGroup}`,
    )
  }

  return {
    model,
    calculatedPrice,
    source,
    groupRatios,
    groupContext,
    activeGroupContext,
    effectiveGroup: overrides.effectiveGroup,
    resolvedVendor: overrides.resolvedVendor ?? { state: "unknown" },
    comparableModelIdentity: overrides.comparableModelIdentity ?? {
      key: `exact:${model.model_name}`,
      displayName: model.model_name,
    },
    isLowestPrice: overrides.isLowestPrice,
    isPriceComparable: overrides.isPriceComparable,
  }
}

function getRenderedModelItem(modelId: string) {
  const item = screen
    .getAllByTestId(TEST_IDS.modelItem)
    .find((element) => element.getAttribute("data-model-id") === modelId)

  if (!item) {
    throw new Error(`Model item not found: ${modelId}`)
  }

  return item
}

describe("ScenarioOfferSummary", () => {
  it("keeps the request unit when showing a per-call account quote", () => {
    const row = createCalculatedModel({
      isPriceComparable: true,
      calculatedPrice: {
        quote: {
          status: "complete",
          amount: 2,
          currency: CURRENCIES.USD,
          unit: QUOTE_UNITS.REQUEST,
          schedule: [],
          lines: [],
          matchedRules: [],
          issues: [],
          source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
        },
      },
    })
    render(
      <ScenarioOfferSummary
        models={[row]}
        duplicateAccountNames={new Set()}
        priceDisplay={{ target: CURRENCIES.USD }}
      />,
    )
    expect(screen.getByText(/\$2.*request/i)).toBeVisible()
  })

  it("identifies a missing cache rate without ranking the subtotal and hides ambiguous comparisons", () => {
    const quote = quoteModelPrice(
      {
        rates: {
          input: {
            amount: 1,
            currency: CURRENCIES.USD,
            unit: PRICE_RATE_UNITS.TOKEN,
            per: TOKENS_PER_MILLION,
          },
        },
        rules: [],
        source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
        groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
        issues: [],
      },
      {
        purpose: PRICING_PURPOSES.TOKEN_INDEX,
        usage: { input: 1, cacheRead: 1 },
      },
    )
    const row = createCalculatedModel({
      calculatedPrice: { quote },
      isPriceComparable: false,
    })
    const summary = (models: CalculatedModelItem[]) => (
      <ScenarioOfferSummary
        models={models}
        duplicateAccountNames={new Set()}
        priceDisplay={{ target: CURRENCIES.USD }}
      />
    )
    const { rerender } = render(summary([row]))
    const warning = screen.getByText(/scenario.notComparable/)
    expect(warning).toHaveTextContent("scenario.meters.cacheRead")
    expect(screen.queryByText(/\$/)).toBeNull()
    rerender(
      summary([
        row,
        createCalculatedModel({
          model: { model_name: "other" },
          calculatedPrice: { quote },
        }),
      ]),
    )
    expect(screen.queryByText(row.model.model_name)).toBeNull()
    rerender(summary([createCalculatedModel({})]))
    expect(screen.queryByText(row.model.model_name)).toBeNull()
  })

  it("keeps catalog scope, runtime keys and same-name site hosts on the corresponding prices", () => {
    const row = createCalculatedModel({
      calculatedPrice: {
        input: 1,
        output: 2,
        quote: {
          status: "complete",
          amount: 1,
          currency: "USD",
          unit: QUOTE_UNITS.MILLION_SELECTED_TOKENS,
          schedule: [],
          lines: [],
          matchedRules: [],
          issues: [],
          source: { kind: "account" },
        },
      },
      isPriceComparable: true,
    })
    const models: CalculatedModelItem[] = [
      {
        ...row,
        sourceIdentity: {
          id: "public",
          kind: "provider-catalog",
          provider: SITE_TYPES.OPENROUTER,
          providerName: "OpenRouter",
        },
      },
      {
        ...row,
        sourceIdentity: {
          id: "personal",
          kind: "personalized-catalog",
          accountId: "account-1",
        },
      },
      ...["K1", "K2"].map((runtimeKeyId) => ({
        ...row,
        sourceIdentity: {
          id: runtimeKeyId,
          kind: "account-runtime-key" as const,
          runtimeKeyId,
        },
      })),
      row,
      {
        ...row,
        source: createAccountSource({
          ...ACCOUNT_FIXTURE,
          id: "account-2",
          baseUrl: "https://other.example.invalid",
        }),
      },
    ]
    const { rerender } = render(
      <ScenarioOfferSummary
        duplicateAccountNames={new Set(["Account One"])}
        models={models}
        priceDisplay={{ target: CURRENCIES.USD }}
      />,
    )
    expect(
      screen.getByText("modelList:sourceLabels.providerCatalogBadge"),
    ).toBeVisible()
    expect(
      screen.getByText("modelList:sourceLabels.personalizedCatalogBadge"),
    ).toBeVisible()
    expect(screen.getByText(/Account One \/ K1/)).toBeVisible()
    expect(screen.getByText(/Account One \/ K2/)).toBeVisible()
    expect(
      screen.getByText("Account One · account.example.invalid"),
    ).toBeVisible()
    expect(
      screen.getByText("Account One · other.example.invalid"),
    ).toBeVisible()
    rerender(
      <ScenarioOfferSummary
        duplicateAccountNames={new Set(["Account One"])}
        models={[
          row,
          {
            ...row,
            source: createAccountSource({
              ...ACCOUNT_FIXTURE,
              id: "same-host",
            }),
          },
        ]}
        priceDisplay={{ target: CURRENCIES.USD }}
      />,
    )
    expect(screen.queryByText("gpt-4o-mini")).toBeNull()
  })
})

describe("ModelDisplay", () => {
  it.each([
    [PRICING_METERS.INPUT, PRICE_RATE_UNITS.TOKEN, "perMillionTokens"],
    [PRICING_METERS.REQUEST, PRICE_RATE_UNITS.REQUEST, "requestUnit"],
    [PRICING_METERS.IMAGE, PRICE_RATE_UNITS.IMAGE, "image"],
    [PRICING_METERS.VIDEO_SECONDS, PRICE_RATE_UNITS.SECOND, "second"],
    [PRICING_METERS.CHARACTERS, PRICE_RATE_UNITS.CHARACTER, "character"],
    [PRICING_METERS.PAGES, PRICE_RATE_UNITS.PAGE, "page"],
    [PRICING_METERS.OUTPUT_MEGAPIXELS, PRICE_RATE_UNITS.MEGAPIXEL, "megapixel"],
    [PRICING_METERS.SEARCH_UNITS, PRICE_RATE_UNITS.SEARCH_UNIT, "searchUnit"],
    [PRICING_METERS.SEARCH, PRICE_RATE_UNITS.SEARCH, "searchRateUnit"],
    [PRICING_METERS.IMAGE, PRICE_RATE_UNITS.TOKEN, "unrecognizedRateUnit"],
    [PRICING_METERS.IMAGE, "fortnight", "unrecognizedRateUnit"],
  ])(
    "labels a published-only comparison group for the %s meter and %s unit",
    (meter, unit, label) => {
      const item = createCalculatedModel({
        model: {
          publishedUnitPrices: [
            {
              asset: { kind: "currency", code: "USD" },
              meter,
              unit,
              amount: 1,
              per: 1,
            } as PublishedUnitPrice,
          ],
        },
      })
      item.calculatedPrice = { kind: "unavailable", billingMode: "token" }
      render(
        <ModelDisplay
          models={[item]}
          verificationSummariesByKey={{}}
          priceDisplay={{ target: CURRENCIES.USD }}
          showEndpointTypes={false}
          showPriceComparisonGroups
          handleGroupClick={vi.fn()}
        />,
      )

      const region = screen.getByRole("region", {
        name: `gpt-4o-mini modelList:scenario.${label}`,
      })
      expect(within(region).getByRole("note")).toHaveTextContent(
        "modelList:priceComparison.results.publishedUnitPricesHint",
      )
      expect(within(region).queryByText("ui:billing.tokenBased")).toBeNull()
    },
  )

  it("marks a favorite by its comparable model identity in the catalog", () => {
    const model = createCalculatedModel({})
    const onToggleFavorite = vi.fn()
    render(
      <ModelDisplay
        models={[model]}
        verificationSummariesByKey={{}}
        favoriteModelIds={new Set([model.comparableModelIdentity.key])}
        onToggleFavorite={onToggleFavorite}
        showEndpointTypes={false}
        handleGroupClick={vi.fn()}
      />,
    )
    expect(modelItemSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ isFavorite: true }),
    )
    modelItemSpy.mock.calls.at(-1)?.[0].onToggleFavorite()
    expect(onToggleFavorite).toHaveBeenCalledWith(model)
  })

  it("marks the selected account row while leaving other accounts unselected", () => {
    const model = createCalculatedModel({})
    render(
      <ModelDisplay
        models={[model]}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={false}
        handleGroupClick={vi.fn()}
        selectedAccountId={ACCOUNT_FIXTURE.id}
      />,
    )

    expect(modelItemSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ isSelectedAccountRow: true }),
    )
  })

  it("maps selected all-account groups to the other groups excluded from each card", () => {
    const model = createCalculatedModel({
      model: { enable_groups: ["default", "vip"] },
    })
    render(
      <ModelDisplay
        models={[model]}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={false}
        handleGroupClick={vi.fn()}
        selectedGroups={["vip"]}
      />,
    )

    expect(modelItemSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ excludedAccountGroups: ["default"] }),
    )
  })

  it("uses the native quota asset label for grouped price comparisons", () => {
    const model = createCalculatedModel({
      model: {
        quotaPricing: {
          unit: {
            id: "native-credit",
            label: "Native credits",
            displayScale: 1,
            displayLabel: "credits",
          },
          rates: { input: { amount: 1, per: 1_000_000 } },
          adjustments: [],
          comparisonScope: "source",
          rounding: "floor",
          sourceUrl: "https://example.com/pricing",
        },
      },
    })
    render(
      <ModelDisplay
        models={[model]}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={false}
        showPriceComparisonGroups
        handleGroupClick={vi.fn()}
      />,
    )

    expect(screen.getByText("Native credits")).toBeVisible()
  })

  it("labels grouped comparisons by their quoted usage unit", () => {
    const unitCases = [
      [QUOTE_UNITS.PAGE, "modelList:scenario.page"],
      [QUOTE_UNITS.MEGAPIXEL, "modelList:scenario.megapixel"],
      [QUOTE_UNITS.VIDEO_SECOND, "modelList:scenario.second"],
      [QUOTE_UNITS.AUDIO_SECOND, "modelList:scenario.second"],
      [
        QUOTE_UNITS.THOUSAND_CHARACTERS,
        "modelList:scenario.thousandCharacters",
      ],
      [QUOTE_UNITS.SEARCH_UNIT, "modelList:scenario.searchUnit"],
      [QUOTE_UNITS.IMAGE, "modelList:scenario.image"],
      [
        QUOTE_UNITS.MILLION_VIDEO_OUTPUT_TOKENS,
        "modelList:scenario.perMillionVideoTokens",
      ],
      [QUOTE_UNITS.UNRESOLVED, "modelList:scenario.sitePricingDescription"],
    ] as const
    const models = unitCases.map(([unit], index) =>
      createCalculatedModel({
        model: { model_name: `unit-${index}` },
        calculatedPrice: {
          input: 0,
          output: 0,
          quote: {
            status: "complete",
            amount: 1,
            currency: "USD",
            unit,
            schedule: [],
            lines: [],
            matchedRules: [],
            issues: [],
            source: { kind: "account" },
          },
        },
        isPriceComparable: true,
      }),
    )

    render(
      <ModelDisplay
        models={models}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={false}
        showPriceComparisonGroups
        handleGroupClick={vi.fn()}
      />,
    )

    for (const [, label] of unitCases) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    }
  })

  it.each([false, true])(
    "reveals a reordered offer after its old virtual row is unmounted (grouped: %s)",
    async (showPriceComparisonGroups) => {
      virtualWindow.enabled = true
      const user = userEvent.setup()
      const first = createCalculatedModel({
        source: createAccountSource({ ...ACCOUNT_FIXTURE, id: "first" }),
      })
      const second = createCalculatedModel({
        model: { model_name: "second-model" },
        source: createAccountSource({ ...ACCOUNT_FIXTURE, id: "second" }),
      })
      const props = {
        verificationSummariesByKey: {},
        priceDisplay: { target: CURRENCIES.CNY },
        showEndpointTypes: true,
        handleGroupClick: vi.fn(),
        onModelGroupChange: vi.fn(),
        showPriceComparisonGroups,
      }
      const view = render(<ModelDisplay {...props} models={[first, second]} />)
      expect(
        screen.queryByRole("button", { name: "change-group-second" }),
      ).not.toBeInTheDocument()
      await user.click(
        screen.getByRole("button", { name: "change-group-first" }),
      )
      view.rerender(
        <ModelDisplay
          {...props}
          models={[second, { ...first, effectiveGroup: "vip" }]}
        />,
      )
      await waitFor(() =>
        expect(scrollIntoViewSpy).toHaveBeenCalledWith(
          expect.objectContaining({ index: 1 }),
        ),
      )
      const locate = scrollIntoViewSpy.mock.lastCall?.[0].calculateViewLocation
      if (showPriceComparisonGroups) {
        const viewport = {
          viewportTop: 100,
          viewportBottom: 600,
          locationParams: { index: 1, behavior: "auto" },
        }
        // Mount groups beyond either edge without moving a group that spans the viewport.
        expect(locate({ ...viewport, itemTop: 0, itemBottom: 100 })).toEqual({
          ...viewport.locationParams,
          align: "start",
        })
        expect(locate({ ...viewport, itemTop: 600, itemBottom: 800 })).toEqual({
          ...viewport.locationParams,
          align: "end",
        })
        expect(locate({ ...viewport, itemTop: 0, itemBottom: 800 })).toBeNull()
      } else {
        expect(locate).toBeUndefined()
      }
      expect(
        screen
          .getByRole("button", { name: "change-group-first" })
          .closest("[data-model-row-key]"),
      ).toHaveAttribute("data-group-change-highlight")
      view.unmount()
    },
  )

  it.each<{
    grouped: boolean
    toolbarBottom: number
    previewBottom?: number
    previewPosition?: "sticky" | "static"
    rowHeight?: number
    rowTop: number
    offset: number
    settledTop?: number
    input?: Event
    inputTarget?: EventTarget
    userScrolled?: boolean
  }>([
    { grouped: false, toolbarBottom: 132, rowTop: 123, offset: 0 },
    { grouped: true, toolbarBottom: 132, rowTop: 123, offset: -9 },
    {
      grouped: true,
      toolbarBottom: 132,
      previewBottom: 174,
      rowTop: 208,
      rowHeight: window.innerHeight,
      offset: 34,
    },
    {
      grouped: true,
      toolbarBottom: 132,
      previewBottom: 292,
      rowTop: 132,
      rowHeight: window.innerHeight,
      offset: -160,
    },
    {
      grouped: true,
      toolbarBottom: 132,
      previewBottom: 292,
      previewPosition: "static",
      rowTop: 208,
      rowHeight: window.innerHeight,
      offset: 76,
    },
    { grouped: true, toolbarBottom: -6, rowTop: 54, offset: -6 },
    { grouped: true, toolbarBottom: -6, rowTop: 78, offset: 0 },
    {
      grouped: true,
      toolbarBottom: -6,
      rowTop: window.innerHeight - 50,
      offset: 150,
    },
    ...[
      {},
      { input: new KeyboardEvent("keydown", { key: "Shift", bubbles: true }) },
      { input: new PointerEvent("pointerdown", { bubbles: true }) },
      { input: new Event("scroll"), inputTarget: document },
    ].map((scenario) => ({
      grouped: true,
      toolbarBottom: -6,
      rowTop: 60,
      offset: 0,
      settledTop: 39,
      ...scenario,
    })),
    ...[
      { input: new WheelEvent("wheel", { deltaY: 100, bubbles: true }) },
      { input: new Event("touchmove", { bubbles: true }) },
      {
        input: new KeyboardEvent("keydown", { key: "PageDown", bubbles: true }),
      },
      {
        input: new PointerEvent("pointerdown", {
          bubbles: true,
          clientX: 1272,
        }),
        inputTarget: document.documentElement,
      },
    ].map((scenario) => ({
      grouped: true,
      toolbarBottom: 132,
      previewBottom: 174,
      rowTop: 174,
      rowHeight: window.innerHeight,
      offset: 0,
      settledTop: 74,
      ...scenario,
      userScrolled: true,
    })),
  ])(
    "reveals the reordered card at $rowTop with toolbar bottom $toolbarBottom and scroll offset $offset (grouped: $grouped, input: $input.type)",
    async ({
      grouped: showPriceComparisonGroups,
      toolbarBottom,
      previewBottom,
      previewPosition = "sticky",
      rowHeight = 200,
      rowTop,
      offset,
      settledTop,
      input,
      inputTarget,
      userScrolled,
    }) => {
      const user = userEvent.setup()
      const onModelGroupChange = vi.fn()
      const first = createCalculatedModel({
        source: createAccountSource({ ...ACCOUNT_FIXTURE, id: "first" }),
      })
      const second = createCalculatedModel({
        source: createAccountSource({ ...ACCOUNT_FIXTURE, id: "second" }),
      })
      const props = {
        verificationSummariesByKey: {},
        priceDisplay: { target: CURRENCIES.CNY },
        showEndpointTypes: true,
        handleGroupClick: vi.fn(),
        onModelGroupChange,
        showPriceComparisonGroups,
      }
      const list = (models: CalculatedModelItem[]) => (
        <div data-model-source="first">
          <header data-options-header="">Options</header>
          <div data-model-toolbar="">Filters</div>
          {previewBottom && (
            <section
              data-model-price-preview=""
              style={{ position: previewPosition }}
            >
              Preview
            </section>
          )}
          <ModelDisplay {...props} models={models} />
        </div>
      )
      const view = render(list([first, second]))
      const trigger = screen.getByRole("button", { name: "change-group-first" })
      const row = trigger.closest<HTMLElement>("[data-model-row-key]")!
      const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => {})
      onTestFinished(() => scrollBy.mockRestore())
      vi.spyOn(
        screen.getByText("Options"),
        "getBoundingClientRect",
      ).mockReturnValue(new DOMRect(0, 0, 568, 60))
      vi.spyOn(
        screen.getByText("Filters"),
        "getBoundingClientRect",
      ).mockReturnValue(new DOMRect(0, toolbarBottom - 72, 568, 72))
      if (previewBottom) {
        vi.spyOn(
          screen.getByText("Preview"),
          "getBoundingClientRect",
        ).mockReturnValue(
          new DOMRect(0, toolbarBottom, 568, previewBottom - toolbarBottom),
        )
      }
      const rowBounds = vi
        .spyOn(row, "getBoundingClientRect")
        .mockReturnValue(new DOMRect(0, rowTop, 568, rowHeight))
      row.scrollIntoView = vi.fn()
      await user.click(trigger)
      expect(onModelGroupChange).toHaveBeenCalledWith(
        "account:first:gpt-4o-mini",
        "vip",
      )
      vi.useFakeTimers({
        toFake: ["requestAnimationFrame", "cancelAnimationFrame"],
      })
      onTestFinished(() => {
        vi.useRealTimers()
      })
      view.rerender(list([second, { ...first, effectiveGroup: "vip" }]))
      const changedRow = screen
        .getByRole("button", { name: "change-group-first" })
        .closest("[data-model-row-key]")
      expect(changedRow).toHaveAttribute("data-group-change-highlight")
      if (offset === 0) expect(scrollBy).not.toHaveBeenCalled()
      else
        expect(scrollBy).toHaveBeenCalledExactlyOnceWith({
          top: offset,
          behavior: "instant",
        })
      if (settledTop !== undefined) {
        vi.advanceTimersToNextFrame()
        if (input) (inputTarget ?? row).dispatchEvent(input)
        rowBounds.mockReturnValue(new DOMRect(0, settledTop, 568, rowHeight))
        vi.advanceTimersToNextFrame()
        if (userScrolled) {
          expect(scrollBy).not.toHaveBeenCalled()
          expect(changedRow).toHaveAttribute("data-group-change-highlight")
        } else {
          // Without input, compensate when a preceding offer loses one line.
          expect(scrollBy).toHaveBeenCalledExactlyOnceWith({
            top: -21,
            behavior: "instant",
          })
        }
      }
      expect(row.scrollIntoView).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          behavior: showPriceComparisonGroups ? "instant" : "smooth",
        }),
      )
      expect(
        screen
          .getByRole("button", { name: "change-group-second" })
          .closest("[data-model-row-key]"),
      ).not.toHaveAttribute("data-group-change-highlight")
      view.unmount()
      expect(changedRow).not.toHaveAttribute("data-group-change-highlight")
      scrollBy.mockClear()
      vi.advanceTimersToNextFrame()
      vi.advanceTimersToNextFrame()
      expect(scrollBy).not.toHaveBeenCalled()
    },
  )
  beforeEach(() => {
    vi.clearAllMocks()
    virtualWindow.enabled = false
    pendingModelRender.current = null
  })

  it("keeps the current offers visible while rendering an incoming catalog update", async () => {
    const current = createCalculatedModel({})
    const incoming = createCalculatedModel({
      model: { model_name: "incoming-model" },
    })
    const props = {
      verificationSummariesByKey: {},
      priceDisplay: { target: CURRENCIES.CNY },
      showEndpointTypes: true,
      handleGroupClick: vi.fn(),
    }
    const view = (models: CalculatedModelItem[]) => (
      <React.Suspense fallback={<div>Replacing offers</div>}>
        <ModelDisplay {...props} models={models} />
      </React.Suspense>
    )
    const { rerender } = render(view([current]))
    let finishRendering!: () => void
    pendingModelRender.current = new Promise<void>((resolve) => {
      finishRendering = resolve
    })

    rerender(view([current, incoming]))

    expect(getRenderedModelItem(current.model.model_name)).toBeVisible()
    expect(screen.queryByText("Replacing offers")).not.toBeInTheDocument()

    await act(async () => {
      pendingModelRender.current = null
      finishRendering()
    })
    expect(getRenderedModelItem(incoming.model.model_name)).toBeVisible()
    expect(screen.getAllByTestId(TEST_IDS.modelItem)).toHaveLength(2)
  })

  it("passes each calculated row's resolved vendor to ModelItem unchanged", () => {
    const resolvedVendor = {
      state: "resolved",
      kind: "known",
      key: "known:anthropic",
      knownId: "anthropic",
      label: "Anthropic",
      source: "publisher-evidence",
    } as const
    const item = createCalculatedModel({
      model: { model_name: "gpt-4o-mini" },
      resolvedVendor,
    })

    render(
      <ModelDisplay
        models={[item]}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={false}
        handleGroupClick={vi.fn()}
      />,
    )

    const renderedProps = modelItemSpy.mock.calls.at(-1)?.[0]
    expect(renderedProps.resolvedVendor).toBe(resolvedVendor)
  })

  it("resolves a whitespace-padded model name to the row's verification summary", () => {
    // Pins the trimming contract shared by every model-list lookup: the target
    // factories normalize the model name, so a row whose upstream name carries
    // whitespace still finds the summary the filters found.
    const summaryKey = serializeVerificationHistoryTarget(
      requireHistoryTarget(
        createAccountModelVerificationHistoryTarget("account-1", "gpt-4o-mini"),
      ),
    )

    render(
      <ModelDisplay
        models={[
          createCalculatedModel({ model: { model_name: "  gpt-4o-mini  " } }),
        ]}
        verificationSummariesByKey={{
          [summaryKey]: { status: "success" } as any,
        }}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={false}
        handleGroupClick={vi.fn()}
      />,
    )

    expect(screen.getByTestId(TEST_IDS.modelItem)).toHaveAttribute(
      "data-summary-status",
      "success",
    )
  })

  it("does not attribute account-wide verification history to expanded group offers", () => {
    const summaryKey = serializeVerificationHistoryTarget(
      requireHistoryTarget(
        createAccountModelVerificationHistoryTarget("account-1", "gpt-4o-mini"),
      ),
    )
    render(
      <ModelDisplay
        models={["default", "vip"].map((group) => ({
          ...createCalculatedModel({ effectiveGroup: group }),
          comparisonGroup: group,
        }))}
        verificationSummariesByKey={{
          [summaryKey]: { status: "success" } as any,
        }}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={false}
        handleGroupClick={vi.fn()}
      />,
    )
    for (const item of screen.getAllByTestId(TEST_IDS.modelItem)) {
      expect(item).toHaveAttribute("data-summary-status", "none")
    }
  })

  it("abandons a pending group reveal when its offer is removed", async () => {
    const survivor = createCalculatedModel({
      model: { model_name: "surviving-model" },
    })
    const models = [createCalculatedModel({}), survivor]
    const props = {
      verificationSummariesByKey: {},
      priceDisplay: { target: CURRENCIES.USD },
      showEndpointTypes: false,
      handleGroupClick: vi.fn(),
      onModelGroupChange: vi.fn(),
    }
    const view = render(<ModelDisplay {...props} models={models} />)
    const targetKey = getRenderedModelItem("gpt-4o-mini")
      .closest("[data-model-row-key]")
      ?.getAttribute("data-model-row-key")
    expect(targetKey).toBeTruthy()
    await userEvent
      .setup()
      .click(screen.getAllByText("change-group-account-1")[0]!)
    expect(props.onModelGroupChange).toHaveBeenCalledTimes(1)
    expect(props.onModelGroupChange).toHaveBeenCalledWith(targetKey, "vip")
    view.rerender(<ModelDisplay {...props} models={[survivor]} />)
    expect(scrollIntoViewSpy).not.toHaveBeenCalled()
    expect(screen.getByTestId(TEST_IDS.modelItem)).toHaveAttribute(
      "data-model-id",
      "surviving-model",
    )
    expect(
      view.container.querySelector("[data-group-change-highlight]"),
    ).toBeNull()
  })

  it.each([
    [{ hasHiddenUnavailableModels: true }, "noAvailableModelsTitle"],
    [{ isEmptyCatalog: true }, "emptyCatalogTitle"],
    [{}, "noMatchingModels"],
    [{ emptyState: { hasSourceModels: false } }, "emptySource.title"],
    [{ emptyState: { hasSourceModels: true } }, "noMatchingModels"],
    [
      { emptyState: { hasSourceModels: true, recoverableFreeConflict: true } },
      "emptySource.freeConflict",
    ],
  ] as const)(
    "leaves recovery outside the empty state for %o",
    (props, title) => {
      render(
        <ModelDisplay
          models={[]}
          verificationSummariesByKey={{}}
          priceDisplay={{ target: CURRENCIES.CNY }}
          showEndpointTypes
          handleGroupClick={vi.fn()}
          {...props}
        />,
      )
      expect(screen.getByTestId(TEST_IDS.emptyState)).toHaveTextContent(
        `modelList:${title}`,
      )
      expect(screen.queryByRole("button")).toBeNull()
      expect(screen.queryByTestId(TEST_IDS.virtuoso)).toBeNull()
    },
  )

  it("virtualizes the results using the page scroll", () => {
    render(
      <ModelDisplay
        models={[
          createCalculatedModel({
            model: { model_name: "gpt-4o-mini" },
          }),
          createCalculatedModel({
            model: { model_name: "claude-3-5-sonnet" },
          }),
        ]}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.CNY }}
        showEndpointTypes={true}
        handleGroupClick={vi.fn()}
      />,
    )

    const virtualList = screen.getByTestId(TEST_IDS.virtuoso)
    expect(virtualList).toHaveAttribute("data-window-scroll", "true")
  })

  it("uses consistent virtual row spacing without adding row margin", () => {
    render(
      <ModelDisplay
        models={[
          createCalculatedModel({
            model: { model_name: "gpt-4o-mini" },
          }),
          createCalculatedModel({
            model: { model_name: "claude-3-5-sonnet" },
          }),
        ]}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.CNY }}
        showEndpointTypes={true}
        handleGroupClick={vi.fn()}
      />,
    )

    const [firstItem, lastItem] = screen.getAllByTestId(TEST_IDS.virtuosoItem)

    expect(firstItem).not.toHaveClass("my-3")
    expect(firstItem).not.toHaveClass("first:mt-0")
    expect(lastItem).not.toHaveClass("my-3")
    expect(firstItem).toHaveClass("pb-density-3")
    expect(lastItem).toHaveClass("pb-density-3")
  })

  it("separates video output tokens from text tokens for the same model", () => {
    const textModel = createCalculatedModel({
      model: { model_name: "shared-model" },
      isPriceComparable: true,
    })
    const videoModel = createCalculatedModel({
      model: { model_name: "shared-model" },
      isPriceComparable: true,
    })
    videoModel.calculatedPrice.quote = quoteModelPrice(
      {
        usageMode: PRICING_USAGE_MODES.VIDEO,
        rates: {
          videoOutput: {
            amount: 1,
            currency: CURRENCIES.USD,
            unit: PRICE_RATE_UNITS.TOKEN,
            per: TOKENS_PER_MILLION,
          },
        },
        rules: [],
        source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
        groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
        issues: [],
      },
      { purpose: PRICING_PURPOSES.TOKEN_INDEX, usage: { input: 1 } },
    )
    render(
      <ModelDisplay
        models={[textModel, videoModel]}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={true}
        showPriceComparisonGroups={true}
        handleGroupClick={vi.fn()}
      />,
    )
    expect(screen.getAllByRole("region")).toHaveLength(2)
    expect(
      screen.getByRole("region", {
        name: "shared-model modelList:scenario.perMillionVideoTokens",
      }),
    ).toBeVisible()
    expect(
      screen.getByRole("region", {
        name: "shared-model ui:billing.tokenBased",
      }),
    ).toBeVisible()
  })

  it("shows separate comparison regions for each exact model and billing mode", () => {
    const secondAccountSource = createAccountSource({
      ...ACCOUNT_FIXTURE,
      id: "account-2",
      name: "Account Two",
    })

    render(
      <ModelDisplay
        models={[
          createCalculatedModel({
            model: { model_name: "shared-model" },
            isLowestPrice: true,
            isPriceComparable: true,
          }),
          createCalculatedModel({
            model: { model_name: "shared-model" },
            source: secondAccountSource,
            isPriceComparable: false,
          }),
          createCalculatedModel({
            model: {
              model_name: "shared-model",
              quota_type: 1,
              model_price: 0.2,
            },
            isLowestPrice: true,
            isPriceComparable: true,
          }),
          createCalculatedModel({
            model: { model_name: "other-model" },
            isLowestPrice: true,
            isPriceComparable: true,
          }),
        ]}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.CNY }}
        showEndpointTypes={true}
        showPriceComparisonGroups={true}
        handleGroupClick={vi.fn()}
      />,
    )

    const comparisonRegions = screen.getAllByRole("region")
    expect(comparisonRegions).toHaveLength(3)
    expect(screen.getAllByTestId(TEST_IDS.virtuosoItem)).toHaveLength(3)

    const tokenGroup = screen.getByRole("region", {
      name: "shared-model ui:billing.tokenBased",
    })
    expect(
      within(tokenGroup).getByRole("heading", {
        name: "shared-model",
        level: 2,
      }),
    ).not.toHaveClass("sr-only")
    const perCallGroup = screen.getByRole("region", {
      name: "shared-model ui:billing.perCall",
    })
    const comparableOffers = within(tokenGroup).getByRole("list", {
      name: "modelList:priceComparison.results.comparable",
    })
    const notComparedOffers = within(tokenGroup).getByRole("list", {
      name: "modelList:priceComparison.results.notCompared",
    })
    expect(within(comparableOffers).getAllByRole("listitem")).toHaveLength(1)
    expect(within(notComparedOffers).getAllByRole("listitem")).toHaveLength(1)
    expect(within(tokenGroup).getByRole("note")).toHaveTextContent(
      "modelList:priceComparison.results.notComparedHint",
    )
    expect(
      within(perCallGroup).getAllByTestId(TEST_IDS.modelItem),
    ).toHaveLength(1)
    expect(
      within(tokenGroup).getByText(
        "modelList:priceComparison.results.notComparedHint",
      ),
    ).toBeVisible()
    expect(
      within(perCallGroup).queryByRole("list", {
        name: "modelList:priceComparison.results.notCompared",
      }),
    ).not.toBeInTheDocument()
  })

  it("renders normalized model aliases in one comparison region", () => {
    const secondAccountSource = createAccountSource({
      ...ACCOUNT_FIXTURE,
      id: "account-2",
      name: "Account Two",
    })
    const comparableModelIdentity = {
      key: "normalized:4-5-claude-sonnet",
      displayName: "claude-4.5-sonnet",
    }

    render(
      <ModelDisplay
        models={[
          createCalculatedModel({
            model: { model_name: "claude-4.5-sonnet" },
            comparableModelIdentity,
            isLowestPrice: true,
            isPriceComparable: true,
          }),
          createCalculatedModel({
            model: { model_name: "gateway/claude_sonnet_4_5:free" },
            source: secondAccountSource,
            comparableModelIdentity,
            isPriceComparable: true,
          }),
        ]}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.CNY }}
        showEndpointTypes={true}
        showPriceComparisonGroups={true}
        handleGroupClick={vi.fn()}
      />,
    )

    const comparisonRegion = screen.getByRole("region", {
      name: "claude-4.5-sonnet ui:billing.tokenBased",
    })
    expect(screen.getAllByRole("region")).toHaveLength(1)
    expect(
      within(comparisonRegion).getAllByTestId(TEST_IDS.modelItem),
    ).toHaveLength(2)
  })

  it("derives account exchange rates, group mode, and account verification summaries for rendered model cards", async () => {
    const user = userEvent.setup()
    const onVerifyModel = vi.fn()
    const onVerifyCliSupport = vi.fn()
    const onOpenModelKeyDialog = vi.fn()
    const handleGroupClick = vi.fn()
    const accountSummaryTarget = requireHistoryTarget(
      createAccountModelVerificationHistoryTarget("account-1", "gpt-4o-mini"),
    )
    const accountSummaryKey =
      serializeVerificationHistoryTarget(accountSummaryTarget)

    render(
      <ModelDisplay
        models={[
          createCalculatedModel({
            effectiveGroup: "vip",
          }),
          createCalculatedModel({
            model: {
              model_name: "gemini-1.5-pro",
              enable_groups: ["default"],
            },
            effectiveGroup: "default",
            source: {
              ...ACCOUNT_SOURCE,
              account: {
                ...ACCOUNT_SOURCE.account,
                id: "account-2",
                balance: { USD: 0, CNY: 60 },
                exchangeRate: undefined,
              },
            },
          }),
        ]}
        verificationSummariesByKey={{
          [accountSummaryKey]: { status: "success" } as any,
        }}
        onVerifyModel={onVerifyModel}
        onVerifyCliSupport={onVerifyCliSupport}
        onOpenModelKeyDialog={onOpenModelKeyDialog}
        priceDisplay={{ target: CURRENCIES.CNY }}
        showEndpointTypes={true}
        handleGroupClick={handleGroupClick}
        displayCapabilities={{ canVerify: true } as any}
      />,
    )

    const [accountItem, defaultRateItem] = screen.getAllByTestId(
      TEST_IDS.modelItem,
    )

    expect(accountItem).toHaveAttribute("data-source-kind", "account")
    expect(accountItem).toHaveAttribute("data-exchange-rate", "8")
    expect(accountItem).toHaveAttribute("data-effective-group", "vip")
    expect(accountItem).toHaveAttribute("data-summary-status", "success")

    const firstRowProps = modelItemSpy.mock.calls[0]?.[0]
    expect(firstRowProps.groupContext).toEqual({
      accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
      supportedGroups: ["default", "vip"],
      usableGroups: ["default", "vip"],
      priceableGroups: ["default", "vip"],
    })
    expect(firstRowProps.activeGroupContext).toEqual({
      activeUsableGroups: ["default", "vip"],
      activePriceableGroups: ["default", "vip"],
      actionGroups: ["vip"],
    })

    expect(defaultRateItem).toHaveAttribute("data-exchange-rate", "undefined")
    expect(defaultRateItem).toHaveAttribute("data-summary-status", "none")

    await user.click(screen.getByRole("button", { name: "verify-gpt-4o-mini" }))
    await user.click(
      screen.getByRole("button", { name: "verify-cli-gpt-4o-mini" }),
    )
    await user.click(screen.getByRole("button", { name: "key-gpt-4o-mini" }))

    expect(onVerifyModel).toHaveBeenCalledWith(ACCOUNT_SOURCE, "gpt-4o-mini", [
      "vip",
    ])
    expect(onVerifyCliSupport).toHaveBeenCalledWith(
      ACCOUNT_SOURCE,
      "gpt-4o-mini",
    )
    expect(onOpenModelKeyDialog).toHaveBeenCalledWith(
      ACCOUNT_SOURCE.account,
      "gpt-4o-mini",
      ["default", "vip"],
    )
    expect(handleGroupClick).not.toHaveBeenCalled()
  })

  it("omits verification history when a comparison offer has no valid history target", () => {
    const sourceWithoutHistoryTarget = createAccountSource({
      ...ACCOUNT_FIXTURE,
      id: " ",
    })

    render(
      <ModelDisplay
        models={[
          createCalculatedModel({
            source: sourceWithoutHistoryTarget,
            isPriceComparable: true,
          }),
        ]}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.CNY }}
        showEndpointTypes={true}
        showPriceComparisonGroups={true}
        handleGroupClick={vi.fn()}
      />,
    )

    expect(modelItemSpy.mock.calls.at(-1)?.[0].verificationSummary).toBeNull()
  })

  it("uses profile verification summaries without inventing group selection for profile-backed items", () => {
    const profileSummaryTarget = requireHistoryTarget(
      createProfileModelVerificationHistoryTarget(
        "profile-1",
        "claude-3-5-sonnet",
      ),
    )
    const profileSummaryKey =
      serializeVerificationHistoryTarget(profileSummaryTarget)

    render(
      <ModelDisplay
        models={[
          createCalculatedModel({
            model: {
              model_name: "claude-3-5-sonnet",
              enable_groups: ["vip"],
            },
            source: PROFILE_SOURCE,
          }),
        ]}
        verificationSummariesByKey={{
          [profileSummaryKey]: { status: "failed" } as any,
        }}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={false}
        handleGroupClick={vi.fn()}
      />,
    )

    expect(screen.getByTestId(TEST_IDS.modelItem)).toHaveAttribute(
      "data-source-kind",
      "profile",
    )
    expect(screen.getByTestId(TEST_IDS.modelItem)).toHaveAttribute(
      "data-effective-group",
      "",
    )
    expect(screen.getByTestId(TEST_IDS.modelItem)).toHaveAttribute(
      "data-summary-status",
      "failed",
    )
    expect(
      screen.queryByRole("button", { name: "key-claude-3-5-sonnet" }),
    ).not.toBeInTheDocument()
  })

  it("preserves expanded state for the same model across refreshed model data", async () => {
    const user = userEvent.setup()
    const initialModels = [
      createCalculatedModel({}),
      createCalculatedModel({
        model: {
          model_name: "gemini-1.5-pro",
          enable_groups: ["default"],
        },
      }),
    ]
    const refreshedModels = [
      createCalculatedModel({
        model: {
          model_name: "gemini-1.5-pro",
          enable_groups: ["default"],
        },
        calculatedPrice: {
          input: 3,
        },
      }),
      createCalculatedModel({
        calculatedPrice: {
          input: 4,
        },
      }),
    ]

    const { rerender } = render(
      <ModelDisplay
        models={initialModels}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.CNY }}
        showEndpointTypes={true}
        handleGroupClick={vi.fn()}
      />,
    )

    await user.click(screen.getByRole("button", { name: "toggle-gpt-4o-mini" }))

    expect(getRenderedModelItem("gpt-4o-mini")).toHaveAttribute(
      "data-expanded",
      "true",
    )

    rerender(
      <ModelDisplay
        models={refreshedModels}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.CNY }}
        showEndpointTypes={true}
        handleGroupClick={vi.fn()}
      />,
    )

    expect(getRenderedModelItem("gpt-4o-mini")).toHaveAttribute(
      "data-expanded",
      "true",
    )
    expect(
      screen.getByRole("button", { name: "toggle-gpt-4o-mini" }),
    ).toBeInTheDocument()
  })

  it("clears expanded state when a model is removed and later re-added", async () => {
    const user = userEvent.setup()
    const initialModels = [
      createCalculatedModel({}),
      createCalculatedModel({
        model: {
          model_name: "gemini-1.5-pro",
          enable_groups: ["default"],
        },
      }),
    ]
    const modelsWithoutExpandedRow = [
      createCalculatedModel({
        model: {
          model_name: "gemini-1.5-pro",
          enable_groups: ["default"],
        },
      }),
    ]
    const readdedModels = [
      createCalculatedModel({
        calculatedPrice: {
          input: 4,
        },
      }),
      createCalculatedModel({
        model: {
          model_name: "gemini-1.5-pro",
          enable_groups: ["default"],
        },
      }),
    ]

    const { rerender } = render(
      <ModelDisplay
        models={initialModels}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.CNY }}
        showEndpointTypes={true}
        handleGroupClick={vi.fn()}
      />,
    )

    await user.click(screen.getByRole("button", { name: "toggle-gpt-4o-mini" }))

    expect(getRenderedModelItem("gpt-4o-mini")).toHaveAttribute(
      "data-expanded",
      "true",
    )

    rerender(
      <ModelDisplay
        models={modelsWithoutExpandedRow}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.CNY }}
        showEndpointTypes={true}
        handleGroupClick={vi.fn()}
      />,
    )

    rerender(
      <ModelDisplay
        models={readdedModels}
        verificationSummariesByKey={{}}
        priceDisplay={{ target: CURRENCIES.CNY }}
        showEndpointTypes={true}
        handleGroupClick={vi.fn()}
      />,
    )

    expect(getRenderedModelItem("gpt-4o-mini")).toHaveAttribute(
      "data-expanded",
      "false",
    )
  })
})
