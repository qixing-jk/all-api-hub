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
