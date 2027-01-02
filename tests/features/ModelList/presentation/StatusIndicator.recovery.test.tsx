import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { openAccountLoginSettings } from "~/features/AccountManagement/credentialRecovery/accountLoginSettings"
import {
  createAccountSource,
  createAllAccountsSource,
  createProfileSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import { StatusIndicator } from "~/features/ModelList/presentation/StatusIndicator"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import { openKeysPage } from "~/utils/navigation"
import { buildNewApiRuntimeKey } from "~~/tests/test-utils/accountKeyFixtures"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { render, screen } from "~~/tests/test-utils/render"

vi.mock("~/utils/navigation", () => ({
  openKeysPage: vi.fn().mockResolvedValue(undefined),
}))

vi.mock(
  "~/features/AccountManagement/credentialRecovery/accountLoginSettings",
  () => ({
    openAccountLoginSettings: vi.fn().mockResolvedValue(undefined),
  }),
)

const ACCOUNT = {
  id: "acc-1",
  name: "Example Account",
  username: "tester",
  balance: { USD: 0, CNY: 0 },
  todayConsumption: { USD: 0, CNY: 0 },
  todayIncome: { USD: 0, CNY: 0 },
  todayTokens: { upload: 0, download: 0 },
  health: { status: SiteHealthStatus.Healthy },
  siteType: "new-api",
  baseUrl: "https://example.com",
  token: "token",
  userId: "1",
  authType: AuthTypeEnum.AccessToken,
  checkIn: buildCheckInConfig(),
} as const

describe("StatusIndicator", () => {
  it("explains when the all-account selection has no supported catalog", async () => {
    render(
      <StatusIndicator
        selectedSource={createAllAccountsSource()}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage={null}
        loadPricingData={vi.fn()}
        currentAccount={undefined}
        accountFallback={null}
        unsupportedSource
      />,
    )
    expect(
      await screen.findByText("modelList:status.unsupportedSourceTitle"),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "modelList:status.retryLoad" }),
    ).not.toBeInTheDocument()
  })

  it("explains an expired login and links to the account site's login page", async () => {
    render(
      <StatusIndicator
        selectedSource={createAccountSource(ACCOUNT as any)}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage="modelList:status.authenticationExpired"
        currentAccount={ACCOUNT as any}
        loadPricingData={vi.fn()}
        accountFallback={null}
        unsupportedSource={false}
        authenticationExpired={true}
      />,
    )

    expect(
      await screen.findByText("modelList:status.authenticationExpiredTitle"),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("link", { name: "modelList:status.siteLogin" }),
    ).toHaveAttribute("href", "https://example.com/login")
    expect(
      screen.queryByText("modelList:status.fallback.title"),
    ).not.toBeInTheDocument()
  })

  it.each([
    { dataFormatError: false, runtimeKeyLoadErrorMessage: null },
    {
      dataFormatError: false,
      runtimeKeyLoadErrorMessage: "Unable to load runtime keys",
    },
    { dataFormatError: true, runtimeKeyLoadErrorMessage: null },
  ])(
    "offers key management when plaza fallback keys are unavailable ($dataFormatError, $runtimeKeyLoadErrorMessage)",
    async ({ dataFormatError, runtimeKeyLoadErrorMessage }) => {
      const user = userEvent.setup()
      const plazaAccount = { ...ACCOUNT, siteType: SITE_TYPES.SUB2API }
      vi.mocked(openKeysPage).mockClear()

      render(
        <StatusIndicator
          selectedSource={createAccountSource(plazaAccount as any)}
          isLoading={false}
          dataFormatError={dataFormatError}
          loadErrorMessage={dataFormatError ? null : "Plaza unavailable"}
          currentAccount={plazaAccount as any}
          loadPricingData={vi.fn()}
          unsupportedSource={false}
          accountFallback={{
            isAvailable: true,
            isActive: false,
            statusScope: "account",
            runtimeKeys: [],
            selectedRuntimeKeyId: null,
            setSelectedRuntimeKeyId: vi.fn(),
            isLoadingRuntimeKeys: false,
            hasLoadedRuntimeKeys: runtimeKeyLoadErrorMessage === null,
            runtimeKeyLoadErrorMessage,
            catalogLoadErrorMessage: null,
            isLoadingCatalog: false,
            activeRuntimeKeyName: null,
            loadRuntimeKeys: vi.fn(),
            loadCatalog: vi.fn(),
          }}
        />,
      )

      const manageKeys = await screen.findByRole("button", {
        name: "modelList:actions.openSelectedAccountKeys",
      })
      const pricingLink = screen.queryByRole("link", {
        name: "modelList:status.goToSitePricing",
      })
      if (dataFormatError) {
        expect(
          screen.getByText("modelList:status.incompatibleFormat"),
        ).toBeVisible()
        expect(pricingLink).toHaveAttribute(
          "href",
          "https://example.com/model-plaza",
        )
      } else {
        expect(pricingLink).not.toBeInTheDocument()
      }
      expect(manageKeys).toBeEnabled()
      await user.click(manageKeys)
      expect(openKeysPage).toHaveBeenCalledExactlyOnceWith(ACCOUNT.id)
    },
  )

  it("keeps proof-specific recovery without adding key-catalog actions", async () => {
    const user = userEvent.setup()
    const loadPricingData = vi.fn()
    const plazaAccount = {
      ...ACCOUNT,
      siteType: SITE_TYPES.SUB2API,
    }

    render(
      <StatusIndicator
        selectedSource={createAccountSource(plazaAccount as any)}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage="status.browserProofDescription"
        isBrowserProofError
        currentAccount={plazaAccount as any}
        loadPricingData={loadPricingData}
        unsupportedSource={false}
        accountFallback={{
          isAvailable: true,
          isActive: false,
          statusScope: "runtime-key",
          runtimeKeys: [],
          selectedRuntimeKeyId: null,
          setSelectedRuntimeKeyId: vi.fn(),
          isLoadingRuntimeKeys: false,
          hasLoadedRuntimeKeys: true,
          runtimeKeyLoadErrorMessage: null,
          catalogLoadErrorMessage: null,
          isLoadingCatalog: false,
          activeRuntimeKeyName: null,
          loadRuntimeKeys: vi.fn(),
          loadCatalog: vi.fn(),
        }}
      />,
    )

    expect(
      await screen.findByText("modelList:status.browserProofTitle"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("modelList:status.runtimeKeyScopedCatalogTitle"),
    ).not.toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "modelList:status.browserProofRetry",
      }),
    )
    expect(
      screen.queryByRole("button", {
        name: "modelList:status.fallback.reloadKeys",
      }),
    ).not.toBeInTheDocument()

    expect(loadPricingData).toHaveBeenCalledOnce()
  })

  it("offers login-settings and explicit retry actions for proof failures", async () => {
    const user = userEvent.setup()
    const loadPricingData = vi.fn()

    render(
      <StatusIndicator
        selectedSource={createAccountSource(ACCOUNT as any)}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage="status.browserProofDescription"
        isBrowserProofError
        currentAccount={ACCOUNT as any}
        loadPricingData={loadPricingData}
        unsupportedSource={false}
        accountFallback={null}
      />,
    )

    expect(
      await screen.findByText("modelList:status.browserProofTitle"),
    ).toBeInTheDocument()
    expect(
      await screen.findByText("status.browserProofDescription"),
    ).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "modelList:status.browserProofConfigureLogin",
      }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "modelList:status.browserProofRetry",
      }),
    )

    expect(
      screen.queryByRole("button", {
        name: "modelList:status.browserProofOpenSite",
      }),
    ).not.toBeInTheDocument()
    expect(openAccountLoginSettings).toHaveBeenCalledWith(ACCOUNT.id)
    expect(loadPricingData).toHaveBeenCalledOnce()
  })

  it("keeps proof recovery available beside retained model data", async () => {
    render(
      <StatusIndicator
        selectedSource={createAccountSource(ACCOUNT as any)}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage="status.browserProofDescription"
        isBrowserProofError
        currentAccount={ACCOUNT as any}
        loadPricingData={vi.fn()}
        unsupportedSource={false}
        accountFallback={null}
        retainedData
      />,
    )

    expect(
      await screen.findByText("modelList:status.browserProofTitle"),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        /status\.browserProofDescription.*status\.browserProofRetainedDescription/,
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "modelList:status.browserProofOpenSite",
      }),
    ).not.toBeInTheDocument()
  })

  it("shows key-scoped model loading as an expected info state", async () => {
    const keyScopedAccount = {
      ...ACCOUNT,
      siteType: SITE_TYPES.NEW_API,
    }

    render(
      <StatusIndicator
        selectedSource={createAccountSource(keyScopedAccount as any)}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage={null}
        currentAccount={keyScopedAccount as any}
        loadPricingData={vi.fn()}
        unsupportedSource={false}
        accountFallback={{
          isAvailable: true,
          isActive: false,
          statusScope: "runtime-key",
          hasLoadedRuntimeKeys: false,
          isLoadingRuntimeKeys: true,
          isLoadingCatalog: false,
          runtimeKeyLoadErrorMessage: null,
          catalogLoadErrorMessage: null,
          runtimeKeys: [],
          selectedRuntimeKeyId: null,
          activeRuntimeKeyName: null,
          loadRuntimeKeys: vi.fn(),
          setSelectedRuntimeKeyId: vi.fn(),
          loadCatalog: vi.fn(),
        }}
      />,
    )

    expect(
      await screen.findByText("modelList:status.runtimeKeyScopedCatalogTitle"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("modelList:status.runtimeKeyScopedCatalogDescription"),
    ).toBeInTheDocument()
    expect(screen.queryByRole("button", { expanded: true })).toBeNull()
    expect(
      screen.getByRole("button", {
        name: "modelList:actions.openSelectedAccountKeys",
      }),
    ).toBeEnabled()
    expect(
      screen.queryByText("modelList:status.genericLoadFailedTitle"),
    ).not.toBeInTheDocument()
  })

  it("drives key-scoped fallback labels from fallback status scope", async () => {
    const compatibleAccount = {
      ...ACCOUNT,
      siteType: SITE_TYPES.NEW_API,
    }

    render(
      <StatusIndicator
        selectedSource={createAccountSource(compatibleAccount as any)}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage={null}
        currentAccount={compatibleAccount as any}
        loadPricingData={vi.fn()}
        unsupportedSource={false}
        accountFallback={{
          isAvailable: true,
          isActive: false,
          statusScope: "runtime-key",
          hasLoadedRuntimeKeys: false,
          isLoadingRuntimeKeys: true,
          isLoadingCatalog: false,
          runtimeKeyLoadErrorMessage: null,
          catalogLoadErrorMessage: null,
          runtimeKeys: [],
          selectedRuntimeKeyId: null,
          activeRuntimeKeyName: null,
          loadRuntimeKeys: vi.fn(),
          setSelectedRuntimeKeyId: vi.fn(),
          loadCatalog: vi.fn(),
        }}
      />,
    )

    expect(
      await screen.findByText("modelList:status.runtimeKeyScopedCatalogTitle"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("modelList:status.genericLoadFailedTitle"),
    ).not.toBeInTheDocument()
  })

  it("shows automatic key loading feedback before the fallback list is ready", async () => {
    render(
      <StatusIndicator
        selectedSource={createAccountSource(ACCOUNT as any)}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage="modelList:status.loadFailed"
        currentAccount={ACCOUNT as any}
        loadPricingData={vi.fn()}
        unsupportedSource={false}
        accountFallback={{
          isAvailable: true,
          isActive: false,
          statusScope: "account",
          hasLoadedRuntimeKeys: false,
          isLoadingRuntimeKeys: true,
          isLoadingCatalog: false,
          runtimeKeyLoadErrorMessage: null,
          catalogLoadErrorMessage: null,
          runtimeKeys: [],
          selectedRuntimeKeyId: null,
          activeRuntimeKeyName: null,
          loadRuntimeKeys: vi.fn(),
          setSelectedRuntimeKeyId: vi.fn(),
          loadCatalog: vi.fn(),
        }}
      />,
    )

    expect(
      await screen.findByText("modelList:status.fallback.loadingKeys"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("modelList:status.runtimeKeyScopedCatalogTitle"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "modelList:status.fallback.loadKeys",
      }),
    ).not.toBeInTheDocument()
  })

  it("shows pending copy while reloading an empty runtime-key list", async () => {
    render(
      <StatusIndicator
        selectedSource={createAccountSource(ACCOUNT as any)}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage="modelList:status.loadFailed"
        currentAccount={ACCOUNT as any}
        loadPricingData={vi.fn()}
        unsupportedSource={false}
        accountFallback={{
          isAvailable: true,
          isActive: false,
          statusScope: "account",
          hasLoadedRuntimeKeys: true,
          isLoadingRuntimeKeys: true,
          isLoadingCatalog: false,
          runtimeKeyLoadErrorMessage: null,
          catalogLoadErrorMessage: null,
          runtimeKeys: [],
          selectedRuntimeKeyId: null,
          activeRuntimeKeyName: null,
          loadRuntimeKeys: vi.fn(),
          setSelectedRuntimeKeyId: vi.fn(),
          loadCatalog: vi.fn(),
        }}
      />,
    )

    const reloadButton = await screen.findByRole("button", {
      name: "modelList:status.fallback.loadingKeys",
    })

    expect(reloadButton).toBeDisabled()
    expect(reloadButton).toHaveAttribute("aria-busy", "true")
  })

  it("reloads runtime keys after a key-list failure", async () => {
    const user = userEvent.setup()
    const loadRuntimeKeys = vi.fn()

    render(
      <StatusIndicator
        selectedSource={createAccountSource(ACCOUNT as any)}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage="modelList:status.loadFailed"
        currentAccount={ACCOUNT as any}
        loadPricingData={vi.fn()}
        unsupportedSource={false}
        accountFallback={{
          isAvailable: true,
          isActive: false,
          statusScope: "account",
          hasLoadedRuntimeKeys: false,
          isLoadingRuntimeKeys: false,
          isLoadingCatalog: false,
          runtimeKeyLoadErrorMessage: "Unable to load runtime keys",
          catalogLoadErrorMessage: null,
          runtimeKeys: [],
          selectedRuntimeKeyId: null,
          activeRuntimeKeyName: null,
          loadRuntimeKeys,
          setSelectedRuntimeKeyId: vi.fn(),
          loadCatalog: vi.fn(),
        }}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "modelList:status.fallback.reloadKeys",
      }),
    )

    expect(loadRuntimeKeys).toHaveBeenCalledOnce()
  })

  it("preselects a single masked key and preserves it when the drawer reopens", async () => {
    render(
      <StatusIndicator
        selectedSource={createAccountSource(ACCOUNT as any)}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage="modelList:status.loadFailed"
        currentAccount={ACCOUNT as any}
        loadPricingData={vi.fn()}
        unsupportedSource={false}
        accountFallback={{
          isAvailable: true,
          isActive: false,
          statusScope: "account",
          statusCode: 503,
          supportsPricing: true,
          hasLoadedRuntimeKeys: true,
          isLoadingRuntimeKeys: false,
          isLoadingCatalog: false,
          runtimeKeyLoadErrorMessage: null,
          catalogLoadErrorMessage: null,
          runtimeKeys: [
            buildNewApiRuntimeKey(
              ACCOUNT as any,
              {
                id: 7,
                accountId: ACCOUNT.id,
                accountName: ACCOUNT.name,
                key: "sk-only",
                status: 1,
                name: "Only key",
                created_time: 0,
                accessed_time: 0,
                expired_time: -1,
                remain_quota: 0,
                unlimited_quota: true,
                used_quota: 0,
              } as any,
            ),
          ],
          selectedRuntimeKeyId: "account_token:acc-1:7",
          activeRuntimeKeyName: null,
          loadRuntimeKeys: vi.fn(),
          setSelectedRuntimeKeyId: vi.fn(),
          loadCatalog: vi.fn(),
        }}
      />,
    )

    const user = userEvent.setup()
    await screen.findByText("Only key")
    expect(screen.getByText("503")).toBeVisible()
    expect(screen.getByText(/modelList:status.fallback.priced/)).toBeVisible()
    const onlyKey = () => screen.getByRole("button", { name: /Only key/ })
    expect(onlyKey()).toHaveAttribute("aria-pressed", "true")
    expect(onlyKey()).toBeEnabled()
    expect(onlyKey()).not.toHaveTextContent("sk-only")
    const drawer = screen.getByRole("button", { expanded: true })
    await user.click(drawer)
    expect(screen.queryByText("Only key")).toBeNull()
    await user.click(drawer)
    expect(onlyKey()).toHaveAttribute("aria-pressed", "true")
  })

  it("switches from four cards to searchable masked options at five keys", async () => {
    const user = userEvent.setup()
    const keys = Array.from({ length: 5 }, (_, index) =>
      buildNewApiRuntimeKey(
        ACCOUNT as any,
        {
          id: index + 1,
          name: "Key " + index,
          key: "sk-test-secret-000" + index,
          status: 1,
          group: "Group" + index,
        } as any,
      ),
    )
    const select = vi.fn()
    const show = (count: number) => (
      <StatusIndicator
        selectedSource={createAccountSource(ACCOUNT as any)}
        currentAccount={ACCOUNT as any}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage="Failed"
        loadPricingData={vi.fn()}
        unsupportedSource={false}
        accountFallback={{
          isAvailable: true,
          isActive: false,
          statusScope: "account",
          hasLoadedRuntimeKeys: true,
          isLoadingRuntimeKeys: false,
          isLoadingCatalog: false,
          runtimeKeyLoadErrorMessage: null,
          catalogLoadErrorMessage: null,
          runtimeKeys: keys.slice(0, count),
          selectedRuntimeKeyId: null,
          activeRuntimeKeyName: null,
          loadRuntimeKeys: vi.fn(),
          setSelectedRuntimeKeyId: select,
          loadCatalog: vi.fn(),
        }}
      />
    )
    const { rerender } = render(show(4))
    expect(
      await screen.findAllByRole("button", { name: /Key [0-3]/ }),
    ).toHaveLength(4)
    await user.click(screen.getByRole("button", { name: /Key 2/ }))
    expect(select).toHaveBeenCalledExactlyOnceWith(atIndex(keys, 2).id)
    expect(
      screen.getByRole("button", {
        name: "modelList:status.fallback.loadWithKey",
      }),
    ).toBeDisabled()
    rerender(show(5))
    await user.click(
      screen.getByRole("combobox", {
        name: "modelList:status.fallback.selectLabel",
      }),
    )
    const last = await screen.findByRole("option", { name: /Key 4/ })
    expect(last).toHaveTextContent("0004")
    expect(last).not.toHaveTextContent("secret")
    await user.click(last)
    expect(select).toHaveBeenCalledWith(atIndex(keys, 4).id)
  })

  it("updates catalog and runtime-key recovery actions across pending states", async () => {
    const user = userEvent.setup()
    const loadCatalog = vi.fn()
    const loadRuntimeKeys = vi.fn()
    const runtimeKeys = [
      buildNewApiRuntimeKey(
        ACCOUNT as any,
        {
          id: 7,
          accountId: ACCOUNT.id,
          accountName: ACCOUNT.name,
          key: "sk-example",
          status: 1,
          name: "Example key",
          created_time: 0,
          accessed_time: 0,
          expired_time: -1,
          remain_quota: 0,
          unlimited_quota: true,
          used_quota: 0,
        } as any,
      ),
    ]
    const fallback = {
      isAvailable: true,
      isActive: false,
      statusScope: "account" as const,
      hasLoadedRuntimeKeys: true,
      isLoadingRuntimeKeys: false,
      isLoadingCatalog: false,
      runtimeKeyLoadErrorMessage: null,
      catalogLoadErrorMessage: "Unable to load catalog",
      runtimeKeys,
      selectedRuntimeKeyId: atIndex(runtimeKeys, 0).id,
      activeRuntimeKeyName: null,
      loadRuntimeKeys,
      setSelectedRuntimeKeyId: vi.fn(),
      loadCatalog,
    }
    const renderIndicator = (
      accountFallback: typeof fallback,
      expired = false,
    ) => (
      <StatusIndicator
        selectedSource={createAccountSource(ACCOUNT as any)}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage="modelList:status.loadFailed"
        currentAccount={ACCOUNT as any}
        loadPricingData={vi.fn()}
        unsupportedSource={false}
        authenticationExpired={expired}
        accountFallback={accountFallback}
      />
    )
    const { rerender } = render(renderIndicator(fallback))

    const retryButton = await screen.findByRole("button", {
      name: "modelList:status.fallback.retryLoadWithKey",
    })
    await user.click(retryButton)
    expect(loadCatalog).toHaveBeenCalledOnce()

    rerender(
      renderIndicator({
        ...fallback,
        isLoadingCatalog: true,
      }),
    )

    const loadingCatalogButton = screen.getByRole("button", {
      name: "modelList:status.loading",
    })
    const catalogSibling = screen.getByRole("button", {
      name: "modelList:status.fallback.reloadKeys",
    })
    expect(loadingCatalogButton).toBeDisabled()
    expect(loadingCatalogButton).toHaveAttribute("aria-busy", "true")
    expect(catalogSibling).toBeDisabled()
    expect(catalogSibling).not.toHaveAttribute("aria-busy")

    rerender(
      renderIndicator({
        ...fallback,
        isLoadingRuntimeKeys: true,
      }),
    )

    const loadingKeysButton = screen.getByRole("button", {
      name: "modelList:status.fallback.loadingKeys",
    })
    const runtimeKeySibling = screen.getByRole("button", {
      name: "modelList:status.fallback.retryLoadWithKey",
    })
    expect(loadingKeysButton).toBeDisabled()
    expect(loadingKeysButton).toHaveAttribute("aria-busy", "true")
    expect(runtimeKeySibling).toBeDisabled()
    expect(runtimeKeySibling).not.toHaveAttribute("aria-busy")

    await user.click(loadingKeysButton)
    expect(loadRuntimeKeys).not.toHaveBeenCalled()
    rerender(renderIndicator(fallback, true))
    expect(
      screen.queryByText("modelList:status.fallback.reloadKeys"),
    ).toBeNull()
    await user.click(
      screen.getByRole("button", {
        name: "modelList:status.fallback.retryLoadWithKey",
      }),
    )
    expect(loadCatalog).toHaveBeenCalledTimes(2)
  })

  it("shows profile-specific load errors without account fallback actions", async () => {
    render(
      <StatusIndicator
        selectedSource={createProfileSource({
          id: "profile-1",
          name: "Reusable Key",
          apiType: API_TYPES.OPENAI_COMPATIBLE,
          baseUrl: "https://profile.example.com",
          apiKey: "sk-secret",
          tagIds: [],
          notes: "",
          createdAt: 1,
          updatedAt: 1,
        })}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage="modelList:status.profileLoadFailed"
        currentAccount={undefined}
        loadPricingData={vi.fn()}
        unsupportedSource={false}
        accountFallback={{
          isAvailable: true,
          isActive: false,
          statusScope: "account",
          hasLoadedRuntimeKeys: false,
          isLoadingRuntimeKeys: false,
          isLoadingCatalog: false,
          runtimeKeyLoadErrorMessage: null,
          catalogLoadErrorMessage: null,
          runtimeKeys: [],
          selectedRuntimeKeyId: null,
          activeRuntimeKeyName: null,
          loadRuntimeKeys: vi.fn(),
          setSelectedRuntimeKeyId: vi.fn(),
          loadCatalog: vi.fn(),
        }}
      />,
    )

    expect(
      await screen.findByText("modelList:status.profileLoadFailedTitle"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("modelList:status.fallback.title"),
    ).not.toBeInTheDocument()
  })
})
