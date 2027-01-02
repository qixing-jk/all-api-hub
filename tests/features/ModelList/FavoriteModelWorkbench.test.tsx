import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, vi } from "vitest"

import { MODEL_MANAGEMENT_SOURCE_KINDS } from "~/features/ModelList/catalog/modelManagementSources"
import type { CalculatedModelItem } from "~/features/ModelList/presentation/modelListItems"
import { FavoriteModelWorkbench } from "~/features/ModelList/workbench/FavoriteModelWorkbench"
import common from "~/locales/en/common.json"
import modelList from "~/locales/en/modelList.json"
import { MODEL_LIST_SOURCE_IDENTITY_KINDS } from "~/services/modelCatalog/sourceIdentity"
import {
  QUOTE_STATUSES,
  QUOTE_UNITS,
} from "~/services/modelPricing/pricingConstants"
import { testI18n } from "~~/tests/test-utils/i18n"

testI18n.addResourceBundle("en", "common", common, true, true)
testI18n.addResourceBundle("en", "modelList", modelList, true, true)

function workbenchDefaults() {
  return {
    query: "",
    onQueryChange: vi.fn(),
    catalog: {
      accounts: [{ id: "north", name: "Northstar" }],
      profiles: [],
      selectedSourceValue: "all",
      setSelectedSourceValue: vi.fn(),
      totalModels: 2,
      canLoadAllAccounts: true,
      suggestAllAccounts: true,
      onOpenAccounts: vi.fn(),
      onOpenProfiles: vi.fn(),
    },
    onRename: vi.fn(),
    onView: vi.fn(),
    onAdd: vi.fn(),
    onBrowseCatalog: vi.fn(),
    onFindSimilar: vi.fn(),
    onFavoriteId: vi.fn(),
    onCorrectId: vi.fn(),
    onOpenKeys: vi.fn(),
    selectedId: null,
    onSelect: vi.fn(),
    modelIdentity: (id: string) => id,
    isLoading: false,
    hasStorageError: false,
    onRetryStorage: vi.fn(),
    onRetryCatalog: vi.fn(),

    onRemoveFavorite: vi.fn(),
    onRefreshModel: vi.fn(),
    onTestModel: vi.fn(),
  }
}

describe("FavoriteModelWorkbench", () => {
  const noPricesYet = "No prices yet for this model."
  const noMatchingQuote = "No quotes found for m."

  it.each([
    {
      label: "first empty state",
      snapshot: undefined,
      reason: noPricesYet,
      excluded: noMatchingQuote,
    },
    {
      label: "comparison with no matching model",
      snapshot: { modelId: "m", capturedAt: 1, notFoundAt: 1, sources: [] },
      reason: noMatchingQuote,
      excluded: noPricesYet,
    },
    {
      label: "confirmed comparison without a matching model",
      snapshot: { modelId: "m", notFoundAt: 1, sources: [] },
      reason: noMatchingQuote,
      excluded: noPricesYet,
    },
  ])(
    "shows one accessible reason for the $label",
    ({ snapshot, reason, excluded }) => {
      const defaults = workbenchDefaults()
      render(
        <I18nextProvider i18n={testI18n}>
          <FavoriteModelWorkbench
            {...defaults}
            catalog={{ ...defaults.catalog, selectedSourceValue: "" }}
            favorites={[{ id: "m", name: "M" }]}
            snapshotsById={new Map(snapshot ? [["m", snapshot]] : [])}
            models={[]}
            isOnline
            hasModelData={false}
          />
        </I18nextProvider>,
      )

      expect(screen.queryByText("Catalog source")).not.toBeInTheDocument()
      expect(screen.queryByText("Comparable sources")).not.toBeInTheDocument()
      expect(
        screen.getByRole("button", {
          name: snapshot ? "Refresh prices" : "Get latest prices",
        }),
      ).toBeEnabled()
      expect(
        screen.queryByRole("button", {
          name: snapshot ? "Get latest prices" : "Refresh prices",
        }),
      ).not.toBeInTheDocument()
      const reasonText = screen.getByText(reason, { exact: true })
      expect(reasonText).toBeVisible()
      expect(screen.getAllByText(reason, { exact: true })).toHaveLength(1)
      expect(
        screen.queryByText(excluded, { exact: true }),
      ).not.toBeInTheDocument()
      const note = screen.getByRole("note")
      const testButton = screen.getByRole("button", { name: "Test model" })
      expect(note).toContainElement(reasonText)
      expect(testButton).toHaveAttribute("aria-describedby", reasonText.id)
      expect(
        within(screen.getByRole("region", { name: "Offers" })).queryByText(
          "No local snapshot",
          { exact: true },
        ),
      ).not.toBeInTheDocument()
    },
  )

  it("does not call historical quote absence a current-source no-match after catalog failure", () => {
    const defaults = workbenchDefaults()
    render(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...defaults}
          catalog={{
            ...defaults.catalog,
            selectedSourceValue: "account:north",
            failureMessage: "Catalog request failed",
          }}
          favorites={[{ id: "m", name: "M" }]}
          snapshotsById={
            new Map([
              [
                "m",
                {
                  modelId: "m",
                  capturedAt: 1,
                  sources: [],
                },
              ],
            ])
          }
          models={[]}
          isOnline
          hasModelData
        />
      </I18nextProvider>,
    )

    expect(screen.getByText("Catalog request failed")).toBeVisible()
    expect(
      screen.queryByText("No quotes found for m from Northstar.", {
        exact: true,
      }),
    ).toBeNull()
    expect(screen.getByText("No prices yet for this model.")).toBeVisible()
  })

  it("labels absent timestamps and renders pure refresh failures without missing sources", () => {
    const defaults = workbenchDefaults()
    render(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...defaults}
          catalog={{ ...defaults.catalog, selectedSourceValue: "" }}
          favorites={[{ id: "m", name: "M" }]}
          snapshotsById={
            new Map([["m", { modelId: "m", refreshFailedAt: 1, sources: [] }]])
          }
          models={[]}
          isOnline
          hasModelData={false}
        />
      </I18nextProvider>,
    )

    expect(screen.queryByText(/Last checked ·/)).toBeNull()
    expect(
      screen.getByText(/Last refresh did not update the saved quotes/),
    ).toBeVisible()
  })

  it("keeps the selected source visible after closing its picker", async () => {
    const user = userEvent.setup()
    const defaults = workbenchDefaults()
    render(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...defaults}
          catalog={{
            ...defaults.catalog,
            selectedSourceValue: "account:north",
          }}
          favorites={[{ id: "m", name: "M" }]}
          snapshotsById={new Map()}
          models={[]}
          isOnline
          hasModelData
        />
      </I18nextProvider>,
    )

    expect(screen.getByText("Viewing source: Northstar")).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Change source" }))
    expect(
      screen.getByRole("combobox", { name: "Select Source" }),
    ).toBeVisible()
  })
  it("keeps an unsaved name editable on failure and returns focus after retry", async () => {
    const user = userEvent.setup()
    const onRename = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true)
    render(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...workbenchDefaults()}
          favorites={[{ id: "gpt-4o", name: "gpt-4o" }]}
          snapshotsById={new Map()}
          models={[]}
          isOnline={false}
          hasModelData={false}
          onRename={onRename}
        />
      </I18nextProvider>,
    )
    const rename = () =>
      screen.getByRole("button", { name: "Edit display name" })
    await user.click(rename())
    const field = screen.getByRole("textbox", { name: "Display name" })
    await user.clear(field)
    await user.type(field, "Main{Enter}")
    expect(field).toHaveValue("Main")
    expect(
      screen.getByRole("button", { name: "Copy model ID (gpt-4o)" }),
    ).toBeEnabled()
    await user.click(screen.getByRole("button", { name: "Save" }))
    expect(onRename).toHaveBeenCalledTimes(2)
    expect(onRename).toHaveBeenLastCalledWith("gpt-4o", "Main")
    expect(rename()).toHaveFocus()
  })

  it.each(["Alias", "gpt-4o"])(
    "copies the request ID for %s and allows retry after denial",
    async (name) => {
      const user = userEvent.setup()
      const write = vi
        .spyOn(navigator.clipboard, "writeText")
        .mockRejectedValueOnce(new Error("denied"))
      render(
        <I18nextProvider i18n={testI18n}>
          <FavoriteModelWorkbench
            {...workbenchDefaults()}
            favorites={[{ id: "gpt-4o", name }]}
            snapshotsById={new Map()}
            models={[]}
            isOnline={false}
            hasModelData={false}
          />
        </I18nextProvider>,
      )
      const copy = screen.getByRole("button", {
        name: "Copy model ID (gpt-4o)",
      })
      expect(copy.textContent).toBe("")
      await user.click(copy)
      expect(write).toHaveBeenCalledWith("gpt-4o")
      await user.click(copy)
      expect(await navigator.clipboard.readText()).toBe("gpt-4o")
      expect(screen.getByRole("heading", { name })).toBeVisible()
      write.mockRestore()
    },
  )

  it.each([
    [
      0.4,
      true,
      [
        "+50% vs. lowest price",
        "+62.5% vs. lowest price",
        "<+0.1% vs. lowest price",
      ],
    ],
    [0, true, []],
    [0.4, false, []],
  ] as const)(
    "shows only comparable increases over minimum %s when online=%s",
    (minimum, isOnline, expected) => {
      const price = { currency: "USD", unit: "per-million", amount: 0.6 }
      const sources = [
        { price: { ...price, amount: minimum } },
        { price: { ...price, amount: minimum } },
        { price },
        { price: { ...price, amount: 0.65 } },
        { price: { ...price, amount: 0.4001 } },
        { price, stale: true },
        { price: { ...price, currency: "CNY" } },
        { price: { ...price, unit: QUOTE_UNITS.REQUEST } },
        { price: { ...price, comparisonPriceDomain: "another-tier" } },
      ].map((row, index) => ({
        id: String(index),
        name: `Source ${index}`,
        stale: false,
        ...row,
      }))
      render(
        <I18nextProvider i18n={testI18n}>
          <FavoriteModelWorkbench
            {...workbenchDefaults()}
            favorites={[{ id: "model", name: "Model" }]}
            snapshotsById={new Map([["model", { modelId: "model", sources }]])}
            models={[]}
            isOnline={isOnline}
            hasModelData={false}
          />
        </I18nextProvider>,
      )
      expect(
        screen
          .queryAllByText(/vs\. lowest price$/)
          .map((node) => node.textContent),
      ).toEqual(expected)
      expect(screen.queryAllByText("Lowest")).toHaveLength(isOnline ? 2 : 0)
    },
  )

  it.each([
    ["partial", 2],
    ["partial", 1],
    ["total", 2],
  ] as const)(
    "excludes failed quotes after a %s refresh with %i live rows",
    (failure, liveRows) => {
      const models = [
        { id: "account:failed:", name: "Northstar", amount: 0.1 },
        { id: "account:current:", name: "Southstar", amount: 0.5 },
      ].map(({ id, name, amount }) => ({
        model: { model_name: "gpt-4o" },
        source: {
          kind: MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
          value: id.split(":")[1],
          account: { name },
          capabilities: { supportsBatchCredentialVerification: false },
        },
        sourceIdentity: { id: id.slice(0, -1) },
        calculatedPrice: {
          quote: {
            status: QUOTE_STATUSES.COMPLETE,
            amount,
            currency: "USD",
            unit: "per-million",
          },
        },
        effectiveGroup: undefined,
      })) as unknown as CalculatedModelItem[]
      const staleSources = [
        {
          id: "account:failed:",
          name: "Northstar",
          price: { amount: 0.1, currency: "USD", unit: "per-million" },
          stale: true,
        },
        {
          id: "account:current:",
          name: "Southstar",
          price: { amount: 0.5, currency: "USD", unit: "per-million" },
          stale: false,
        },
      ]
      render(
        <I18nextProvider i18n={testI18n}>
          <FavoriteModelWorkbench
            {...workbenchDefaults()}
            favorites={[{ id: "gpt-4o", name: "GPT-4o" }]}
            snapshotsById={
              new Map([
                [
                  "gpt-4o",
                  {
                    modelId: "gpt-4o",
                    capturedAt:
                      failure === "partial"
                        ? 1_800_000_000_000
                        : 1_799_999_999_000,
                    lowestPrice: {
                      amount: failure === "partial" ? 0.5 : 0.1,
                      currency: "USD",
                      unit: "per-million",
                    },
                    sources: staleSources,
                    refreshFailedAt: 1_800_000_000_000,
                  },
                ],
              ])
            }
            models={models.slice(0, liveRows)}
            isOnline
            hasModelData
          />
        </I18nextProvider>,
      )

      expect(
        screen.getByText("Comparable sources").parentElement,
      ).toHaveTextContent(
        failure === "partial" ? "Comparable sources1" : "Comparable sources0",
      )
      expect(
        screen.getAllByText(/USD 0\.5000 \/ million tokens/),
      ).not.toHaveLength(0)
      expect(screen.getByText(/Northstar/)).toBeVisible()
      expect(
        within(screen.getByRole("region", { name: "Offers" })).getByRole(
          "status",
        ),
      ).toHaveTextContent(
        failure === "partial"
          ? "Some quotes could not be updated"
          : "Last refresh did not update the saved quotes",
      )
      expect(screen.getAllByText(/Not updated/)).not.toHaveLength(0)
      const lowestPrice = screen.getByText(
        failure === "total" ? "Last saved minimum" : "Lowest price",
      ).parentElement
      expect(lowestPrice).toHaveTextContent(
        failure === "partial"
          ? "USD 0.5000 / million tokens"
          : "USD 0.1000 / million tokens",
      )
      expect(lowestPrice).not.toHaveTextContent("Not updated")
      if (failure === "total")
        expect(lowestPrice).toHaveTextContent("Last saved minimum")
      const favoriteRow = screen.getByRole("button", { name: /GPT-4o/ })
      expect(favoriteRow).toHaveTextContent(
        failure === "total" ? "USD 0.1000" : "USD 0.5000",
      )
      expect(favoriteRow).not.toHaveTextContent("Not updated")
      if (failure === "total")
        expect(favoriteRow).toHaveTextContent("Last saved minimum")
      expect(
        screen.getByText(
          failure === "total" ? "Change: Not updated" : "Change: Updated",
        ),
      ).toBeVisible()
    },
  )

  it("combines saved failures with live provider offers and counts only comparable sources", () => {
    const publicOffer = {
      model: { model_name: "m" },
      source: {
        kind: MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
        value: "a",
        account: { name: "Representative" },
        capabilities: { supportsBatchCredentialVerification: false },
      },
      sourceIdentity: {
        kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.PROVIDER_CATALOG,
        id: "provider-catalog:p",
        providerName: "Public provider",
      },
      calculatedPrice: {
        quote: {
          status: QUOTE_STATUSES.COMPLETE,
          amount: 2,
          currency: "USD",
          unit: QUOTE_UNITS.REQUEST,
        },
      },
    }
    const models = [
      {
        ...publicOffer,
        sourceIdentity: { id: "unknown-unit" },
        calculatedPrice: {
          quote: {
            ...publicOffer.calculatedPrice.quote,
            amount: 0.01,
            unit: "legacy-internal-value",
          },
        },
      },
      publicOffer,
      { ...publicOffer, effectiveGroup: "vip" },
      {
        ...publicOffer,
        sourceIdentity: { id: "unpriced" },
        calculatedPrice: {},
      },
      {
        ...publicOffer,
        sourceIdentity: { id: "failed" },
        effectiveGroup: "old",
        calculatedPrice: {
          quote: { ...publicOffer.calculatedPrice.quote, amount: 0.01 },
        },
      },
      {
        ...publicOffer,
        sourceIdentity: { id: "currency-mismatch" },
        calculatedPrice: {
          quote: { ...publicOffer.calculatedPrice.quote, currency: "CNY" },
        },
      },
    ] as unknown as CalculatedModelItem[]
    render(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...workbenchDefaults()}
          favorites={[{ id: "m", name: "M" }]}
          snapshotsById={
            new Map([
              [
                "m",
                {
                  modelId: "m",
                  capturedAt: 100,
                  refreshFailedAt: 100,
                  sources: [
                    {
                      id: "failed:",
                      name: "Failed only",
                      stale: true,
                      price: {
                        amount: 0.1,
                        currency: "USD",
                        unit: QUOTE_UNITS.REQUEST,
                      },
                    },
                  ],
                },
              ],
            ])
          }
          models={models}
          catalogTimes={
            new Map([
              ["provider-catalog:p", 200],
              ["currency-mismatch", 200],
              ["unknown-unit", 200],
              ["unpriced", 200],
              ["failed", 50],
            ])
          }
          isOnline
          hasModelData
        />
      </I18nextProvider>,
    )
    expect(screen.getByRole("region", { name: "Offers" })).toHaveTextContent(
      "Failed only",
    )
    const failedOffer = screen.getByText("Failed only").closest("li")
    expect(failedOffer).toHaveTextContent("Not updated")
    expect(failedOffer).toHaveTextContent("USD 0.1000 / call")
    expect(screen.getAllByText("Public provider")).toHaveLength(2)
    expect(screen.getByText("Lowest price").parentElement).toHaveTextContent(
      "USD 2.0000",
    )
    expect(
      screen.getByRole("region", { name: "Offers" }),
    ).not.toHaveTextContent("USD 0.0100")
    expect(
      screen.getByText("Comparable sources").parentElement,
    ).toHaveTextContent("Comparable sources1")
    expect(screen.getByRole("button", { name: "Test model" })).toBeDisabled()
    expect(
      screen.getByText("None of the loaded sources can test this model.", {
        exact: true,
      }),
    ).toBeVisible()
    expect(screen.queryByRole("combobox", { name: "Select Source" })).toBeNull()
    expect(screen.queryByText("Switch to all accounts")).not.toBeInTheDocument()
  })

  it("does not display an older minimum when the current source has no comparable quote", () => {
    const models = [
      {
        model: { model_name: "m" },
        source: {
          kind: MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
          value: "a",
          account: { name: "A" },
          capabilities: { supportsBatchCredentialVerification: false },
        },
        calculatedPrice: {},
      },
    ] as unknown as CalculatedModelItem[]
    render(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...workbenchDefaults()}
          favorites={[{ id: "m", name: "M" }]}
          snapshotsById={
            new Map([
              [
                "m",
                {
                  modelId: "m",
                  capturedAt: 100,
                  lowestPrice: {
                    amount: 2,
                    currency: "USD",
                    unit: QUOTE_UNITS.REQUEST,
                  },
                  sources: [],
                },
              ],
            ])
          }
          models={models}
          isOnline
          hasModelData
        />
      </I18nextProvider>,
    )
    expect(screen.queryAllByText(/USD 2\.0000/)).toHaveLength(0)
  })

  it.each([
    {
      selectedSourceValue: "",
      hasModelData: false,
      isLoading: false,
      status: "Not selected",
    },
    {
      selectedSourceValue: "all",
      hasModelData: true,
      isLoading: true,
      status: "Loading model data...",
    },
    {
      selectedSourceValue: "account:north",
      hasModelData: false,
      isLoading: false,
      status: "Failed to load model data",
    },
  ])(
    "can confirm a comparison even while the catalog is $status",
    async ({ selectedSourceValue, hasModelData, isLoading, status }) => {
      const user = userEvent.setup()
      const props = workbenchDefaults()
      render(
        <I18nextProvider i18n={testI18n}>
          <FavoriteModelWorkbench
            {...props}
            favorites={[{ id: "terra", name: "Terra" }]}
            snapshotsById={new Map()}
            models={[]}
            isOnline
            hasModelData={hasModelData}
            isLoading={isLoading}
            catalog={{ ...props.catalog, selectedSourceValue }}
          />
        </I18nextProvider>,
      )
      if (!selectedSourceValue) {
        expect(screen.queryByText(status)).toBeNull()
        await user.click(screen.getByRole("button", { name: "More" }))
        await user.click(
          screen.getByRole("menuitem", { name: "View by source" }),
        )
      }
      expect(screen.getByText(status)).toBeVisible()
      const refresh = screen.getByRole("button", { name: "Get latest prices" })
      expect(screen.getByRole("button", { name: "Test model" })).toBeDisabled()
      if (!selectedSourceValue)
        expect(
          screen.getByText(/Choose only to browse all models/),
        ).toBeVisible()
      await user.click(refresh)
      const dialog = screen.getByRole("dialog", { name: "Refresh prices" })
      expect(dialog).toHaveTextContent("Available accounts: 1")
      expect(props.onRefreshModel).not.toHaveBeenCalled()
      await user.keyboard("{Escape}")
      expect(refresh).toHaveFocus()
      await user.click(refresh)
      await user.click(screen.getByRole("button", { name: "Cancel" }))
      expect(props.onRefreshModel).not.toHaveBeenCalled()
      await user.click(refresh)
      await user.click(screen.getByRole("button", { name: "Start comparison" }))
      expect(props.onRefreshModel).toHaveBeenCalledWith("terra")
      expect(screen.getByRole("button", { name: "More" })).toBeEnabled()
      if (!selectedSourceValue) {
        await user.click(
          screen.getByRole("button", { name: "Load all accounts" }),
        )
        expect(props.catalog.setSelectedSourceValue).toHaveBeenCalledWith("all")
      } else if (!isLoading) {
        await user.click(screen.getByRole("button", { name: "Retry" }))
        expect(props.onRetryCatalog).toHaveBeenCalledOnce()
        expect(props.catalog.setSelectedSourceValue).not.toHaveBeenCalled()
      }
    },
  )

  it("keeps profile-only setup selectable and retries an empty catalog in place", async () => {
    const user = userEvent.setup()
    const props = {
      ...workbenchDefaults(),
      isOnline: true,
      models: [],
      favorites: [{ id: "terra", name: "Terra" }],
      snapshotsById: new Map(),
    }
    const catalog = {
      ...props.catalog,
      accounts: [],
      canLoadAllAccounts: false,
      suggestAllAccounts: false,
      profiles: [
        { id: "one", name: "Northstar", baseUrl: "https://north.example.org" },
      ],
      totalModels: 0,
    }
    const view = (selectedSourceValue: string) => (
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...props}
          catalog={{ ...catalog, selectedSourceValue }}
          onRefreshModel={undefined}
          hasModelData={!!selectedSourceValue}
        />
      </I18nextProvider>
    )
    const { rerender } = render(view(""))
    expect(screen.queryByText("Load all accounts")).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "More" }))
    await user.click(screen.getByRole("menuitem", { name: "View by source" }))
    await user.click(screen.getByRole("combobox", { name: "Select Source" }))
    await user.click(await screen.findByRole("option", { name: /Northstar/ }))
    expect(catalog.setSelectedSourceValue).toHaveBeenCalledWith("profile:one")
    rerender(view("profile:one"))
    expect(screen.getByText("No models in this catalog")).toBeVisible()
    expect(screen.queryByText("Refresh prices")).not.toBeInTheDocument()
    expect(screen.queryByText("Switch to all accounts")).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Retry" }))
    expect(props.onRetryCatalog).toHaveBeenCalledOnce()
  })

  it("loads all accounts, finds a similar model, and removes a favorite from its actions", async () => {
    const user = userEvent.setup()
    const props = workbenchDefaults()
    const onFindSimilar = vi.fn()
    const onRemoveFavorite = vi.fn()
    render(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...props}
          onFindSimilar={onFindSimilar}
          onRemoveFavorite={onRemoveFavorite}
          favorites={[{ id: "gpt-4o", name: "GPT-4o" }]}
          snapshotsById={
            new Map([
              [
                "gpt-4o",
                {
                  modelId: "gpt-4o",
                  capturedAt: 1,
                  notFoundAt: 1,
                  sources: [],
                },
              ],
            ])
          }
          models={[]}
          isOnline
          hasModelData={false}
          catalog={{ ...props.catalog, selectedSourceValue: "" }}
        />
      </I18nextProvider>,
    )

    await user.click(
      screen.getByRole("button", { name: "Find similar models in catalog" }),
    )
    expect(props.catalog.setSelectedSourceValue).toHaveBeenCalledWith("all")
    expect(onFindSimilar).toHaveBeenCalledWith("gpt-4o")
    await user.click(screen.getByRole("button", { name: "More" }))
    await user.click(
      screen.getByRole("menuitem", { name: "Remove from favorites" }),
    )
    expect(onRemoveFavorite).toHaveBeenCalledWith({
      id: "gpt-4o",
      name: "GPT-4o",
    })
  })

  it("browses the catalog with the current search from an empty result", async () => {
    const user = userEvent.setup()
    const props = workbenchDefaults()
    const onBrowseCatalog = vi.fn()
    const view = (query: string) => (
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...props}
          query={query}
          onBrowseCatalog={onBrowseCatalog}
          favorites={[{ id: "gpt-4o", name: "GPT-4o" }]}
          snapshotsById={new Map()}
          models={[]}
          isOnline
          hasModelData
        />
      </I18nextProvider>
    )
    const { rerender } = render(view(""))

    await user.type(
      screen.getByRole("searchbox", { name: "Filter favorites" }),
      "claude",
    )
    rerender(view("claude"))
    await user.click(screen.getByRole("button", { name: "Favorite “claude”" }))
    expect(props.onFavoriteId).toHaveBeenCalledWith("claude")
    await user.click(screen.getByRole("button", { name: "Clear filter" }))
    expect(props.onQueryChange).toHaveBeenLastCalledWith("")
    await user.click(screen.getByRole("button", { name: "Find in catalog" }))
    expect(onBrowseCatalog).toHaveBeenCalledWith("claude")
  })

  it("browses the catalog for a matched favorite without starting a similar search", async () => {
    const user = userEvent.setup()
    const props = workbenchDefaults()
    const onBrowseCatalog = vi.fn()
    render(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...props}
          onBrowseCatalog={onBrowseCatalog}
          favorites={[{ id: "gpt-4o", name: "GPT-4o" }]}
          snapshotsById={new Map()}
          models={[]}
          isOnline
          hasModelData={false}
        />
      </I18nextProvider>,
    )

    await user.click(screen.getByRole("button", { name: "Browse all models" }))
    expect(onBrowseCatalog).toHaveBeenCalledOnce()
    expect(props.onFindSimilar).not.toHaveBeenCalled()
  })

  it("clears a selected favorite when that entry is removed", async () => {
    const props = workbenchDefaults()
    const onSelect = vi.fn()
    render(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...props}
          selectedId="removed"
          onSelect={onSelect}
          favorites={[{ id: "current", name: "Current" }]}
          snapshotsById={new Map()}
          models={[]}
          isOnline
          hasModelData={false}
        />
      </I18nextProvider>,
    )

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(null))
  })

  it("offers workbench removal for a favorite whose saved comparison has no quote", async () => {
    const user = userEvent.setup()
    const props = workbenchDefaults()
    const onRemoveFavorite = vi.fn()
    render(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...props}
          onRemoveFavorite={onRemoveFavorite}
          favorites={[{ id: "missing", name: "Missing" }]}
          snapshotsById={
            new Map([
              ["missing", { modelId: "missing", capturedAt: 123, sources: [] }],
            ])
          }
          models={[]}
          isOnline
          hasModelData
        />
      </I18nextProvider>,
    )

    await user.click(
      screen.getByRole("button", { name: "Remove from favorites" }),
    )
    expect(onRemoveFavorite).toHaveBeenCalledWith({
      id: "missing",
      name: "Missing",
    })
  })

  it("clears the previous confirmation on source change and announces a manual refresh separately", async () => {
    const user = userEvent.setup()
    const props = {
      ...workbenchDefaults(),
      isOnline: true,
      hasModelData: true,
      models: [],
      favorites: [{ id: "terra", name: "Terra" }],
      snapshotsById: new Map(),
    }
    const view = (selectedSourceValue: string, isRefreshing = false) => (
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...props}
          catalog={{ ...props.catalog, selectedSourceValue }}
          isRefreshing={isRefreshing}
        />
      </I18nextProvider>
    )
    const { rerender } = render(view("account:north"))
    await user.click(screen.getByRole("button", { name: "Refresh prices" }))
    expect(screen.getByText("Start comparison")).toBeVisible()
    rerender(view("all"))
    expect(screen.queryByText("Start comparison")).not.toBeInTheDocument()
    rerender(view("all", true))
    expect(
      screen.getByRole("button", { name: "Fetching prices…" }),
    ).toBeDisabled()
    expect(screen.queryByText("Loading model data...")).not.toBeInTheDocument()
  })

  it("retains switch-all when the current key has no match and setup for an orphaned snapshot", async () => {
    const user = userEvent.setup()
    const props = {
      ...workbenchDefaults(),
      favorites: [{ id: "missing", name: "Missing" }],
      models: [],
      isOnline: true,
    }
    const { rerender } = render(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...props}
          catalog={{ ...props.catalog, selectedSourceValue: "account:north" }}
          snapshotsById={new Map()}
          hasModelData
        />
      </I18nextProvider>,
    )
    await user.click(
      screen.getByRole("button", { name: "Switch to all accounts" }),
    )
    expect(props.catalog.setSelectedSourceValue).toHaveBeenCalledWith("all")
    rerender(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...props}
          onRefreshModel={undefined}
          catalog={{
            ...props.catalog,
            accounts: [],
            selectedSourceValue: "",
            canLoadAllAccounts: false,
          }}
          snapshotsById={
            new Map([
              [
                "missing",
                {
                  modelId: "missing",
                  sources: [{ id: "old", name: "Old", stale: false }],
                },
              ],
            ])
          }
          hasModelData={false}
        />
      </I18nextProvider>,
    )
    expect(screen.getByText("No model sources yet")).toBeVisible()
    expect(screen.getByText("Old")).toBeVisible()
  })

  it("offers an explicit catalog retry offline", async () => {
    const user = userEvent.setup()
    const onRetryCatalog = vi.fn()
    render(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...workbenchDefaults()}
          favorites={[{ id: "gpt-4o", name: "GPT-4o" }]}
          snapshotsById={new Map()}
          models={[]}
          isOnline={false}
          hasModelData={false}
          onRetryCatalog={onRetryCatalog}
        />
      </I18nextProvider>,
    )

    expect(screen.getByText("Offline · local data")).toBeVisible()
    expect(screen.getByText("No local snapshot")).toBeVisible()
    const retry = screen.getByRole("button", { name: "Retry online" })
    expect(retry).toHaveAttribute("data-variant", "outline")
    await user.click(retry)
    expect(onRetryCatalog).toHaveBeenCalledOnce()
  })

  it("keeps saved model names visible offline without snapshots and hides network actions", () => {
    render(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...workbenchDefaults()}
          favorites={[{ id: "gpt-4o", name: "GPT-4o", vendor: "OpenAI" }]}
          snapshotsById={new Map()}
          models={[]}
          isOnline={false}
          hasModelData={false}
        />
      </I18nextProvider>,
    )

    expect(screen.getByRole("heading", { name: "GPT-4o" })).toBeVisible()
    expect(screen.getByText("No local snapshot")).toBeVisible()
    expect(
      screen.queryByRole("button", { name: /Refresh prices|Test model/ }),
    ).not.toBeInTheDocument()
  })

  it.each([true, false])(
    "shows only saved prices offline when stale=%s",
    (stale) => {
      render(
        <I18nextProvider i18n={testI18n}>
          <FavoriteModelWorkbench
            {...workbenchDefaults()}
            favorites={[{ id: "gpt-4o", name: "GPT-4o" }]}
            snapshotsById={
              new Map([
                [
                  "gpt-4o",
                  {
                    modelId: "gpt-4o",
                    capturedAt: 1_799_999_000_000,
                    lowestPrice: {
                      amount: 0.38,
                      currency: "USD",
                      unit: "per-million",
                    },
                    sources: [
                      {
                        id: "account:one",
                        name: "Northstar",
                        price: {
                          amount: 0.38,
                          currency: "USD",
                          unit: "per-million",
                        },
                        stale,
                      },
                    ],
                    testSummary: "Passed",
                  },
                ],
              ])
            }
            models={[]}
            isOnline={false}
            hasModelData={false}
          />
        </I18nextProvider>,
      )

      expect(screen.getByText(/Northstar/).parentElement).toHaveTextContent(
        "Not updated",
      )
      expect(screen.queryByText("Lowest")).not.toBeInTheDocument()
      expect(
        screen.getByText("Comparable sources").parentElement,
      ).toHaveTextContent("Comparable sources0")
      const minimum = screen.getByText("Last saved minimum").parentElement
      expect(minimum).toHaveTextContent("USD 0.3800 / million tokens")
      expect(minimum).not.toHaveTextContent("Not updated")
      expect(screen.queryByText(/per-million/)).not.toBeInTheDocument()
    },
  )

  it("shows the time of a completed search instead of a first record", () => {
    render(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...workbenchDefaults()}
          favorites={[{ id: "gpt-4o", name: "GPT-4o" }]}
          snapshotsById={
            new Map([
              [
                "gpt-4o",
                {
                  modelId: "gpt-4o",
                  capturedAt: 1_799_999_000_000,
                  sources: [],
                },
              ],
            ])
          }
          models={[]}
          isOnline
          hasModelData
        />
      </I18nextProvider>,
    )

    const offers = screen.getByRole("region", { name: "Offers" })
    expect(offers).toHaveTextContent(/No quotes found for gpt-4o.*\d{2}:\d{2}/)
    expect(screen.queryByText("Changes and test details")).toBeNull()
    expect(screen.queryByText("Change: First record")).not.toBeInTheDocument()
  })

  it.each([true, false])(
    "keeps test-only history separate from price records online=%s",
    (isOnline) => {
      render(
        <I18nextProvider i18n={testI18n}>
          <FavoriteModelWorkbench
            {...workbenchDefaults()}
            favorites={[{ id: "gpt-4o", name: "GPT-4o" }]}
            snapshotsById={
              new Map([
                [
                  "gpt-4o",
                  {
                    modelId: "gpt-4o",
                    sources: [],
                    testSummary: "1 passed",
                    testCapturedAt: 200,
                  },
                ],
              ])
            }
            models={[]}
            isOnline={isOnline}
            hasModelData={false}
          />
        </I18nextProvider>,
      )

      if (isOnline) {
        expect(
          screen.getByText("No prices yet for this model.", { exact: true }),
        ).toBeVisible()
        expect(
          screen.getAllByText("No prices yet for this model."),
        ).toHaveLength(1)
        expect(screen.queryByText("No local snapshot")).not.toBeInTheDocument()
      } else {
        expect(screen.getByText("No local snapshot")).toBeVisible()
      }
      if (isOnline)
        expect(
          screen.getByRole("combobox", { name: "Select Source" }),
        ).toBeEnabled()
      expect(screen.queryByText("Comparable sources")).toBeNull()
      expect(screen.queryByText("Lowest price")).toBeNull()
      expect(screen.getByText("1 passed")).toBeVisible()
      expect(
        screen.queryByText(/Change: Updated|Local snapshot ·|Invalid Date/),
      ).not.toBeInTheDocument()
      expect(screen.getByText("1 passed").parentElement).toHaveTextContent(
        /\d{2}:\d{2}/,
      )
      if (isOnline)
        expect(screen.queryByText("Change: First record")).toBeNull()
    },
  )

  it("asks before refreshing every source for the selected model", async () => {
    const user = userEvent.setup()
    const onRefreshModel = vi.fn()
    render(
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...workbenchDefaults()}
          favorites={[{ id: "gpt-4o", name: "GPT-4o" }]}
          snapshotsById={new Map()}
          models={[
            {
              model: { model_name: "gpt-4o" },
              source: {
                kind: MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
                value: "a",
                account: { name: "A" },
                capabilities: { supportsBatchCredentialVerification: false },
              },
              calculatedPrice: {
                readRankingQuote: () => ({
                  quote: {
                    status: QUOTE_STATUSES.COMPLETE,
                    amount: 0.25,
                    currency: "USD",
                    unit: "per-million",
                  },
                }),
              },
            } as unknown as CalculatedModelItem,
          ]}
          isOnline
          hasModelData
          onRefreshModel={onRefreshModel}
        />
      </I18nextProvider>,
    )

    expect(screen.getByText("Lowest price").parentElement).toHaveTextContent(
      "USD 0.2500",
    )
    expect(screen.getByRole("region", { name: "Offers" })).toHaveTextContent(
      "USD 0.2500",
    )
    await user.click(screen.getByRole("button", { name: "Refresh prices" }))
    expect(onRefreshModel).not.toHaveBeenCalled()
    expect(screen.getByText(/keep their previous prices/)).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Start comparison" }))
    expect(onRefreshModel).toHaveBeenCalledWith("gpt-4o")
  })

  it("retains the existing model-test action for the selected favorite", async () => {
    const user = userEvent.setup()
    const onTestModel = vi.fn()
    const onSelect = vi.fn()
    const content = (selectedId: string | null) => (
      <I18nextProvider i18n={testI18n}>
        <FavoriteModelWorkbench
          {...workbenchDefaults()}
          favorites={[
            { id: "gpt-4o", name: "GPT-4o" },
            { id: "claude-3-7-sonnet", name: "Claude 3.7 Sonnet" },
          ]}
          snapshotsById={new Map()}
          models={[
            {
              model: { model_name: "claude-3-7-sonnet" },
              source: {
                kind: MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
                value: "a",
                account: { id: "a", name: "Account" },
                capabilities: { supportsBatchCredentialVerification: true },
              },
              groupContext: { accessState: "known" },
              activeGroupContext: { actionGroups: ["default"] },
              calculatedPrice: {},
            } as unknown as CalculatedModelItem,
          ]}
          isOnline
          hasModelData
          onTestModel={onTestModel}
          onSelect={onSelect}
          selectedId={selectedId}
        />
      </I18nextProvider>
    )
    const view = render(content(null))
    await user.click(screen.getByRole("button", { name: /Claude 3.7 Sonnet/ }))
    expect(onSelect).toHaveBeenCalledWith("claude-3-7-sonnet")
    view.rerender(content("claude-3-7-sonnet"))
    await user.click(screen.getByRole("button", { name: "Test model" }))

    expect(onTestModel).toHaveBeenCalledWith([
      expect.objectContaining({ modelId: "claude-3-7-sonnet" }),
    ])
  })
})
