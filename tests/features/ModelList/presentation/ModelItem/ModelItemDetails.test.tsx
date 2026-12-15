import userEvent from "@testing-library/user-event"
import React, { type ComponentProps } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { MODEL_GROUP_ACCESS_STATES } from "~/features/ModelList/groups/groupContext"
import { ModelItemDetails } from "~/features/ModelList/presentation/ModelItem/ModelItemDetails"
import {
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
} from "~/services/modelList/pricingModel"
import { CALCULATED_PRICE_KINDS } from "~/services/modelPricing/pricingConstants"
import { render, screen } from "~~/tests/test-utils/render"

const { formatPriceMock, getEndpointTypesTextMock, isTokenBillingTypeMock } =
  vi.hoisted(() => ({
    formatPriceMock: vi.fn(),
    getEndpointTypesTextMock: vi.fn(),
    isTokenBillingTypeMock: vi.fn(),
  }))

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>()

  return {
    ...actual,
    useTranslation: () => ({
      i18n: { language: "en" },
      t: (key: string, options?: { group?: string; ratio?: number }) => {
        if (key === "groupRatioTooltip" && options?.group) {
          return `${key}:${options.group}:${options.ratio}`
        }

        return options?.group ? `${key}:${options.group}` : key
      },
    }),
  }
})

vi.mock("~/contexts/UserPreferencesContext", () => ({
  UserPreferencesProvider: ({ children }: { children: React.ReactNode }) =>
    children,
  useUserPreferencesContext: () => ({}),
}))

vi.mock("~/services/models/utils/modelPricing", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("~/services/models/utils/modelPricing")
  >()),
  formatPrice: (...args: unknown[]) => formatPriceMock(...args),
  getEndpointTypesText: (...args: unknown[]) =>
    getEndpointTypesTextMock(...args),
  isTokenBillingType: (...args: unknown[]) => isTokenBillingTypeMock(...args),
  resolvePriceAmount: (amount: number, currency: string, rate: number) =>
    currency === "CNY" ? amount * rate : amount,
}))

const baseProps: ComponentProps<typeof ModelItemDetails> = {
  model: {
    enable_groups: ["default", "vip"],
    supported_endpoint_types: ["chat", "embeddings"],
    quota_type: 1,
  } as any,
  calculatedPrice: {
    kind: CALCULATED_PRICE_KINDS.TOKEN,
    usdPerMillionTokens: { input: 1, output: 2 },
  } as any,
  exchangeRate: 7,
  priceDisplay: { target: CURRENCIES.USD, showReference: true },
  showEndpointTypes: false,
  groupRatios: { default: 1, vip: 2 },
  groupContext: {
    accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
    supportedGroups: ["default", "vip"],
    usableGroups: ["default"],
    priceableGroups: ["default"],
  },
  showGroupDetails: true,
  showPricingDetails: false,
}

function renderDetails(
  overrides: Partial<ComponentProps<typeof ModelItemDetails>> = {},
) {
  return render(<ModelItemDetails {...baseProps} {...overrides} />)
}

describe("ModelItemDetails", () => {
  it("shows native CNY token facts while browsing published prices", () => {
    renderDetails({
      model: { ...baseProps.model, quota_type: 0 },
      calculatedPrice: {
        kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
        isComparisonActive: false,
        perMillionTokens: { input: { amount: 7, currency: "CNY" } },
      } as any,
      showGroupDetails: false,
      showPricingDetails: true,
      exchangeRate: 7,
    })
    expect(
      screen.getAllByRole("term").map((label) => label.textContent),
    ).toEqual([
      "input1MTokens",
      "output1MTokens",
      "cacheRead1MTokens",
      "cacheWrite1MTokens",
    ])
    expect(screen.getAllByRole("definition")[0]).toHaveTextContent("USD: USD:1")
    expect(screen.getByText("USD: USD:1")).toBeVisible()
    expect(screen.getByText("originalPrice CNY:7")).toBeVisible()
  })
  it("keeps published tiers available in the drawer while comparing prices", () => {
    renderDetails({
      model: { ...baseProps.model, quota_type: 1 },
      calculatedPrice: {
        kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
        isComparisonActive: true,
        publishedPricing: {
          source: { kind: "catalog" },
          schedule: [
            {
              id: "720p",
              conditions: [
                { kind: "selection", axis: "videoQuality", value: "720p" },
              ],
              rates: {
                videoSeconds: {
                  amount: 0.08,
                  currency: "USD",
                  unit: "second",
                  per: 1,
                },
              },
            },
          ],
        },
      } as any,
      showGroupDetails: false,
      showPricingDetails: true,
    })

    expect(screen.getByText("scenario.publishedPrices")).toBeVisible()
    expect(screen.getByRole("group")).toHaveAccessibleName(
      /scenario\.videoQuality: 720p/,
    )
  })
  it("explains an unavailable comparison even when published pricing exists without a quote", () => {
    renderDetails({
      model: { ...baseProps.model, quota_type: 0 },
      calculatedPrice: {
        kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
        reason: MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
        isComparisonActive: true,
        publishedPricing: { schedule: [], rates: {}, source: {} },
      } as any,
      showGroupDetails: false,
      showPricingDetails: true,
    })
    expect(screen.getByText("detailedPricing")).toBeVisible()
    expect(
      screen.getByText("unavailablePriceReasons.officialPriceMissing"),
    ).toBeVisible()
  })
  beforeEach(() => {
    vi.clearAllMocks()
    formatPriceMock.mockImplementation(
      (price: number, currency: string) => `${currency}:${price}`,
    )
    getEndpointTypesTextMock.mockImplementation(
      (endpointTypes?: string[]) => endpointTypes?.join(", ") ?? "not-provided",
    )
    isTokenBillingTypeMock.mockImplementation(
      (quotaType: number) => quotaType === 0,
    )
  })

  it.each([
    { showCny: true, exchangeRate: 7, expected: "CNY: CNY:0.243" },
    {
      showCny: false,
      exchangeRate: 7,
      expected: `USD: USD:${0.243 / 7}`,
    },
    { showCny: false, exchangeRate: 0, expected: "CNY: CNY:0.243" },
  ])(
    "shows $expected for a published image rate with showCny=$showCny and exchangeRate=$exchangeRate",
    ({ showCny, exchangeRate, expected }) => {
      renderDetails({
        calculatedPrice: {
          kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
          billingMode: "per-call",
          isComparisonActive: false,
          publishedPricing: {
            source: { kind: "catalog" },
            schedule: [
              {
                id: "base",
                conditions: [],
                rates: {
                  image: {
                    amount: 0.243,
                    currency: "CNY",
                    unit: "image",
                    per: 1,
                  },
                },
              },
            ],
          },
        },
        priceDisplay: { target: showCny ? "CNY" : "USD" },
        exchangeRate,
        showGroupDetails: false,
        showPricingDetails: true,
      })

      const baseRates = screen.getByRole("group", {
        name: "scenario.baseRates",
      })
      expect(baseRates).toHaveTextContent(`${expected} / scenario.imageUnit`)
    },
  )

  it("renders nothing when every details section is disabled", () => {
    const { container } = renderDetails({
      showGroupDetails: false,
      showEndpointTypes: false,
      showPricingDetails: false,
    })

    expect(container).toBeEmptyDOMElement()
  })

  it("renders usable groups as actions and supported-only groups as read-only badges", async () => {
    const user = userEvent.setup()
    const onGroupClick = vi.fn()
    renderDetails({ onGroupClick })

    expect(screen.getByText("currentUsableGroups")).toBeInTheDocument()
    expect(screen.getByText("siteSupportedGroups")).toBeInTheDocument()

    const usableGroup = screen.getByRole("button", {
      name: "clickSwitchGroup:default (1x)",
    })
    expect(usableGroup).toHaveClass("bg-secondary")
    expect(usableGroup).toHaveTextContent("default (1x)")
    expect(usableGroup).toHaveAccessibleDescription(
      /groupRatioTooltip:default:1\s+clickSwitchGroup:default \(1x\)/,
    )

    const supportedOnlyGroup = screen.getByText("vip")
    expect(supportedOnlyGroup.tagName).toBe("SPAN")
    expect(
      screen.queryByRole("button", { name: "vip" }),
    ).not.toBeInTheDocument()
    expect(supportedOnlyGroup.closest("[data-tooltip-content]")).toBeNull()

    await user.click(usableGroup)
    expect(onGroupClick).toHaveBeenCalledWith("default")
  })

  it("keeps the selected usable group read-only", () => {
    renderDetails({ effectiveGroup: "default", onGroupClick: vi.fn() })

    expect(screen.getByText("default (1x)")).toHaveClass("bg-primary-soft")
    expect(
      screen.queryByRole("button", { name: "default (1x)" }),
    ).not.toBeInTheDocument()
  })

  it("keeps an unpriced usable group keyboard-operable without inventing a ratio", async () => {
    const user = userEvent.setup()
    const onGroupClick = vi.fn()
    renderDetails({
      model: { ...baseProps.model, enable_groups: ["vip"] },
      groupRatios: {},
      groupContext: {
        accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
        supportedGroups: ["vip"],
        usableGroups: ["vip"],
        priceableGroups: [],
      },
      onGroupClick,
    })

    const vipGroup = screen.getByRole("button", {
      name: "clickSwitchGroup:vip",
    })
    expect(screen.queryByText("vip (1x)")).not.toBeInTheDocument()
    expect(vipGroup).toHaveTextContent("vip")
    expect(vipGroup).toHaveAccessibleDescription(
      /groupRatioUnavailable\s+clickSwitchGroup:vip/,
    )

    await user.tab()
    expect(vipGroup).toHaveFocus()
    await user.keyboard("{Enter}")
    await user.keyboard(" ")
    expect(onGroupClick).toHaveBeenNthCalledWith(1, "vip")
    expect(onGroupClick).toHaveBeenNthCalledWith(2, "vip")
  })

  it("hides group UI for not-applicable sources even when raw groups exist", () => {
    const { container } = renderDetails({
      groupContext: {
        accessState: MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE,
        supportedGroups: ["default", "vip"],
        usableGroups: [],
        priceableGroups: [],
      },
      showGroupDetails: true,
    })

    expect(container).toBeEmptyDOMElement()
    expect(screen.queryByText("currentUsableGroups")).not.toBeInTheDocument()
    expect(screen.queryByText("siteSupportedGroups")).not.toBeInTheDocument()
  })

  it.each([
    { endpoints: undefined },
    { endpoints: [] },
    { endpoints: ["", " "] },
  ])(
    "hides an endpoint section without usable values: $endpoints",
    ({ endpoints }) => {
      renderDetails({
        model: {
          ...baseProps.model,
          supported_endpoint_types: endpoints,
          quota_type: 2,
        } as any,
        showGroupDetails: false,
        showEndpointTypes: true,
        showPricingDetails: true,
      })

      expect(screen.queryByText("endpointType")).not.toBeInTheDocument()
      expect(screen.queryByText("detailedPricing")).not.toBeInTheDocument()
    },
  )

  it("renders detailed token prices when available", () => {
    renderDetails({
      model: { ...baseProps.model, quota_type: 0 },
      calculatedPrice: {
        kind: CALCULATED_PRICE_KINDS.TOKEN,
        usdPerMillionTokens: { input: 1.25, output: 2.5 },
      } as any,
      showGroupDetails: false,
      showPricingDetails: true,
    })

    expect(screen.getByText("detailedPricing")).toBeInTheDocument()
    expect(screen.getByText("USD: USD:1.25")).toBeInTheDocument()
    expect(screen.getByText("≈ CNY:17.5")).toBeInTheDocument()
    expect(formatPriceMock).toHaveBeenCalledTimes(4)
  })

  it("keeps token price details visible when standalone unit prices are also published", () => {
    renderDetails({
      model: {
        ...baseProps.model,
        quota_type: 0,
        publishedUnitPrices: [
          {
            asset: {
              kind: "quota",
              id: "points",
              label: "Points",
              displayScale: 1,
              displayLabel: "points",
            },
            meter: "image",
            unit: "image",
            amount: 12,
            per: 1,
          },
        ],
      } as any,
      calculatedPrice: {
        kind: CALCULATED_PRICE_KINDS.TOKEN,
        usdPerMillionTokens: { input: 1.25, output: 2.5, cacheRead: 0.25 },
      } as any,
      showGroupDetails: false,
      showPricingDetails: true,
    })

    expect(screen.getByText("detailedPricing")).toBeVisible()
    expect(screen.getByText("USD: USD:1.25")).toBeVisible()
    expect(screen.getByText("cacheRead1MTokens")).toBeVisible()
  })

  it("renders supplied cache rates and marks missing rates as not provided", () => {
    renderDetails({
      model: { ...baseProps.model, quota_type: 0 },
      calculatedPrice: {
        kind: CALCULATED_PRICE_KINDS.TOKEN,
        usdPerMillionTokens: {
          input: 1,
          output: 2,
          cacheRead: 0.25,
        },
      } as any,
      exchangeRate: 8,
      showGroupDetails: false,
      showPricingDetails: true,
    })

    expect(screen.getByText("cacheRead1MTokens")).toBeInTheDocument()
    expect(screen.getByText("cacheWrite1MTokens")).toBeVisible()
    expect(screen.getByText("ui:billing.notProvided")).toBeVisible()
    expect(formatPriceMock).toHaveBeenCalledWith(0.25, "USD")
    expect(formatPriceMock).toHaveBeenCalledWith(2, "CNY")
  })

  it("renders cache-write pricing when supplied", () => {
    renderDetails({
      model: { ...baseProps.model, quota_type: 0 },
      calculatedPrice: {
        kind: CALCULATED_PRICE_KINDS.TOKEN,
        usdPerMillionTokens: {
          input: 1,
          output: 2,
          cacheWrite: 1.25,
        },
      } as any,
      showGroupDetails: false,
      showPricingDetails: true,
    })

    expect(screen.getByText("cacheRead1MTokens")).toBeVisible()
    expect(screen.getByText("cacheWrite1MTokens")).toBeInTheDocument()
    expect(formatPriceMock).toHaveBeenCalledWith(1.25, "USD")
  })

  it("shows an unavailable-price explanation instead of zero details", () => {
    renderDetails({
      model: {
        ...baseProps.model,
        quota_type: 0,
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.NONE,
          precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
          unavailable_reason:
            MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
        },
      },
      calculatedPrice: {
        kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
        billingMode: "token",
        reason: MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
      } as any,
      showGroupDetails: false,
      showPricingDetails: true,
    })

    expect(
      screen.getByText("unavailablePriceReasons.officialPriceMissing"),
    ).toBeInTheDocument()
    expect(screen.queryByText(/^USD:/)).not.toBeInTheDocument()
    expect(formatPriceMock).not.toHaveBeenCalled()
  })

  it("uses model unavailable metadata before the calculated-price fallback", () => {
    renderDetails({
      model: {
        ...baseProps.model,
        quota_type: 0,
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.NONE,
          precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
          unavailable_reason: MODEL_UNAVAILABLE_PRICE_REASONS.MODEL_LIST_ONLY,
        },
      },
      calculatedPrice: {
        kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
        billingMode: "token",
        reason: MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
      } as any,
      showGroupDetails: false,
      showPricingDetails: true,
    })

    expect(
      screen.getByText("unavailablePriceReasons.modelListOnly"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("unavailablePriceReasons.officialPriceMissing"),
    ).not.toBeInTheDocument()
  })

  it("uses model unavailable metadata even when calculated prices are available", () => {
    renderDetails({
      model: {
        ...baseProps.model,
        quota_type: 0,
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.NONE,
          precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
          unavailable_reason:
            MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE,
        },
      },
      showGroupDetails: false,
      showPricingDetails: true,
    })

    expect(
      screen.getByText("unavailablePriceReasons.pricingSourceUnavailable"),
    ).toBeInTheDocument()
    expect(screen.queryByText(/^USD:/)).not.toBeInTheDocument()
  })

  it("hides calculated details when an estimated price lacks the effective group ratio", () => {
    renderDetails({
      model: {
        ...baseProps.model,
        quota_type: 0,
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.OFFICIAL_RATE_ESTIMATE,
          precision: MODEL_PRICE_PRECISION_KINDS.ESTIMATED,
        },
      },
      effectiveGroup: "vip",
      groupRatios: {},
      showGroupDetails: false,
      showPricingDetails: true,
    })

    expect(
      screen.getByText("unavailablePriceReasons.groupRatioUnavailable"),
    ).toBeInTheDocument()
    expect(screen.queryByText(/^USD:/)).not.toBeInTheDocument()
    expect(formatPriceMock).not.toHaveBeenCalled()
  })
})
