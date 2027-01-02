import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import type { FavoriteCatalog } from "~/features/ModelList/workbench/FavoriteCatalogBar"
import { FavoriteCatalogBar } from "~/features/ModelList/workbench/FavoriteCatalogBar"
import common from "~/locales/en/common.json"
import modelList from "~/locales/en/modelList.json"
import { testI18n } from "~~/tests/test-utils/i18n"

testI18n.addResourceBundle("en", "common", common, true, true)
testI18n.addResourceBundle("en", "modelList", modelList, true, true)

function catalog(overrides: Partial<FavoriteCatalog> = {}): FavoriteCatalog {
  return {
    accounts: [
      {
        id: "north",
        name: "Northstar",
        siteType: "new-api",
      } as FavoriteCatalog["accounts"][number],
    ],
    profiles: [],
    selectedSourceValue: "account:north",
    setSelectedSourceValue: vi.fn(),
    totalModels: 2,
    canLoadAllAccounts: true,
    suggestAllAccounts: true,
    onOpenAccounts: vi.fn(),
    onOpenProfiles: vi.fn(),
    ...overrides,
  }
}

describe("FavoriteCatalogBar", () => {
  it.each(["all", "account:north"])(
    "keeps login and public fallback recovery visible for %s",
    (selectedSourceValue) => {
      const account = {
        id: "north",
        name: "Northstar",
        siteType: "new-api",
        baseUrl: "https://north.example.com",
      } as unknown as NonNullable<FavoriteCatalog["expiredAccounts"]>[number]
      render(
        <FavoriteCatalogBar
          catalog={catalog({
            accounts: [account],
            selectedSourceValue,
            expiredAccounts: [account],
            providerCatalogFallbackAccounts: [account],
          })}
          isOnline
          isLoading={false}
          isRefreshing={false}
          hasModelData
          onRetry={vi.fn()}
        />,
      )
      expect(
        screen.getByRole("link", {
          name: new RegExp(modelList.status.siteLogin),
        }),
      ).toHaveAttribute("href", "https://north.example.com/login")
      expect(screen.getByRole("alert")).toHaveTextContent(
        modelList.status.authenticationExpiredTitle,
      )
      expect(screen.getByRole("alert")).toHaveTextContent(
        selectedSourceValue === "all"
          ? modelList.providerCatalogFallbackNotice.allAccountsDescription
          : modelList.providerCatalogFallbackNotice.description,
      )
    },
  )

  it("retries saved account and credential reads independently", async () => {
    const user = userEvent.setup()
    const retryInitialAccountRead = vi.fn()
    const retryProfileRead = vi.fn()
    render(
      <FavoriteCatalogBar
        catalog={catalog({
          accounts: [],
          selectedSourceValue: "",
          retryInitialAccountRead,
          retryProfileRead,
        })}
        isOnline
        isLoading={false}
        isRefreshing={false}
        hasModelData={false}
        onRetry={vi.fn()}
      />,
    )
    await user.click(screen.getByRole("button", { name: "Reload accounts" }))
    await user.click(screen.getByRole("button", { name: "Reload credentials" }))
    expect(retryInitialAccountRead).toHaveBeenCalledOnce()
    expect(retryProfileRead).toHaveBeenCalledOnce()
    expect(
      screen.queryByRole("button", { name: "Load all accounts" }),
    ).not.toBeInTheDocument()
  })

  it("distinguishes refreshing from loading and names an unknown selected source", () => {
    const props = {
      catalog: catalog({ selectedSourceValue: "missing" }),
      isOnline: true,
      isLoading: false,
      isRefreshing: true,
      hasModelData: true,
      onRetry: vi.fn(),
      onDismiss: vi.fn(),
      onShowSources: vi.fn(),
    }
    const { rerender } = render(<FavoriteCatalogBar {...props} />)
    expect(screen.getByRole("status")).toHaveTextContent(
      common.status.refreshing,
    )
    rerender(
      <FavoriteCatalogBar
        {...props}
        isRefreshing={false}
        onDismiss={undefined}
      />,
    )
    expect(screen.getByRole("status")).toHaveTextContent(
      "Viewing source: Unknown source",
    )
  })

  it("dismisses a selected source panel without changing the catalog", async () => {
    const user = userEvent.setup()
    const onDismiss = vi.fn()
    const props = catalog()
    render(
      <FavoriteCatalogBar
        catalog={props}
        isOnline
        isLoading={false}
        isRefreshing={false}
        hasModelData
        onRetry={vi.fn()}
        onDismiss={onDismiss}
      />,
    )

    await user.click(screen.getByRole("button", { name: "Close" }))
    expect(onDismiss).toHaveBeenCalledOnce()
    expect(props.setSelectedSourceValue).not.toHaveBeenCalled()
  })

  it("retries a failed selected catalog", async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    render(
      <FavoriteCatalogBar
        catalog={catalog()}
        isOnline
        isLoading={false}
        isRefreshing={false}
        hasModelData={false}
        onRetry={onRetry}
      />,
    )

    await user.click(screen.getByRole("button", { name: "Retry" }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it("offers to reload runtime keys when the selected fallback failed to load them", async () => {
    const user = userEvent.setup()
    const loadRuntimeKeys = vi.fn()
    render(
      <FavoriteCatalogBar
        catalog={catalog({
          keyChoice: {
            isAvailable: true,
            isActive: false,
            statusScope: "runtime-key",
            runtimeKeys: [],
            selectedRuntimeKeyId: null,
            setSelectedRuntimeKeyId: vi.fn(),
            isLoadingRuntimeKeys: false,
            hasLoadedRuntimeKeys: true,
            runtimeKeyLoadErrorMessage: "offline",
            catalogLoadErrorMessage: null,
            isLoadingCatalog: false,
            activeRuntimeKeyName: null,
            loadRuntimeKeys,
            loadCatalog: vi.fn(),
          },
          selectedSourceValue: "account:north",
          totalModels: 0,
        })}
        isOnline
        isLoading={false}
        isRefreshing={false}
        hasModelData={false}
        onRetry={vi.fn()}
      />,
    )

    await user.click(screen.getByRole("button", { name: "Reload keys" }))
    expect(loadRuntimeKeys).toHaveBeenCalledOnce()
  })

  it("offers an online retry without hiding the favorite list", async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    render(
      <FavoriteCatalogBar
        catalog={catalog()}
        isOnline={false}
        isLoading={false}
        isRefreshing={false}
        hasModelData={false}
        onRetry={onRetry}
      />,
    )

    expect(screen.getByRole("status")).toHaveTextContent("Offline · local data")
    await user.click(screen.getByRole("button", { name: "Retry online" }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it("offers a retry when a selected catalog loaded no models", async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    render(
      <FavoriteCatalogBar
        catalog={catalog({ totalModels: 0 })}
        isOnline
        isLoading={false}
        isRefreshing={false}
        hasModelData
        onRetry={onRetry}
      />,
    )

    expect(screen.getByText("No models in this catalog")).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Retry" }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it("changes from one account to the all-accounts catalog", async () => {
    const user = userEvent.setup()
    const props = catalog()
    render(
      <FavoriteCatalogBar
        catalog={props}
        isOnline
        isLoading={false}
        isRefreshing={false}
        hasModelData
        onRetry={vi.fn()}
        onDismiss={vi.fn()}
      />,
    )

    await user.click(screen.getByRole("combobox", { name: "Select Source" }))
    await user.click(screen.getByRole("option", { name: "All accounts" }))
    expect(props.setSelectedSourceValue).toHaveBeenCalledWith("all")
  })
})
