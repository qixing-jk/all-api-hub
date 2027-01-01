import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { FavoriteOfferDetails } from "~/features/ModelList/workbench/FavoriteOfferDetails"
import common from "~/locales/en/common.json"
import modelList from "~/locales/en/modelList.json"
import type {
  WorkbenchPrice,
  WorkbenchSourceSnapshot,
} from "~/services/modelList/workbench"
import { QUOTE_UNITS } from "~/services/modelPricing/pricingConstants"
import { testI18n } from "~~/tests/test-utils/i18n"

testI18n.addResourceBundle("en", "modelList", modelList, true, true)
testI18n.addResourceBundle("en", "common", common, true, true)

const price: WorkbenchPrice = {
  amount: 1,
  currency: "USD",
  unit: QUOTE_UNITS.MILLION_SELECTED_TOKENS,
}
const dateFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC" })

function renderOffers(
  overrides: {
    offers?: Record<string, unknown>
    testItems?: unknown
    accounts?: unknown
    dateFormat?: Intl.DateTimeFormat
    isOnline?: boolean
  } = {},
) {
  return render(
    <FavoriteOfferDetails
      offers={
        {
          rows: [],
          lowest: undefined,
          snapshot: undefined,
          stale: false,
          count: 0,
          referenceMinimum: false,
          ...overrides.offers,
        } as never
      }
      testItems={(overrides.testItems ?? []) as never}
      accounts={(overrides.accounts ?? []) as never}
      dateFormat={overrides.dateFormat ?? dateFormat}
      isOnline={overrides.isOnline ?? true}
    />,
  )
}

describe("FavoriteOfferDetails", () => {
  it("uses the original-key label when saved runtime and token names are absent", () => {
    renderOffers({
      offers: {
        rows: [
          { id: "runtime", name: "Runtime", price },
          { id: "token", name: "Token", price },
        ],
        lowest: price,
        count: 2,
      },
      testItems: [
        {
          favorite: { offerId: "runtime" },
          sourceIdentity: { kind: "account-runtime-key" },
        },
        {
          favorite: { offerId: "token" },
          sourceIdentity: { kind: "account-token" },
        },
      ],
    })
    expect(screen.getAllByText(/Original key/)).toHaveLength(2)
  })

  it("renders missing sources, reference prices, keys, and stale reasons", () => {
    const rows: WorkbenchSourceSnapshot[] = [
      {
        id: "account:north:",
        name: "Northstar",
        accountId: "north",
        price,
        stale: true,
        staleReason: "failed",
        referenceCatalog: true,
      } as WorkbenchSourceSnapshot,
      {
        id: "account:south:",
        name: "Southstar",
        price: undefined,
        stale: false,
        planRestricted: true,
      } as WorkbenchSourceSnapshot,
    ]
    renderOffers({
      offers: {
        rows,
        lowest: price,
        stale: false,
        count: 1,
        referenceMinimum: true,
        snapshot: {
          modelId: "gpt-4o",
          capturedAt: 1_700_000_000_000,
          refreshFailedAt: 1_700_000_001_000,
          missingSourceIds: ["north", "unknown"],
          sources: rows,
        },
      },
      accounts: [{ id: "north", name: "Northstar" }] as never,
      testItems: [
        {
          favorite: {
            offerId: "account:north:",
            chooseFrom: [],
          },
          sourceIdentity: {
            kind: "account-token",
            tokenName: "Token One",
          },
        },
      ] as never,
    })

    expect(screen.getAllByText(/Northstar/).length).toBeGreaterThan(0)
    expect(screen.getByText(/Unknown source/)).toBeVisible()
    expect(screen.getByText(/Reference price/)).toBeVisible()
    expect(screen.getAllByText(/Refresh failed/).length).toBeGreaterThan(0)
    expect(
      screen.getByText(/Your current plan does not support this model/),
    ).toBeVisible()
  })

  it("uses offline and skipped labels for a saved quote with a tiny increase", () => {
    const rows: WorkbenchSourceSnapshot[] = [
      {
        id: "account:north:",
        name: "Northstar",
        price: { ...price, amount: 1.0001 },
        stale: true,
        staleReason: "skipped",
      },
    ]
    renderOffers({
      isOnline: false,
      offers: {
        rows,
        lowest: price,
        stale: true,
        count: 0,
        referenceMinimum: false,
        snapshot: { modelId: "gpt-4o", capturedAt: 1, sources: rows },
      },
    })
    expect(screen.getByText(/Changes are not calculated offline/)).toBeVisible()
    expect(screen.getByText(/Skipped this refresh/)).toBeVisible()
  })

  it("labels runtime, token, and pending test keys from their saved identities", () => {
    renderOffers({
      offers: {
        rows: [
          { id: "account:north:", name: "Northstar", price },
          { id: "account:south:", name: "Southstar", price },
          { id: "account:west:", name: "Weststar", price },
        ],
        lowest: price,
        count: 3,
      },
      testItems: [
        {
          favorite: { offerId: "account:north:" },
          sourceIdentity: {
            kind: "account-runtime-key",
            runtimeKeyName: "Runtime One",
          },
        },
        {
          favorite: { offerId: "account:south:" },
          sourceIdentity: { kind: "account-token", tokenName: "Token Two" },
        },
        {
          favorite: { offerId: "account:west:" },
          sourceIdentity: undefined,
        },
      ] as never,
    })

    expect(screen.getByText(/Runtime One/)).toBeVisible()
    expect(screen.getByText(/Token Two/)).toBeVisible()
    expect(screen.getByText(/Confirm an available key/i)).toBeVisible()
  })
})
