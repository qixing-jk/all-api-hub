import userEvent from "@testing-library/user-event"
import { Suspense, useState, type ComponentProps } from "react"
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"

import { DeferredDialog } from "~/components/DeferredDialog"
import { SITE_TYPES } from "~/constants/siteType"
import { buildKiloCodeCreateTokenToastId } from "~/features/KiloCodeExport/hooks/useKiloCodeTokenInventory"
import { KiloCodeExportDialog } from "~/features/KiloCodeExport/KiloCodeExportDialog"
import { KILO_CODE_EXPORT_TEST_IDS } from "~/features/KiloCodeExport/kiloCodeExportTestIds"
import type {
  AccountKeyCreationResult,
  EnsureAccountKeyResult,
} from "~/services/accounts/keys/accountKeyCreation"
import { buildAccountKeyResourceRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import * as requests from "~/services/accounts/utils/apiServiceRequest"
import {
  AccountKeyResourceError,
  ACCOUNT_KEY_DEFAULT_CREATION_POLICIES as creationPolicies,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import type { NewApiToken } from "~/services/apiService/newApiFamily/tokenTypes"
import { KILO_CODE_EXPORT_TARGETS } from "~/services/integrations/kiloCode/kiloCodeExport"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_KILO_CODE_EXPORT_TARGETS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import {
  AuthTypeEnum,
  SiteHealthStatus,
  type DisplaySiteData,
  type SiteAccount,
} from "~/types"
import {
  buildNewApiKeyCreationResult,
  buildNewApiKeyFacts,
  buildNewApiRuntimeKey,
} from "~~/tests/test-utils/accountKeyFixtures"
import { buildCompleteTodayStatsAvailability } from "~~/tests/test-utils/accountTodayStats"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import {
  expectKiloCodeSettingsSizeGuidance,
  expectKiloCodeUsageGuidance,
} from "~~/tests/test-utils/kiloCodeExportGuidance"
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"

const mockUseAccountData = vi.fn()
const {
  modalRenderControl,
  toastSuccessMock,
  toastErrorMock,
  addTokenDialogPropsMock,
  createdKeyResult,
  completeProductAnalyticsActionMock,
  startProductAnalyticsActionMock,
} = vi.hoisted(() => ({
  modalRenderControl: {
    pending: null as Promise<void> | null,
  },
  toastSuccessMock: vi.fn(),
  toastErrorMock: vi.fn(),
  addTokenDialogPropsMock: vi.fn(),
  createdKeyResult: { current: null as AccountKeyCreationResult | null },
  completeProductAnalyticsActionMock: vi.fn(),
  startProductAnalyticsActionMock: vi.fn(),
}))

vi.mock("~/components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/components/ui")>()

  return {
    ...actual,
    Modal: (props: ComponentProps<typeof actual.Modal>) => {
      if (modalRenderControl.pending) throw modalRenderControl.pending
      const ActualModal = actual.Modal
      return <ActualModal {...props} />
    },
  }
})

vi.mock("~/lib/notify", () => ({
  default: {
    success: (...args: unknown[]) => toastSuccessMock(...args),
    error: (...args: unknown[]) => toastErrorMock(...args),
  },
}))

vi.mock("~/features/AccountManagement/data/useAccountData", () => ({
  useAccountData: () => mockUseAccountData(),
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  startProductAnalyticsAction: (...args: unknown[]) =>
    startProductAnalyticsActionMock(...args),
}))

vi.mock("~/features/TokenProvisioning/creation/AddTokenDialog", () => ({
  default: (props: {
    isOpen: boolean
    prefillNotice?: string
    onSuccess?: (result: AccountKeyCreationResult) => void | Promise<void>
    onClose?: () => void
  }) => {
    addTokenDialogPropsMock(props)

    if (!props.isOpen) return null

    return (
      <div data-testid="mock-add-token-dialog">
        {props.prefillNotice ? <div>{props.prefillNotice}</div> : null}
        <button
          type="button"
          onClick={() => props.onSuccess?.(createdKeyResult.current!)}
        >
          mock-add-token-success
        </button>
        <button type="button" onClick={() => props.onClose?.()}>
          mock-add-token-close
        </button>
      </div>
    )
  },
}))

const mockFetchOpenAICompatibleModelIds = vi.fn()
const mockBuildKiloCodeExportOutput = vi.fn()

vi.mock("~/services/integrations/kiloCode/kiloCodeExportPolicy", () => ({
  buildKiloCodeExportOutput: (...args: unknown[]) =>
    mockBuildKiloCodeExportOutput(...args),
}))

vi.mock("~/services/aiApi/openaiCompatible", () => ({
  // Forward through a typed wrapper so call sites avoid `any[]`.
  fetchOpenAICompatibleModelIds: (...args: unknown[]) =>
    mockFetchOpenAICompatibleModelIds(...args),
}))

const mockFetchAccountTokens = vi.fn()
const mockgetSiteTypeCapabilities = vi.fn()
const mockResolveApiTokenKey = vi.fn()
const mockFetchAccountAvailableModels = vi.fn()
const mockFetchUserGroups = vi.fn()
const mockEnsureAccountKey = vi.fn()

vi.mock("~/services/apiAdapters/registry", () => ({
  getSiteTypeCapabilities: (...args: unknown[]) =>
    mockgetSiteTypeCapabilities(...args),
}))

vi.mock(
  "~/services/accounts/keys/accountKeyCreation",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/accounts/keys/accountKeyCreation")
    >()),
    ensureAccountKey: (...args: unknown[]) => mockEnsureAccountKey(...args),
  }),
)

const createDisplayAccount = (
  overrides: Partial<DisplaySiteData>,
): DisplaySiteData => ({
  id: "account",
  name: "Account",
  username: "user",
  balance: { USD: 0, CNY: 0 },
  todayConsumption: { USD: 0, CNY: 0 },
  todayIncome: { USD: 0, CNY: 0 },
  todayTokens: { upload: 0, download: 0 },
  todayStatsAvailability: buildCompleteTodayStatsAvailability(),
  health: { status: SiteHealthStatus.Healthy },
  siteType: SITE_TYPES.UNKNOWN,
  baseUrl: "https://example.com",
  token: "access-token",
  userId: "1",
  authType: AuthTypeEnum.AccessToken,
  checkIn: buildCheckInConfig(),
  ...overrides,
})

const createSiteAccount = (site: DisplaySiteData): SiteAccount => ({
  id: site.id,
  site_name: site.name,
  site_url: site.baseUrl,
  site_type: site.siteType,
  exchange_rate: 7,
  notes: "",
  tagIds: [],
  disabled: false,
  excludeFromTotalBalance: false,
  excludeFromTodayIncome: false,
  checkIn: buildCheckInConfig(),
  health: { status: SiteHealthStatus.Healthy },
  authType: site.authType,
  account_info: {
    id: site.userId,
    access_token: site.token,
    username: site.username,
    quota: 0,
    today_prompt_tokens: 0,
    today_completion_tokens: 0,
    today_quota_consumption: 0,
    today_requests_count: 0,
    today_income: 0,
  },
  last_sync_time: 0,
  created_at: 0,
  updated_at: 0,
  user_updated_at: 0,
})

const createApiToken = (
  overrides: Partial<NewApiToken> & {
    id: number
    key: string
    name: string
    createdAt?: number | string
    created_at?: number | string
  },
): NewApiToken =>
  ({
    user_id: 1,
    status: 1,
    created_time: 0,
    accessed_time: 0,
    expired_time: -1,
    remain_quota: 0,
    unlimited_quota: true,
    used_quota: 0,
    ...overrides,
  }) as NewApiToken

const expectKiloAccountExportActionStarted = (
  actionId: (typeof PRODUCT_ANALYTICS_ACTION_IDS)[keyof typeof PRODUCT_ANALYTICS_ACTION_IDS],
) => {
  expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
    featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ImportExport,
    actionId,
    surfaceId:
      PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountTokenKiloCodeExportDialog,
    entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
  })
}

async function chooseKiloCodeExportTarget(
  user: ReturnType<typeof userEvent.setup>,
  target: "kiloV7" | "legacy",
) {
  await user.click(
    screen.getByRole("combobox", {
      name: "exportTools:kiloCode.labels.exportTarget",
    }),
  )
  await user.click(
    await screen.findByRole("option", {
      name: `exportTools:kiloCode.targets.${target}`,
    }),
  )
}

async function chooseProviderModel(
  user: ReturnType<typeof userEvent.setup>,
  providerName: string,
  labelKey: "modelId" | "legacyModelId",
  modelId: string,
) {
  const provider = screen.getByRole("group", { name: providerName })
  await user.click(
    within(provider).getByRole("combobox", {
      name: `${providerName} exportTools:kiloCode.labels.${labelKey}`,
    }),
  )
  const search = screen
    .getAllByPlaceholderText("ui:searchableSelect.searchPlaceholder")
    .find((input) => input.getAttribute("aria-expanded") === "true")
  if (!search) throw new Error("Expected the open provider model search")
  await user.clear(search)
  await user.type(search, modelId)
  await user.click(
    screen.queryByRole("option", { name: modelId }) ??
      screen.getByRole("option", { name: "ui:searchableSelect.useValue" }),
  )
}

async function chooseProviderProtocol(
  user: ReturnType<typeof userEvent.setup>,
  providerName: string,
  protocolKey: "openAICompatible" | "openAIResponses" | "anthropicMessages",
) {
  const provider = screen.getByRole("group", { name: providerName })
  await user.click(
    within(provider).getByRole("combobox", {
      name: `${providerName} exportTools:kiloCode.labels.providerProtocol`,
    }),
  )
  await user.click(
    await screen.findByRole("option", {
      name: `exportTools:kiloCode.protocols.${protocolKey}`,
    }),
  )
}

async function chooseDefaultModel(
  user: ReturnType<typeof userEvent.setup>,
  modelId: string,
) {
  await user.click(screen.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultModel))
  const search = screen.getByTestId(
    KILO_CODE_EXPORT_TEST_IDS.defaultModelSearch,
  )
  await user.clear(search)
  await user.type(search, modelId)
  await user.click(
    screen.queryByRole("option", { name: modelId }) ??
      screen.getByRole("option", { name: "ui:searchableSelect.useValue" }),
  )
}

describe("KiloCodeExportDialog", () => {
  it("exports a scoped native resource through its resolver without a token inventory", async () => {
    const user = userEvent.setup()
    const site = createDisplayAccount({ id: "native-account" })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [createSiteAccount(site)],
      enabledDisplayData: [site],
    })
    const ref = {
      accountId: site.id,
      siteType: site.siteType,
      scopeKey: "workspace/default",
      resourceId: "opaque:key",
    }
    const resolve = vi
      .fn()
      .mockResolvedValue({ kind: "resolved", secret: "sk-native-full" })
    mockgetSiteTypeCapabilities.mockReturnValue({
      siteType: site.siteType,
      account: {
        keyResourceManagement: {
          open: async () => ({
            resolveDefaultScope: async () => ({ scopeKey: ref.scopeKey }),
            openCollection: async () => ({
              list: async () => ({
                items: [
                  {
                    ref,
                    displayName: "Native key",
                    maskedLabel: "sk-****",
                    status: "enabled",
                    fields: [],
                    actions: { canUpdate: true, canDelete: true },
                    runtimeKey: {
                      modelAccess: {
                        groups: null,
                        allowedModelIds: null,
                        suggestedModelIds: [],
                      },
                    },
                  },
                ],
              }),
            }),
            runtimeKey: { resolve },
          }),
        },
      },
    })
    mockFetchOpenAICompatibleModelIds.mockResolvedValue(["model-a"])
    render(
      <KiloCodeExportDialog
        isOpen
        onClose={() => {}}
        initialSelectedSiteIds={[site.id]}
      />,
    )
    const copy = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.copyKiloV7Provider",
    })
    await waitFor(() => expect(copy).toBeEnabled())
    await user.click(copy)
    await waitFor(() =>
      expect(mockBuildKiloCodeExportOutput).toHaveBeenCalledWith(
        expect.objectContaining({
          selections: [
            expect.objectContaining({
              tokenName: "Native key",
              tokenKey: "sk-native-full",
            }),
          ],
        }),
      ),
    )
    expect(resolve).toHaveBeenCalledWith(ref, undefined)
    expect(mockFetchAccountTokens).not.toHaveBeenCalled()
  })

  beforeEach(() => {
    modalRenderControl.pending = null
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()
    addTokenDialogPropsMock.mockReset()
    completeProductAnalyticsActionMock.mockReset()
    startProductAnalyticsActionMock.mockReset()
    startProductAnalyticsActionMock.mockReturnValue({
      complete: completeProductAnalyticsActionMock,
    })
    mockFetchOpenAICompatibleModelIds.mockReset()
    mockFetchOpenAICompatibleModelIds.mockResolvedValue(["gpt-4o-mini"])
    mockBuildKiloCodeExportOutput.mockReset()
    mockBuildKiloCodeExportOutput.mockImplementation(
      ({ target, selections }: any) => {
        const downloadPayload = { target, selections }
        return {
          filename:
            target === KILO_CODE_EXPORT_TARGETS.KiloV7
              ? "kilo-settings.json"
              : "kilo-code-settings.json",
          copyPayload: downloadPayload,
          downloadPayload,
          downloadJson: JSON.stringify(downloadPayload, null, 2),
          isDownloadTooLarge: false,
          itemCount: selections.length,
          modelCount:
            target === KILO_CODE_EXPORT_TARGETS.KiloV7
              ? selections.reduce(
                  (
                    count: number,
                    selection: { discoveredModelIds: string[] },
                  ) => count + selection.discoveredModelIds.length,
                  0,
                )
              : selections.filter(
                  (selection: { legacyModelId?: string }) =>
                    selection.legacyModelId,
                ).length,
        }
      },
    )
    mockFetchAccountTokens.mockReset()
    mockgetSiteTypeCapabilities.mockReset()
    const inventory = new Map<string, NewApiToken[]>()
    mockgetSiteTypeCapabilities.mockReturnValue({
      account: {
        keyResourceManagement: {
          inventorySecretAvailability: "recoverable",
          defaultCreation: creationPolicies.EditorDefaults,
          open: async ({
            account,
            request,
          }: {
            account: DisplaySiteData
            request: unknown
          }) => ({
            resolveDefaultScope: async () => ({ scopeKey: "account" }),
            openCollection: async () => ({
              list: async () => {
                const tokens = await mockFetchAccountTokens(request)
                if (!Array.isArray(tokens))
                  throw new AccountKeyResourceError({ code: "unexpected" })
                inventory.set(account.id, tokens)
                return {
                  items: tokens.map((token) =>
                    buildNewApiKeyFacts(account, token),
                  ),
                }
              },
            }),
            runtimeKey: {
              resolve: async (ref: { resourceId: string }) => ({
                kind: "resolved",
                secret: await mockResolveApiTokenKey({
                  request,
                  token: inventory
                    .get(account.id)
                    ?.find((token) => String(token.id) === ref.resourceId),
                }),
              }),
            },
          }),
        },
      },
    })
    mockResolveApiTokenKey.mockReset()
    mockResolveApiTokenKey.mockImplementation(
      async (
        requestOrPayload: unknown | { token?: { key: string } },
        token?: { key: string },
      ) => {
        if (
          requestOrPayload &&
          typeof requestOrPayload === "object" &&
          "token" in requestOrPayload
        ) {
          return (requestOrPayload as { token: { key: string } }).token.key
        }

        return token?.key
      },
    )
    mockFetchAccountAvailableModels.mockReset()
    mockFetchAccountAvailableModels.mockResolvedValue([])
    mockFetchUserGroups.mockReset()
    mockFetchUserGroups.mockResolvedValue({})
    mockEnsureAccountKey.mockReset()
    createdKeyResult.current = null
  })

  it.each(["default", "requested", "mixed", "refresh"])(
    "excludes Requesty management keys from discovery and export on %s",
    async (phase) => {
      const user = userEvent.setup()
      const site = createDisplayAccount({
        siteType: SITE_TYPES.REQUESTY,
        token: "sk-manage",
      })
      mockUseAccountData.mockReturnValue({
        enabledAccounts: [],
        enabledDisplayData: [site],
      })
      const key = (label: string, secret: string, inference: boolean) =>
        buildAccountKeyResourceRuntimeKey(site, {
          ref: {
            accountId: site.id,
            siteType: site.siteType,
            scopeKey: "default",
            resourceId: label,
          },
          label,
          secret,
          inference,
          status: "active",
          secretAvailable: false,
          accountCredential: !inference,
        })
      const hidden = key("Archive", "", true)
      const manage = key("Management", site.token, false)
      const studio = key("Studio", "sk-studio", true)
      const fetch = vi.spyOn(requests, "fetchDisplayAccountRuntimeKeys")
      onTestFinished(() => fetch.mockRestore())
      if (phase === "refresh") fetch.mockResolvedValueOnce([studio])
      fetch.mockResolvedValue(
        phase === "default"
          ? [hidden, manage]
          : [
              hidden,
              manage,
              phase === "refresh" ? key("Studio", "sk-studio", false) : studio,
            ],
      )
      render(
        <KiloCodeExportDialog
          isOpen
          onClose={() => {}}
          initialSelectedSiteIds={[site.id]}
          initialSelectedTokenIdsBySite={
            phase === "requested" ? { [site.id]: [manage.id] } : undefined
          }
        />,
      )
      const copy = await screen.findByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      })
      if (phase === "refresh" || phase === "mixed") {
        await waitFor(() => expect(copy).toBeEnabled())
        expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledWith(
          expect.objectContaining({ apiKey: "sk-studio" }),
        )
        if (phase === "mixed") {
          await user.click(copy)
          await waitFor(() =>
            expect(mockBuildKiloCodeExportOutput).toHaveBeenCalledWith(
              expect.objectContaining({
                selections: [
                  expect.objectContaining({ tokenKey: "sk-studio" }),
                ],
              }),
            ),
          )
          return
        }
        await user.click(
          screen.getByRole("button", { name: "common:actions.refresh" }),
        )
      }
      await screen.findByText(phase === "default" ? "0/2" : "0/3")
      expect(copy).toBeDisabled()
      await user.click(
        screen.getByPlaceholderText(
          "exportTools:kiloCode.placeholders.selectTokens",
        ),
      )
      expect(
        await screen.findByRole("option", { name: /Management/ }),
      ).toHaveAttribute("aria-disabled", "true")
      expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(
        phase === "refresh" ? 1 : 0,
      )
      expect(mockBuildKiloCodeExportOutput).not.toHaveBeenCalled()
    },
  )

  it("distinguishes an unavailable last key, its recovery and an empty inventory", async () => {
    const user = userEvent.setup()
    const site = createDisplayAccount({ siteType: SITE_TYPES.QULINK })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [site],
    })
    const archive = buildAccountKeyResourceRuntimeKey(site, {
      ref: {
        accountId: site.id,
        siteType: site.siteType,
        scopeKey: "account",
        resourceId: "free:1",
      },
      label: "Archive",
      secret: "sk-archive",
      status: "active",
    })
    const fetch = vi
      .spyOn(requests, "fetchDisplayAccountRuntimeKeys")
      .mockResolvedValueOnce([archive])
      .mockResolvedValueOnce([
        {
          ...archive,
          secret: "",
          capabilities: { ...archive.capabilities, export: false },
        },
      ])
      .mockResolvedValueOnce([archive])
      .mockResolvedValueOnce([])
    onTestFinished(() => fetch.mockRestore())
    render(
      <KiloCodeExportDialog
        isOpen
        onClose={() => {}}
        initialSelectedSiteIds={[site.id]}
      />,
    )
    const refresh = () =>
      user.click(screen.getByRole("button", { name: "common:actions.refresh" }))
    const copy = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.copyKiloV7Provider",
    })
    await waitFor(() => expect(copy).toBeEnabled())
    await refresh()
    const unavailable = "exportTools:kiloCode.messages.noExportableTokens"
    const cleared = "exportTools:kiloCode.messages.selectionUnavailable"
    expect(await screen.findByText(unavailable)).toBeVisible()
    expect(screen.queryByText(cleared)).toBeNull()
    expect(copy).toBeDisabled()
    await refresh()
    expect(await screen.findByText(cleared)).toBeVisible()
    expect(screen.queryByText(unavailable)).toBeNull()
    expect(screen.getByText("0/1")).toBeVisible()
    expect(copy).toBeDisabled()
    await refresh()
    expect(
      await screen.findByText(
        "exportTools:kiloCode.messages.noTokensDescription",
      ),
    ).toBeVisible()
    expect(screen.queryByText(cleared)).toBeNull()
    expect(screen.queryByText(unavailable)).toBeNull()
    expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(1)
  })

  it.each(["initial", "refresh", "partial"])(
    "never substitutes another key for an unavailable selection on %s",
    async (phase) => {
      const user = userEvent.setup()
      const site = createDisplayAccount({ id: "account-a" })
      mockUseAccountData.mockReturnValue({
        enabledAccounts: [],
        enabledDisplayData: [site],
      })
      const first = { id: 1, name: "Archive", key: "sk-archive" }
      const other = { id: 2, name: "Studio", key: "sk-studio" }
      if (phase !== "initial")
        mockFetchAccountTokens.mockResolvedValueOnce([first, other])
      mockFetchAccountTokens.mockResolvedValue([other])
      render(
        <KiloCodeExportDialog
          isOpen
          onClose={() => {}}
          initialSelectedTokenIdsBySite={{
            [site.id]: phase === "partial" ? ["1", "2"] : ["1"],
          }}
        />,
      )
      const copy = await screen.findByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      })
      if (phase !== "initial") {
        await waitFor(() => expect(copy).toBeEnabled())
        await user.click(
          screen.getByRole("button", { name: "common:actions.refresh" }),
        )
      }
      if (phase === "partial") {
        await screen.findByText("1/1")
        expect(copy).toBeEnabled()
        expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(2)
      } else {
        await screen.findByText(
          "exportTools:kiloCode.messages.selectionUnavailable",
        )
        await user.click(
          screen.getByRole("button", { name: "common:actions.refresh" }),
        )
        await screen.findByText("0/1")
        expect(copy).toBeDisabled()
        expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(
          phase === "initial" ? 0 : 1,
        )
        expect(mockBuildKiloCodeExportOutput).not.toHaveBeenCalled()
      }
    },
  )

  it("auto loads tokens after selecting sites and enables export actions", async () => {
    const user = userEvent.setup()

    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.test",
        }),
      ],
    })

    render(<KiloCodeExportDialog isOpen={true} onClose={() => {}} />)

    expect(
      await screen.findByText("exportTools:kiloCode.help.perSiteTitle"),
    ).toBeInTheDocument()

    await screen.findByText("exportTools:kiloCode.help.usageTitle")
    expectKiloCodeUsageGuidance(KILO_CODE_EXPORT_TARGETS.KiloV7)

    expect(
      await screen.findByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    ).toBeDisabled()

    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: "1", name: "Default", key: "sk-test" },
    ])

    const sitePicker = await screen.findByPlaceholderText(
      "exportTools:kiloCode.placeholders.selectSites",
    )
    await user.click(sitePicker)
    await user.clear(sitePicker)
    await user.type(sitePicker, "Site B")
    await user.keyboard("{ArrowDown}")
    await user.click(await screen.findByRole("option", { name: "Site B" }))

    await waitFor(() => {
      expect(mockFetchAccountTokens).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: "b", baseUrl: "https://b.test" }),
      )
    })

    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: "exportTools:kiloCode.actions.copyKiloV7Provider",
        }),
      ).not.toBeDisabled()
    })
    expect(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.downloadKiloV7Settings",
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.downloadKiloV7Settings",
      }),
    ).not.toBeDisabled()

    await user.click(
      screen.getByRole("button", { name: "common:actions.refresh" }),
    )

    await waitFor(() => {
      expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2)
    })
  })

  it("closes from the cancel action", async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [],
    })

    render(<KiloCodeExportDialog isOpen={true} onClose={onClose} />)
    await user.click(
      await screen.findByRole("button", { name: "common:actions.cancel" }),
    )

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("restores focus after footer cancellation removes the account export workspace", async () => {
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [],
    })
    function Example() {
      const [open, setOpen] = useState(false)
      const close = () => setOpen(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>Export accounts</button>
          {open && (
            <DeferredDialog isOpen onClose={close}>
              <KiloCodeExportDialog isOpen onClose={close} />
            </DeferredDialog>
          )}
        </>
      )
    }
    const user = userEvent.setup()
    render(<Example />)
    const opener = await screen.findByRole("button", {
      name: "Export accounts",
    })
    await user.click(opener)
    await user.click(
      await screen.findByRole("button", { name: "common:actions.cancel" }),
    )
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it("disables export actions when there is nothing exportable", async () => {
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [],
    })

    render(<KiloCodeExportDialog isOpen={true} onClose={() => {}} />)

    expect(
      await screen.findByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    ).toBeDisabled()
    expect(
      await screen.findByRole("button", {
        name: "exportTools:kiloCode.actions.downloadKiloV7Settings",
      }),
    ).toBeDisabled()
    expect(
      await screen.findByText(
        "exportTools:kiloCode.messages.nothingToExportTitle",
      ),
    ).toBeInTheDocument()
  })

  it("disables export actions when selected keys are missing a model id", async () => {
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.test",
        }),
      ],
    })

    mockFetchOpenAICompatibleModelIds.mockResolvedValueOnce([])

    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-test" },
    ])

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )

    const copyButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.copyKiloV7Provider",
    })
    const downloadButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.downloadKiloV7Settings",
    })

    await waitFor(() => {
      expect(mockFetchAccountTokens).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: "b", baseUrl: "https://b.test" }),
      )
    })

    expect(copyButton).toBeDisabled()
    expect(downloadButton).toBeDisabled()
    expect(
      await screen.findByText(
        "exportTools:kiloCode.messages.modelIdRequiredTitle",
      ),
    ).toBeInTheDocument()
  })

  it("keeps token-load failures isolated per site", async () => {
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "a",
          name: "Site A",
          baseUrl: "https://a.test",
        }),
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.test",
        }),
      ],
    })

    mockFetchAccountTokens.mockImplementation(
      async (args: { accountId: string }) => {
        if (args.accountId === "a") {
          throw new Error("network error")
        }
        return [{ id: 1, name: "Default", key: "sk-test" }]
      },
    )

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["a", "b"]}
      />,
    )

    const copyButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.copyKiloV7Provider",
    })
    const downloadButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.downloadKiloV7Settings",
    })

    await waitFor(() => {
      expect(mockFetchAccountTokens).toHaveBeenCalled()
    })

    expect(
      await screen.findByText("exportTools:kiloCode.messages.loadTokensFailed"),
    ).toBeInTheDocument()

    await waitFor(() => {
      expect(copyButton).not.toBeDisabled()
      expect(downloadButton).not.toBeDisabled()
    })
  })

  it("recovers from a malformed token response after the user retries loading tokens", async () => {
    const user = userEvent.setup()

    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.test",
        }),
      ],
    })

    mockFetchAccountTokens
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce([{ id: 1, name: "Recovered", key: "sk-test" }])

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )

    expect(
      await screen.findByText("exportTools:kiloCode.messages.loadTokensFailed"),
    ).toBeInTheDocument()

    await user.click(
      await screen.findByRole("button", { name: "common:actions.retry" }),
    )

    await waitFor(() => {
      expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2)
    })

    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: "exportTools:kiloCode.actions.copyKiloV7Provider",
        }),
      ).not.toBeDisabled()
    })
  })

  it("keeps legacy manual input available while model discovery is pending", async () => {
    const user = userEvent.setup()
    const pending = createDeferred<string[]>()
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.test",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-test" },
    ])
    mockFetchOpenAICompatibleModelIds.mockReturnValueOnce(pending.promise)
    render(
      <KiloCodeExportDialog
        isOpen
        onClose={vi.fn()}
        initialSelectedSiteIds={["b"]}
      />,
    )
    const provider = await screen.findByRole("group", {
      name: "Site B - Default",
    })
    await user.click(
      screen.getByRole("combobox", {
        name: "exportTools:kiloCode.labels.exportTarget",
      }),
    )
    await user.click(
      await screen.findByRole("option", {
        name: "exportTools:kiloCode.targets.legacy",
      }),
    )
    expect(
      within(provider).getByRole("combobox", { name: /legacyModelId/ }),
    ).toBeEnabled()
    await act(async () => pending.resolve(["recovered-model"]))
    await user.click(
      within(provider).getByRole("combobox", { name: /legacyModelId/ }),
    )
    expect(
      await screen.findByRole("option", { name: "recovered-model" }),
    ).toBeVisible()
  })

  it.each(["provider", "default"])(
    "retries failed model discovery from the %s selector",
    async (selector) => {
      const user = userEvent.setup()
      const pending = createDeferred<string[]>()

      mockUseAccountData.mockReturnValue({
        enabledAccounts: [],
        enabledDisplayData: [
          createDisplayAccount({
            id: "b",
            name: "Site B",
            baseUrl: "https://b.test",
          }),
        ],
      })

      mockFetchAccountTokens.mockResolvedValueOnce([
        { id: 1, name: "Default", key: "sk-test" },
      ])
      mockFetchOpenAICompatibleModelIds
        .mockRejectedValueOnce(new Error("model load failed"))
        .mockReturnValueOnce(pending.promise)

      render(
        <KiloCodeExportDialog
          isOpen={true}
          onClose={() => {}}
          initialSelectedSiteIds={["b"]}
        />,
      )

      const tokenSection = await screen.findByRole("group", {
        name: "Site B - Default",
      })
      await within(tokenSection).findByLabelText(
        "ui:searchableSelect.fetchFailed",
      )
      if (selector === "default")
        await chooseProviderModel(
          user,
          "Site B - Default",
          "modelId",
          "manual/model",
        )
      await user.click(
        selector === "default"
          ? screen.getByRole("combobox", {
              name: "exportTools:kiloCode.labels.defaultModel",
            })
          : within(tokenSection).getByRole("combobox", {
              name: /exportTools:kiloCode.labels.modelId/,
            }),
      )
      const pickerAlert = screen
        .getAllByRole("alert")
        .find((element) => element.closest("[data-slot=popover-content]"))
      expect(pickerAlert).toHaveTextContent("ui:searchableSelect.fetchFailed")
      await user.click(
        screen.getByRole("button", { name: "common:actions.retry" }),
      )

      await waitFor(() => {
        expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(2)
      })
      if (selector === "default")
        expect(
          screen.getByRole("combobox", {
            name: "exportTools:kiloCode.labels.defaultModel",
          }),
        ).toHaveAttribute("aria-busy", "true")
      await act(async () => pending.resolve(["gpt-4o-mini"]))
      if (selector === "default") {
        const defaultSelector = screen.getByRole("combobox", {
          name: "exportTools:kiloCode.labels.defaultModel",
        })
        await waitFor(() =>
          expect(defaultSelector).not.toHaveAttribute("aria-busy", "true"),
        )
        expect(defaultSelector).toHaveTextContent("manual/model")
        if (defaultSelector.getAttribute("aria-expanded") !== "true")
          await user.click(defaultSelector)
        await user.click(
          await screen.findByRole("option", {
            name: "gpt-4o-mini",
          }),
        )
        expect(defaultSelector).toHaveTextContent("gpt-4o-mini")
        expect(
          screen.queryByRole("button", { name: "common:actions.retry" }),
        ).not.toBeInTheDocument()
      }

      await waitFor(() => {
        expect(
          screen.getByRole("button", {
            name: "exportTools:kiloCode.actions.copyKiloV7Provider",
          }),
        ).not.toBeDisabled()
      })
    },
  )

  it("stacks model recovery controls without a mobile minimum-width overflow", async () => {
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "masked-key" },
    ])
    mockFetchOpenAICompatibleModelIds.mockRejectedValueOnce(
      new Error("offline"),
    )

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )

    const provider = await screen.findByRole("group", {
      name: "Site B - Default",
    })
    const retry = await within(provider).findByRole("button", {
      name: "exportTools:kiloCode.actions.retryModels",
    })
    const recoveryControls = retry.parentElement
    expect(recoveryControls).toHaveClass(
      "min-w-0",
      "w-full",
      "flex-col",
      "sm:contents",
    )
    expect(recoveryControls?.parentElement).toHaveClass(
      "sm:grid",
      "sm:grid-cols-2",
    )

    const modelSelector = within(provider)
      .getByRole("combobox", {
        name: "Site B - Default exportTools:kiloCode.labels.modelId",
      })
      .closest('[data-slot="field"]')
    expect(modelSelector).toHaveClass("min-w-0", "w-full")
    expect(modelSelector).not.toHaveClass("min-w-[220px]")
    expect(modelSelector).not.toHaveClass("sm:w-[280px]")
  })

  it("uses the global default selector after V7 model discovery succeeds", async () => {
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "masked-key" },
    ])
    mockFetchOpenAICompatibleModelIds.mockResolvedValueOnce([
      "model-a",
      "model-b",
    ])

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )

    const provider = await screen.findByRole("group", {
      name: "Site B - Default",
    })
    await waitFor(() => {
      expect(within(provider).getByText("common:status.success")).toBeVisible()
    })

    expect(
      within(provider).queryByRole("combobox", {
        name: "Site B - Default exportTools:kiloCode.labels.modelId",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultModel),
    ).toHaveTextContent("model-a")
  })

  it("retains the requested key while the account overview is loading", async () => {
    const site = createDisplayAccount({ id: "b" })
    mockUseAccountData.mockReturnValue({
      isInitialLoad: true,
      enabledDisplayData: [],
      enabledAccounts: [],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "First", key: "sk-first" },
      { id: 2, name: "Requested", key: "sk-requested" },
    ])
    const dialog = () => (
      <KiloCodeExportDialog
        isOpen
        onClose={() => {}}
        initialSelectedTokenIdsBySite={{ b: ["2"] }}
      />
    )
    const { rerender } = render(dialog())
    await screen.findByText("exportTools:kiloCode.help.perSiteTitle")
    expect(mockFetchAccountTokens).not.toHaveBeenCalled()
    mockUseAccountData.mockReturnValue({
      isInitialLoad: false,
      enabledDisplayData: [site],
      enabledAccounts: [],
    })
    rerender(dialog())
    await waitFor(() =>
      expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledWith(
        expect.objectContaining({ apiKey: "sk-requested" }),
      ),
    )
    expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(1)
  })

  it("preselects sites/tokens when initial selections are provided", async () => {
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.test",
        }),
      ],
    })

    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-test" },
    ])

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
        initialSelectedTokenIdsBySite={{ b: ["1"] }}
      />,
    )

    await waitFor(() => {
      expect(mockFetchAccountTokens).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: "b", baseUrl: "https://b.test" }),
      )
    })

    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: "exportTools:kiloCode.actions.copyKiloV7Provider",
        }),
      ).not.toBeDisabled()
    })
  })

  it("reapplies initial selections after the dialog closes and reopens from a different entry point", async () => {
    const accountA = createDisplayAccount({
      id: "a",
      name: "Site A",
      baseUrl: "https://a.test",
    })
    const accountB = createDisplayAccount({
      id: "b",
      name: "Site B",
      baseUrl: "https://b.test",
    })

    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [accountA, accountB],
    })

    mockFetchAccountTokens
      .mockResolvedValueOnce([{ id: 1, name: "Token A", key: "sk-a" }])
      .mockResolvedValueOnce([{ id: 2, name: "Token B", key: "sk-b" }])

    const { rerender } = render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["a"]}
        initialSelectedTokenIdsBySite={{ a: ["1"] }}
      />,
    )

    expect((await screen.findAllByText("Site A")).length).toBeGreaterThan(0)

    await waitFor(() => {
      expect(mockFetchAccountTokens).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: "a", baseUrl: "https://a.test" }),
      )
    })

    rerender(
      <KiloCodeExportDialog
        isOpen={false}
        onClose={() => {}}
        initialSelectedSiteIds={["a"]}
        initialSelectedTokenIdsBySite={{ a: ["1"] }}
      />,
    )

    rerender(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
        initialSelectedTokenIdsBySite={{ b: ["2"] }}
      />,
    )

    expect((await screen.findAllByText("Site B")).length).toBeGreaterThan(0)

    await waitFor(() => {
      expect(mockFetchAccountTokens).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: "b", baseUrl: "https://b.test" }),
      )
    })

    expect(screen.queryAllByText("Site A")).toHaveLength(0)

    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: "exportTools:kiloCode.actions.copyKiloV7Provider",
        }),
      ).toBeEnabled()
    })
  })

  it("preserves the selected key of a remaining site when another site is removed", async () => {
    const first = createDisplayAccount({ id: "first", name: "First site" })
    const second = createDisplayAccount({ id: "second", name: "Second site" })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [first, second],
    })
    mockFetchAccountTokens.mockResolvedValue([
      { id: 1, name: "Default", key: "sk-default" },
      { id: 2, name: "Chosen", key: "sk-chosen" },
    ])
    const dialog = () => (
      <KiloCodeExportDialog
        isOpen
        onClose={vi.fn()}
        initialSelectedTokenIdsBySite={{ first: ["1"], second: ["2"] }}
      />
    )
    const { rerender } = render(dialog())
    const copy = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.copyKiloV7Provider",
    })
    await waitFor(() => expect(copy).toBeEnabled())
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [second],
    })
    rerender(dialog())
    await waitFor(() => expect(screen.queryByText("First site")).toBeNull())
    await userEvent.setup().click(copy)
    expect(mockBuildKiloCodeExportOutput).toHaveBeenCalledWith(
      expect.objectContaining({
        selections: [
          expect.objectContaining({
            accountId: "second",
            tokenKey: "sk-chosen",
          }),
        ],
      }),
    )
  })

  it("prunes stale selected sites when live account data no longer includes them", async () => {
    const site = createDisplayAccount({
      id: "b",
      name: "Site B",
      baseUrl: "https://b.test",
    })
    let currentAccountData = {
      enabledAccounts: [],
      enabledDisplayData: [site],
    }

    mockUseAccountData.mockImplementation(() => currentAccountData)

    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-test" },
    ])

    const { rerender } = render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
        initialSelectedTokenIdsBySite={{ b: ["1"] }}
      />,
    )

    await waitFor(
      () => {
        expect(
          screen.getByRole("button", {
            name: "exportTools:kiloCode.actions.copyKiloV7Provider",
          }),
        ).toBeEnabled()
      },
      { timeout: 5_000 },
    )

    currentAccountData = {
      enabledAccounts: [],
      enabledDisplayData: [],
    }

    rerender(<KiloCodeExportDialog isOpen={true} onClose={() => {}} />)

    await waitFor(() => {
      expect(screen.queryByText("Site B")).not.toBeInTheDocument()
    })

    expect(
      screen.getByText("exportTools:kiloCode.messages.nothingToExportTitle"),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    ).toBeDisabled()
  })

  it("shows hostname and token fallback labels when site or token names are blank", async () => {
    const site = createDisplayAccount({
      id: "b",
      name: "   ",
      baseUrl: "https://fallback.example.com/openai/v1",
    })

    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [site],
    })

    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 7, name: "   ", key: "sk-test" },
    ])

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )

    expect(
      (await screen.findAllByText("fallback.example.com")).length,
    ).toBeGreaterThan(0)
    expect(
      (await screen.findAllByText("common:labels.token #7")).length,
    ).toBeGreaterThan(0)
  })

  it("ensures a native key and selects the exact creation reference for export", async () => {
    const user = userEvent.setup()
    const site = createDisplayAccount({
      id: "b",
      name: "Site B",
      siteType: "sub2api",
    })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [createSiteAccount(site)],
      enabledDisplayData: [site],
    })
    const token = createApiToken({ id: 11, name: "Created", key: "sk-created" })
    mockFetchAccountTokens
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([token])
    mockEnsureAccountKey.mockResolvedValue({
      kind: "created",
      creation: buildNewApiKeyCreationResult(site, token),
      runtimeKey: buildNewApiRuntimeKey(site, token),
    })
    render(
      <KiloCodeExportDialog
        isOpen
        onClose={() => {}}
        initialSelectedSiteIds={[site.id]}
      />,
    )
    await user.click(
      await screen.findByRole("button", {
        name: "exportTools:kiloCode.actions.createDefaultToken",
      }),
    )
    await waitFor(() =>
      expect(mockEnsureAccountKey).toHaveBeenCalledWith(site, {
        signal: expect.any(AbortSignal),
      }),
    )
    await waitFor(() =>
      expect(toastSuccessMock).toHaveBeenCalledWith(
        "exportTools:kiloCode.messages.tokenCreated",
        { id: buildKiloCodeCreateTokenToastId(site.id) },
      ),
    )
    expect(screen.getAllByText("Created").length).toBeGreaterThan(0)
  })

  it("opens the native editor when creation requires user input", async () => {
    const user = userEvent.setup()
    const site = createDisplayAccount({
      id: "b",
      name: "Site B",
      siteType: "sub2api",
    })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [createSiteAccount(site)],
      enabledDisplayData: [site],
    })
    mockFetchAccountTokens.mockResolvedValue([])
    mockEnsureAccountKey.mockResolvedValue({
      kind: "input-required",
      reason: "editor",
    })
    render(
      <KiloCodeExportDialog
        isOpen
        onClose={() => {}}
        initialSelectedSiteIds={[site.id]}
      />,
    )
    await user.click(
      await screen.findByRole("button", {
        name: "exportTools:kiloCode.actions.createDefaultToken",
      }),
    )
    expect(await screen.findByTestId("mock-add-token-dialog")).toBeVisible()
    expect(addTokenDialogPropsMock.mock.lastCall?.[0]).toMatchObject({
      availableAccounts: [site],
      preSelectedAccountId: site.id,
    })
    await user.click(
      screen.getByRole("button", { name: "mock-add-token-close" }),
    )
    expect(
      screen.queryByTestId("mock-add-token-dialog"),
    ).not.toBeInTheDocument()
  })

  it.each(["success", "failure"] as const)(
    "ignores delayed inventory %s after the account authentication changes",
    async (outcome) => {
      const previous = createDisplayAccount({
        id: "account-a",
        token: "previous-auth",
      })
      const current = { ...previous, token: "replacement-auth" }
      const delayed = createDeferred<NewApiToken[]>()
      mockUseAccountData.mockReturnValue({
        enabledAccounts: [createSiteAccount(previous)],
        enabledDisplayData: [previous],
      })
      mockFetchAccountTokens
        .mockReturnValueOnce(delayed.promise)
        .mockResolvedValue([
          createApiToken({ id: 2, name: "Current key", key: "sk-current" }),
        ])
      const props = {
        isOpen: true,
        onClose: vi.fn(),
        initialSelectedSiteIds: [previous.id],
      }
      const { rerender } = render(<KiloCodeExportDialog {...props} />)
      await waitFor(() =>
        expect(mockFetchAccountTokens).toHaveBeenCalledTimes(1),
      )

      mockUseAccountData.mockReturnValue({
        enabledAccounts: [createSiteAccount(current)],
        enabledDisplayData: [current],
      })
      rerender(<KiloCodeExportDialog {...props} />)
      await waitFor(() =>
        expect(screen.getAllByText("Current key").length).toBeGreaterThan(0),
      )
      await act(async () => {
        if (outcome === "success")
          delayed.resolve([
            createApiToken({ id: 1, name: "Obsolete key", key: "sk-obsolete" }),
          ])
        else delayed.reject(new Error("obsolete inventory failure"))
        await delayed.promise.catch(() => undefined)
      })

      expect(screen.getAllByText("Current key").length).toBeGreaterThan(0)
      expect(screen.queryByText("Obsolete key")).not.toBeInTheDocument()
      expect(
        screen.queryByText("exportTools:kiloCode.messages.loadTokensFailed"),
      ).not.toBeInTheDocument()
      expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2)
    },
  )

  it.each(["success", "failure"] as const)(
    "cancels creation ownership and ignores a late %s after authentication changes",
    async (outcome) => {
      const user = userEvent.setup()
      const previous = createDisplayAccount({
        id: "account-a",
        token: "previous-auth",
      })
      const current = { ...previous, token: "replacement-auth" }
      const delayed = createDeferred<EnsureAccountKeyResult>()
      const oldKey = createApiToken({
        id: 1,
        name: "Obsolete creation",
        key: "sk-obsolete",
      })
      mockUseAccountData.mockReturnValue({
        enabledAccounts: [createSiteAccount(previous)],
        enabledDisplayData: [previous],
      })
      mockFetchAccountTokens
        .mockResolvedValueOnce([])
        .mockResolvedValue([
          createApiToken({ id: 2, name: "Current key", key: "sk-current" }),
        ])
      mockEnsureAccountKey.mockReturnValueOnce(delayed.promise)
      const props = {
        isOpen: true,
        onClose: vi.fn(),
        initialSelectedSiteIds: [previous.id],
      }
      const { rerender } = render(<KiloCodeExportDialog {...props} />)
      await user.click(
        await screen.findByRole("button", {
          name: "exportTools:kiloCode.actions.createDefaultToken",
        }),
      )
      await waitFor(() => expect(mockEnsureAccountKey).toHaveBeenCalledTimes(1))
      const signal = atIndex(mockEnsureAccountKey.mock.calls, 0)[1]
        .signal as AbortSignal

      mockUseAccountData.mockReturnValue({
        enabledAccounts: [createSiteAccount(current)],
        enabledDisplayData: [current],
      })
      rerender(<KiloCodeExportDialog {...props} />)
      expect(signal.aborted).toBe(true)
      await waitFor(() =>
        expect(screen.getAllByText("Current key").length).toBeGreaterThan(0),
      )
      await act(async () => {
        if (outcome === "success")
          delayed.resolve({
            kind: "created",
            creation: buildNewApiKeyCreationResult(previous, oldKey),
            runtimeKey: buildNewApiRuntimeKey(previous, oldKey),
          })
        else delayed.reject(new Error("obsolete creation failure"))
        await delayed.promise.catch(() => undefined)
      })

      expect(screen.getAllByText("Current key").length).toBeGreaterThan(0)
      expect(screen.queryByText("Obsolete creation")).not.toBeInTheDocument()
      expect(toastSuccessMock).not.toHaveBeenCalled()
      expect(toastErrorMock).not.toHaveBeenCalled()
      expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2)
    },
  )

  it("preserves in-flight creation during an ordinary account balance refresh", async () => {
    const user = userEvent.setup()
    const site = createDisplayAccount({ id: "account-a" })
    const delayed = createDeferred<EnsureAccountKeyResult>()
    const token = createApiToken({
      id: 1,
      name: "Created key",
      key: "sk-created",
    })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [createSiteAccount(site)],
      enabledDisplayData: [site],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([]).mockResolvedValue([token])
    mockEnsureAccountKey.mockReturnValueOnce(delayed.promise)
    const props = {
      isOpen: true,
      onClose: vi.fn(),
      initialSelectedSiteIds: [site.id],
    }
    const { rerender } = render(<KiloCodeExportDialog {...props} />)
    await user.click(
      await screen.findByRole("button", {
        name: "exportTools:kiloCode.actions.createDefaultToken",
      }),
    )
    await waitFor(() => expect(mockEnsureAccountKey).toHaveBeenCalledTimes(1))
    const signal = atIndex(mockEnsureAccountKey.mock.calls, 0)[1]
      .signal as AbortSignal
    const refreshed = { ...site, balance: { USD: 50, CNY: 350 } }
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [createSiteAccount(refreshed)],
      enabledDisplayData: [refreshed],
    })
    rerender(<KiloCodeExportDialog {...props} />)
    expect(signal.aborted).toBe(false)
    await act(async () => {
      delayed.resolve({
        kind: "created",
        creation: buildNewApiKeyCreationResult(site, token),
        runtimeKey: buildNewApiRuntimeKey(site, token),
      })
      await delayed.promise
    })
    expect((await screen.findAllByText("Created key")).length).toBeGreaterThan(
      0,
    )
    expect(mockEnsureAccountKey).toHaveBeenCalledTimes(1)
  })

  it("does not select an unrelated key when the editor returns only a missing resource reference", async () => {
    const user = userEvent.setup()
    const site = createDisplayAccount({ id: "account-a" })
    const returned = createApiToken({
      id: 1,
      name: "Returned key",
      key: "sk-returned",
    })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [createSiteAccount(site)],
      enabledDisplayData: [site],
    })
    mockFetchAccountTokens
      .mockResolvedValueOnce([])
      .mockResolvedValue([
        createApiToken({ id: 2, name: "Unrelated key", key: "sk-unrelated" }),
      ])
    mockEnsureAccountKey.mockResolvedValue({
      kind: "input-required",
      reason: "editor",
    })
    createdKeyResult.current = {
      ref: buildNewApiKeyFacts(site, returned).ref,
      facts: null,
    }
    render(
      <KiloCodeExportDialog
        isOpen
        onClose={vi.fn()}
        initialSelectedSiteIds={[site.id]}
      />,
    )
    await user.click(
      await screen.findByRole("button", {
        name: "exportTools:kiloCode.actions.createDefaultToken",
      }),
    )
    await user.click(
      await screen.findByRole("button", { name: "mock-add-token-success" }),
    )

    expect(
      await screen.findByText(
        "exportTools:kiloCode.messages.createTokenFailed",
      ),
    ).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    ).toBeDisabled()
    expect(mockFetchOpenAICompatibleModelIds).not.toHaveBeenCalled()
    expect(toastSuccessMock).not.toHaveBeenCalled()
  })

  it("selects the editor's returned native ID even when another key is newer", async () => {
    const user = userEvent.setup()
    const site = createDisplayAccount({
      id: "b",
      name: "Site B",
      siteType: "sub2api",
    })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [createSiteAccount(site)],
      enabledDisplayData: [site],
    })
    const returned = createApiToken({
      id: 11,
      name: "Returned key",
      key: "sk-returned",
      created_time: 100,
    })
    const unrelated = createApiToken({
      id: 22,
      name: "Unrelated newer key",
      key: "sk-unrelated",
      created_time: 200,
    })
    mockFetchAccountTokens
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([unrelated, returned])
    mockEnsureAccountKey.mockResolvedValue({
      kind: "input-required",
      reason: "editor",
    })
    createdKeyResult.current = buildNewApiKeyCreationResult(site, returned)
    render(
      <KiloCodeExportDialog
        isOpen
        onClose={() => {}}
        initialSelectedSiteIds={[site.id]}
      />,
    )
    await user.click(
      await screen.findByRole("button", {
        name: "exportTools:kiloCode.actions.createDefaultToken",
      }),
    )
    await user.click(
      await screen.findByRole("button", { name: "mock-add-token-success" }),
    )
    await waitFor(() =>
      expect(
        screen.getByTitle("exportTools:kiloCode.labels.selectedTokens"),
      ).toHaveTextContent("1/2"),
    )
    expect(screen.getAllByText("Returned key").length).toBeGreaterThan(0)
    expect(screen.queryByText("Unrelated newer key")).not.toBeInTheDocument()
  })

  it.each([
    new Error("provider details"),
    new AccountKeyResourceError({ code: "mutation_state_uncertain" }),
  ])(
    "shows native creation failure without leaking provider details: %s",
    async (failure) => {
      const user = userEvent.setup()
      const site = createDisplayAccount({
        id: "b",
        name: "Site B",
        siteType: "sub2api",
      })
      mockUseAccountData.mockReturnValue({
        enabledAccounts: [createSiteAccount(site)],
        enabledDisplayData: [site],
      })
      mockFetchAccountTokens.mockResolvedValue([])
      mockEnsureAccountKey.mockRejectedValue(failure)
      render(
        <KiloCodeExportDialog
          isOpen
          onClose={() => {}}
          initialSelectedSiteIds={[site.id]}
        />,
      )
      await user.click(
        await screen.findByRole("button", {
          name: "exportTools:kiloCode.actions.createDefaultToken",
        }),
      )
      await waitFor(() =>
        expect(toastErrorMock).toHaveBeenCalledWith(
          "exportTools:kiloCode.messages.createTokenFailed",
          { id: buildKiloCodeCreateTokenToastId(site.id) },
        ),
      )
      expect(
        await screen.findByText(
          "exportTools:kiloCode.messages.createTokenFailed",
        ),
      ).toBeVisible()
      expect(screen.queryByText("provider details")).not.toBeInTheDocument()
    },
  )

  it("shows accountNotFound feedback when token creation is requested without a backing account", async () => {
    const user = userEvent.setup()
    const site = createDisplayAccount({
      id: "b",
      name: "Site B",
      baseUrl: "https://b.test",
      siteType: "sub2api",
    })

    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [site],
    })

    mockFetchAccountTokens.mockResolvedValueOnce([])

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "exportTools:kiloCode.actions.createDefaultToken",
      }),
    )

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith(
        "exportTools:kiloCode.messages.accountNotFound",
      )
    })
    expect(mockEnsureAccountKey).not.toHaveBeenCalled()
  })

  it("scopes the V7 default model to an opaque selected provider and passes the canonical catalog to policy", async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined)

    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "account-a",
          name: "Duplicate",
          baseUrl: "https://a.example.invalid",
        }),
        createDisplayAccount({
          id: "account-b",
          name: "Duplicate",
          baseUrl: "https://b.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockImplementation(
      async (request: { accountId: string }) => [
        {
          id: request.accountId === "account-a" ? 1 : 2,
          name: "Shared",
          key: `masked-${request.accountId}`,
        },
      ],
    )
    mockFetchOpenAICompatibleModelIds.mockImplementation(
      async ({ apiKey }: { apiKey: string }) =>
        apiKey.includes("account-a")
          ? ["z-model", "a-model", "a-model"]
          : ["vendor/model", "b-model"],
    )

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a", "account-b"]}
      />,
    )

    const providerSelect = await screen.findByTestId(
      KILO_CODE_EXPORT_TEST_IDS.defaultProvider,
    )
    expect(providerSelect).toHaveAccessibleName(
      "exportTools:kiloCode.labels.defaultProvider",
    )
    await waitFor(() => {
      expect(providerSelect).toHaveTextContent(
        "Duplicate - Shared (a.example.invalid)",
      )
    })
    expect(
      screen.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultModel),
    ).toHaveTextContent("a-model")

    await user.click(providerSelect)
    await user.click(
      await screen.findByRole("option", {
        name: "Duplicate - Shared (b.example.invalid)",
      }),
    )
    expect(
      screen.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultModel),
    ).toHaveTextContent("b-model")

    await user.click(screen.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultModel))
    await user.click(await screen.findByText("vendor/model"))
    await user.click(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    )

    await waitFor(() => {
      expect(mockBuildKiloCodeExportOutput).toHaveBeenCalledWith({
        target: KILO_CODE_EXPORT_TARGETS.KiloV7,
        selections: [
          expect.objectContaining({
            selectionId: "account-a:1",
            providerName: "Duplicate - Shared",
            discoveredModelIds: ["a-model", "z-model"],
          }),
          expect.objectContaining({
            selectionId: "account-b:2",
            providerName: "Duplicate - Shared",
            discoveredModelIds: ["b-model", "vendor/model"],
          }),
        ],
        defaultModel: {
          selectionId: "account-b:2",
          modelId: "vendor/model",
        },
      })
    })
  })

  it("keeps discovered provider choices out of manual state while retaining a global custom default", async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined)
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "account-a",
          name: "Site A",
          baseUrl: "https://a.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-masked********" },
    ])
    mockFetchOpenAICompatibleModelIds.mockResolvedValueOnce(["model-a"])

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
      />,
    )

    const provider = await screen.findByRole("group", {
      name: "Site A - Default",
    })
    await waitFor(() => {
      expect(within(provider).getByText("common:status.success")).toBeVisible()
    })
    await user.click(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    )
    expect(mockBuildKiloCodeExportOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({
        selections: [expect.objectContaining({ manualModelId: undefined })],
        defaultModel: { selectionId: "account-a:1", modelId: "model-a" },
      }),
    )

    await user.click(screen.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultModel))
    const search = screen.getByTestId(
      KILO_CODE_EXPORT_TEST_IDS.defaultModelSearch,
    )
    await user.type(search, "custom/model")
    await user.click(
      screen.getByRole("option", {
        name: "ui:searchableSelect.useValue",
      }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    )

    expect(mockBuildKiloCodeExportOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({
        selections: [
          expect.objectContaining({ manualModelId: "custom/model" }),
        ],
        defaultModel: { selectionId: "account-a:1", modelId: "custom/model" },
      }),
    )
  })

  it("drops a delayed export action after the dialog closes", async () => {
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    let resolveSecret: (value: string) => void = () => {}
    const delayedSecret = new Promise<string>((resolve) => {
      resolveSecret = resolve
    })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "account-a",
          name: "Site A",
          baseUrl: "https://a.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-masked********" },
    ])
    mockFetchOpenAICompatibleModelIds.mockResolvedValueOnce(["model-a"])

    const { rerender } = render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
      />,
    )
    const copyButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.copyKiloV7Provider",
    })
    await waitFor(() => expect(copyButton).toBeEnabled())
    mockResolveApiTokenKey.mockClear()
    mockResolveApiTokenKey.mockReturnValueOnce(delayedSecret)

    await user.click(copyButton)
    await waitFor(() => expect(mockResolveApiTokenKey).toHaveBeenCalledTimes(1))
    rerender(
      <KiloCodeExportDialog
        isOpen={false}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
      />,
    )
    resolveSecret("sk-full-secret")
    await delayedSecret
    await act(async () => {})

    expect(writeText).not.toHaveBeenCalled()
    expect(toastSuccessMock).not.toHaveBeenCalled()
    expect(completeProductAnalyticsActionMock).not.toHaveBeenCalled()
  })

  it("keeps a delayed export action current when a closing render is discarded", async () => {
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    let resolveSecret: (value: string) => void = () => {}
    const delayedSecret = new Promise<string>((resolve) => {
      resolveSecret = resolve
    })
    let releaseDiscardedRender: () => void = () => {}
    const discardedRender = new Promise<void>((resolve) => {
      releaseDiscardedRender = resolve
    })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "account-a",
          name: "Site A",
          baseUrl: "https://a.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-masked********" },
    ])
    mockFetchOpenAICompatibleModelIds.mockResolvedValueOnce(["model-a"])

    const { rerender } = render(
      <Suspense fallback={<div>discarded-render</div>}>
        <KiloCodeExportDialog
          isOpen={true}
          onClose={() => {}}
          initialSelectedSiteIds={["account-a"]}
        />
      </Suspense>,
    )
    const copyButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.copyKiloV7Provider",
    })
    await waitFor(() => expect(copyButton).toBeEnabled())
    mockResolveApiTokenKey.mockClear()
    mockResolveApiTokenKey.mockReturnValueOnce(delayedSecret)

    await user.click(copyButton)
    await waitFor(() => expect(mockResolveApiTokenKey).toHaveBeenCalledTimes(1))
    modalRenderControl.pending = discardedRender
    rerender(
      <Suspense fallback={<div>discarded-render</div>}>
        <KiloCodeExportDialog
          isOpen={false}
          onClose={() => {}}
          initialSelectedSiteIds={["account-a"]}
        />
      </Suspense>,
    )
    resolveSecret("sk-full-secret")
    await delayedSecret
    await act(async () => {})

    expect(writeText).toHaveBeenCalledTimes(1)
    expect(toastSuccessMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      modalRenderControl.pending = null
      releaseDiscardedRender()
      await discardedRender
    })
  })

  it("drops a delayed export action when runtime facts change for the same selection ID", async () => {
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    let resolveSecret: (value: string) => void = () => {}
    const delayedSecret = new Promise<string>((resolve) => {
      resolveSecret = resolve
    })
    let currentDisplayData = [
      createDisplayAccount({
        id: "account-a",
        name: "Site A",
        baseUrl: "https://old.example.invalid",
      }),
    ]
    mockUseAccountData.mockImplementation(() => ({
      enabledAccounts: [],
      enabledDisplayData: currentDisplayData,
    }))
    // Updating account facts reloads inventory. Keep the key available in both
    // reads so discovery at the new address represents an active selection.
    mockFetchAccountTokens.mockResolvedValue([
      { id: 1, name: "Default", key: "sk-masked********" },
    ])
    mockFetchOpenAICompatibleModelIds.mockResolvedValue(["model-a"])

    const { rerender } = render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
      />,
    )
    const copyButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.copyKiloV7Provider",
    })
    await waitFor(() => expect(copyButton).toBeEnabled())
    mockResolveApiTokenKey.mockClear()
    mockResolveApiTokenKey.mockReturnValueOnce(delayedSecret)

    await user.click(copyButton)
    await waitFor(() => expect(mockResolveApiTokenKey).toHaveBeenCalledTimes(1))
    currentDisplayData = [
      createDisplayAccount({
        id: "account-a",
        name: "Site A",
        baseUrl: "https://new.example.invalid",
      }),
    ]
    rerender(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
      />,
    )
    await waitFor(() => {
      expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledWith(
        expect.objectContaining({
          baseUrl: "https://new.example.invalid",
        }),
      )
    })
    resolveSecret("sk-full-secret")
    await delayedSecret
    await act(async () => {})

    expect(writeText).not.toHaveBeenCalled()
    expect(toastSuccessMock).not.toHaveBeenCalled()
    expect(completeProductAnalyticsActionMock).not.toHaveBeenCalled()
  })

  it("drops a delayed export action when the selected token source changes", async () => {
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    let resolveSecret: (value: string) => void = () => {}
    const delayedSecret = new Promise<string>((resolve) => {
      resolveSecret = resolve
    })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "account-a",
          name: "Site A",
          baseUrl: "https://a.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens
      .mockResolvedValueOnce([
        { id: 1, name: "Default", key: "sk-old********" },
      ])
      .mockResolvedValueOnce([
        { id: 1, name: "Default", key: "sk-old********" },
      ])
    mockFetchOpenAICompatibleModelIds.mockResolvedValue(["model-a"])

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
      />,
    )
    const copyButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.copyKiloV7Provider",
    })
    await waitFor(() => expect(copyButton).toBeEnabled())
    mockResolveApiTokenKey.mockClear()
    mockResolveApiTokenKey.mockReturnValueOnce(delayedSecret)

    await user.click(copyButton)
    await waitFor(() => expect(mockResolveApiTokenKey).toHaveBeenCalledTimes(1))
    await user.click(
      screen.getByRole("button", { name: "common:actions.refresh" }),
    )
    await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2))

    resolveSecret("sk-old-full-secret")
    await delayedSecret
    await act(async () => {})

    expect(writeText).not.toHaveBeenCalled()
    expect(toastSuccessMock).not.toHaveBeenCalled()
    expect(completeProductAnalyticsActionMock).not.toHaveBeenCalled()
  })

  it("drops a delayed export action when the account authentication source is replaced", async () => {
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    let resolveSecret: (value: string) => void = () => {}
    const delayedSecret = new Promise<string>((resolve) => {
      resolveSecret = resolve
    })
    let currentDisplayData = [
      createDisplayAccount({
        id: "account-a",
        name: "Site A",
        baseUrl: "https://a.example.invalid",
        token: "old-account-token",
      }),
    ]
    mockUseAccountData.mockImplementation(() => ({
      enabledAccounts: [],
      enabledDisplayData: currentDisplayData,
    }))
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-masked********" },
    ])
    mockFetchOpenAICompatibleModelIds.mockResolvedValue(["model-a"])

    const { rerender } = render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
      />,
    )
    const copyButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.copyKiloV7Provider",
    })
    await waitFor(() => expect(copyButton).toBeEnabled())
    mockResolveApiTokenKey.mockClear()
    mockResolveApiTokenKey.mockReturnValueOnce(delayedSecret)

    await user.click(copyButton)
    await waitFor(() => expect(mockResolveApiTokenKey).toHaveBeenCalledTimes(1))
    currentDisplayData = [
      createDisplayAccount({
        id: "account-a",
        name: "Site A",
        baseUrl: "https://a.example.invalid",
        token: "old-account-token",
      }),
    ]
    rerender(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
      />,
    )

    resolveSecret("sk-full-secret")
    await delayedSecret
    await act(async () => {})

    expect(writeText).not.toHaveBeenCalled()
    expect(toastSuccessMock).not.toHaveBeenCalled()
    expect(completeProductAnalyticsActionMock).not.toHaveBeenCalled()
  })

  it("drops a delayed export action when retry discovers a newer model catalog", async () => {
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    let resolveSecret: (value: string) => void = () => {}
    const delayedSecret = new Promise<string>((resolve) => {
      resolveSecret = resolve
    })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "account-a",
          name: "Site A",
          baseUrl: "https://a.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-masked********" },
    ])
    mockFetchOpenAICompatibleModelIds
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(["discovered/model"])

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
      />,
    )

    const providerName = "Site A - Default"
    const provider = await screen.findByRole("group", { name: providerName })
    const retry = await within(provider).findByRole("button", {
      name: "exportTools:kiloCode.actions.retryModels",
    })
    await chooseProviderModel(user, providerName, "modelId", "manual/model")
    await chooseKiloCodeExportTarget(user, "legacy")
    await chooseProviderModel(
      user,
      providerName,
      "legacyModelId",
      "legacy/manual",
    )
    await chooseKiloCodeExportTarget(user, "kiloV7")
    const copyButton = screen.getByRole("button", {
      name: "exportTools:kiloCode.actions.copyKiloV7Provider",
    })
    await waitFor(() => expect(copyButton).toBeEnabled())
    mockResolveApiTokenKey.mockClear()
    mockResolveApiTokenKey.mockReturnValueOnce(delayedSecret)

    await user.click(copyButton)
    await waitFor(() => expect(mockResolveApiTokenKey).toHaveBeenCalledTimes(1))
    expect(copyButton).toHaveAttribute("aria-busy", "true")
    await user.click(retry)
    await waitFor(() => {
      expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(2)
    })
    await within(provider).findByText("common:status.success")

    resolveSecret("sk-full-secret")
    await delayedSecret
    await act(async () => {})

    expect(writeText).not.toHaveBeenCalled()
    expect(toastSuccessMock).not.toHaveBeenCalled()
    expect(completeProductAnalyticsActionMock).not.toHaveBeenCalled()
  })

  it("drops a delayed legacy export action when the effective profile changes", async () => {
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    let resolveSecret: (value: string) => void = () => {}
    const delayedSecret = new Promise<string>((resolve) => {
      resolveSecret = resolve
    })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "account-a",
          name: "Site A",
          baseUrl: "https://a.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "First", key: "sk-first********" },
      { id: 2, name: "Second", key: "sk-second********" },
    ])
    mockFetchOpenAICompatibleModelIds.mockResolvedValue(["model-a"])

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
        initialSelectedTokenIdsBySite={{ "account-a": ["1", "2"] }}
      />,
    )

    await screen.findByRole("combobox", {
      name: "exportTools:kiloCode.labels.exportTarget",
    })
    await waitFor(() => {
      expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(2)
    })
    await chooseKiloCodeExportTarget(user, "legacy")
    const copyButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.copyLegacyApiConfigs",
    })
    await waitFor(() => expect(copyButton).toBeEnabled())
    mockResolveApiTokenKey.mockClear()
    mockResolveApiTokenKey.mockReturnValue(delayedSecret)

    await user.click(copyButton)
    await waitFor(() => expect(mockResolveApiTokenKey).toHaveBeenCalledTimes(2))
    const currentProfileSelect = screen
      .getAllByRole("combobox")
      .find((element) => element.textContent === "Site A - First")
    expect(currentProfileSelect).toBeDefined()
    await user.click(currentProfileSelect!)
    await user.click(
      await screen.findByRole("option", { name: "Site A - Second" }),
    )

    resolveSecret("sk-full-secret")
    await delayedSecret
    await act(async () => {})

    expect(writeText).not.toHaveBeenCalled()
    expect(toastSuccessMock).not.toHaveBeenCalled()
    expect(completeProductAnalyticsActionMock).not.toHaveBeenCalled()
  })

  it("drops a delayed oversized download after the export target changes", async () => {
    const user = userEvent.setup()
    const createObjectUrl = vi.spyOn(URL, "createObjectURL")
    let resolveSecret: (value: string) => void = () => {}
    const delayedSecret = new Promise<string>((resolve) => {
      resolveSecret = resolve
    })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "account-a",
          name: "Site A",
          baseUrl: "https://a.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-masked********" },
    ])
    mockFetchOpenAICompatibleModelIds.mockResolvedValueOnce(["model-a"])
    mockBuildKiloCodeExportOutput.mockReturnValueOnce({
      filename: "kilo-settings.json",
      copyPayload: {},
      downloadPayload: {},
      downloadJson: "{}",
      isDownloadTooLarge: true,
      itemCount: 1,
      modelCount: 1,
    })

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
      />,
    )
    const downloadButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.downloadKiloV7Settings",
    })
    await waitFor(() => expect(downloadButton).toBeEnabled())
    mockResolveApiTokenKey.mockClear()
    mockResolveApiTokenKey.mockReturnValueOnce(delayedSecret)

    await user.click(downloadButton)
    await waitFor(() => expect(mockResolveApiTokenKey).toHaveBeenCalledTimes(1))
    await chooseKiloCodeExportTarget(user, "legacy")
    resolveSecret("sk-full-secret")
    await delayedSecret
    await act(async () => {})

    expect(createObjectUrl).not.toHaveBeenCalled()
    expect(
      screen.queryByText(
        "exportTools:kiloCode.messages.settingsFileTooLargeMultiple",
      ),
    ).not.toBeInTheDocument()
    expect(toastSuccessMock).not.toHaveBeenCalled()
    expect(toastErrorMock).not.toHaveBeenCalled()
    expect(completeProductAnalyticsActionMock).not.toHaveBeenCalled()
    createObjectUrl.mockRestore()
  })

  it("unions a manual provider model across retry and repairs focus/default after Remove", async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined)
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "masked-key" },
    ])
    mockFetchOpenAICompatibleModelIds
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(["z-model", "a-model", "a-model"])

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )

    const providerName = "Site B - Default"
    const provider = await screen.findByRole("group", { name: providerName })
    const retry = await within(provider).findByRole("button", {
      name: "exportTools:kiloCode.actions.retryModels",
    })
    await chooseProviderModel(user, providerName, "modelId", "manual/model")

    expect(
      screen.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultModel),
    ).toHaveTextContent("manual/model")
    await user.click(retry)
    await waitFor(() => {
      expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(2)
    })
    await waitFor(() => {
      expect(
        within(provider).getByRole("combobox", {
          name: `${providerName} exportTools:kiloCode.labels.providerProtocol`,
        }),
      ).toHaveFocus()
    })

    await user.click(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    )
    expect(mockBuildKiloCodeExportOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({
        selections: [
          expect.objectContaining({
            discoveredModelIds: ["a-model", "z-model"],
            manualModelId: "manual/model",
          }),
        ],
        defaultModel: { selectionId: "b:1", modelId: "manual/model" },
      }),
    )

    await user.click(
      within(provider).getByTestId(KILO_CODE_EXPORT_TEST_IDS.removeManualModel),
    )
    await waitFor(() => {
      expect(
        within(provider).getByRole("combobox", {
          name: `${providerName} exportTools:kiloCode.labels.providerProtocol`,
        }),
      ).toHaveFocus()
    })
    expect(
      screen.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultModel),
    ).toHaveTextContent("a-model")
  })

  it("returns focus to Retry and preserves manual recovery after retry failure", async () => {
    const user = userEvent.setup()
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "masked-key" },
    ])
    mockFetchOpenAICompatibleModelIds
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("still offline"))

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )

    const providerName = "Site B - Default"
    const provider = await screen.findByRole("group", { name: providerName })
    await within(provider).findByRole("button", {
      name: "exportTools:kiloCode.actions.retryModels",
    })
    await chooseProviderModel(user, providerName, "modelId", "manual/model")
    await user.click(
      within(provider).getByRole("button", {
        name: "exportTools:kiloCode.actions.retryModels",
      }),
    )

    await waitFor(() => {
      expect(
        within(provider).getByRole("button", {
          name: "exportTools:kiloCode.actions.retryModels",
        }),
      ).toHaveFocus()
    })
    expect(within(provider).getAllByText("manual/model")).not.toHaveLength(0)
    expect(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    ).toBeEnabled()

    await user.click(
      within(provider).getByTestId(KILO_CODE_EXPORT_TEST_IDS.removeManualModel),
    )
    await waitFor(() => {
      expect(
        within(provider).getByRole("combobox", {
          name: `${providerName} exportTools:kiloCode.labels.modelId`,
        }),
      ).toHaveFocus()
    })
  })

  it("removes a non-default provider manual model without changing the default provider", async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined)
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "a",
          name: "Site A",
          baseUrl: "https://a.example.invalid",
        }),
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockImplementation(
      async (request: { accountId: string }) => [
        {
          id: 1,
          name: "Default",
          key: `masked-${request.accountId}`,
        },
      ],
    )
    let providerBAttempts = 0
    mockFetchOpenAICompatibleModelIds.mockImplementation(
      async ({ apiKey }: { apiKey: string }) => {
        if (apiKey === "masked-a") return ["a-model"]
        providerBAttempts += 1
        if (providerBAttempts === 1) throw new Error("provider b offline")
        return ["b-z-model", "b-a-model"]
      },
    )

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["a", "b"]}
      />,
    )

    const providerBName = "Site B - Default"
    const providerB = await screen.findByRole("group", {
      name: providerBName,
    })
    await within(providerB).findByRole("button", {
      name: "exportTools:kiloCode.actions.retryModels",
    })
    await chooseProviderModel(
      user,
      providerBName,
      "modelId",
      "manual/provider-b",
    )
    await waitFor(() => {
      expect(
        screen.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultProvider),
      ).toHaveTextContent("Site A - Default")
    })

    await user.click(
      within(providerB).getByRole("button", {
        name: "exportTools:kiloCode.actions.retryModels",
      }),
    )
    await waitFor(() => expect(providerBAttempts).toBe(2))
    await user.click(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    )
    expect(mockBuildKiloCodeExportOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({
        selections: expect.arrayContaining([
          expect.objectContaining({
            selectionId: "b:1",
            discoveredModelIds: ["b-a-model", "b-z-model"],
            manualModelId: "manual/provider-b",
          }),
        ]),
        defaultModel: { selectionId: "a:1", modelId: "a-model" },
      }),
    )

    await user.click(
      within(providerB).getByTestId(
        KILO_CODE_EXPORT_TEST_IDS.removeManualModel,
      ),
    )
    await waitFor(() => {
      expect(
        within(providerB).getByRole("combobox", {
          name: `${providerBName} exportTools:kiloCode.labels.providerProtocol`,
        }),
      ).toHaveFocus()
    })
    expect(
      screen.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultProvider),
    ).toHaveTextContent("Site A - Default")

    await user.click(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    )
    expect(mockBuildKiloCodeExportOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({
        selections: expect.arrayContaining([
          expect.objectContaining({
            selectionId: "b:1",
            discoveredModelIds: ["b-a-model", "b-z-model"],
            manualModelId: undefined,
          }),
        ]),
        defaultModel: { selectionId: "a:1", modelId: "a-model" },
      }),
    )
  })

  it("does not resurrect a deselected site when its model request resolves late", async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined)
    let resolveProviderB: ((modelIds: string[]) => void) | undefined
    const providerBModels = new Promise<string[]>((resolve) => {
      resolveProviderB = resolve
    })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "a",
          name: "Site A",
          baseUrl: "https://a.example.invalid",
        }),
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockImplementation(
      async (request: { accountId: string }) => [
        {
          id: 1,
          name: "Default",
          key: `masked-${request.accountId}`,
        },
      ],
    )
    mockFetchOpenAICompatibleModelIds.mockImplementation(
      async ({ apiKey }: { apiKey: string }) =>
        apiKey === "masked-a" ? ["a-model"] : providerBModels,
    )

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["a", "b"]}
      />,
    )
    await waitFor(() => {
      expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(2)
    })

    const sitePicker = screen.getByRole("combobox", {
      name: "exportTools:kiloCode.labels.selectedSites",
    })
    await user.click(sitePicker)
    await user.click(await screen.findByRole("option", { name: "Site B" }))
    await user.keyboard("{Escape}")

    await waitFor(() => {
      expect(
        screen.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultProvider),
      ).toHaveTextContent("Site A - Default")
    })
    expect(
      screen.queryByRole("group", { name: "Site B - Default" }),
    ).not.toBeInTheDocument()

    await act(async () => {
      resolveProviderB?.(["stale-b-model"])
      await providerBModels
    })
    expect(screen.queryByText("stale-b-model")).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    ).toBeEnabled()

    await user.click(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    )
    expect(mockBuildKiloCodeExportOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({
        selections: [expect.objectContaining({ selectionId: "a:1" })],
        defaultModel: { selectionId: "a:1", modelId: "a-model" },
      }),
    )
  })

  it("preserves separate V7 manual and legacy model choices without target-switch loads or secret resolution", async () => {
    const user = userEvent.setup()
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "masked-key" },
    ])
    mockFetchOpenAICompatibleModelIds.mockResolvedValueOnce(["model-a"])

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )

    await waitFor(() => {
      expect(
        screen.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultModel),
      ).toHaveTextContent("model-a")
    })
    await chooseDefaultModel(user, "manual/v7")

    const modelLoadCount = mockFetchOpenAICompatibleModelIds.mock.calls.length
    mockResolveApiTokenKey.mockClear()
    await chooseKiloCodeExportTarget(user, "legacy")
    await chooseProviderModel(
      user,
      "Site B - Default",
      "legacyModelId",
      "legacy/custom",
    )
    await chooseKiloCodeExportTarget(user, "kiloV7")

    expect(
      screen.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultModel),
    ).toHaveTextContent("manual/v7")
    await chooseKiloCodeExportTarget(user, "legacy")
    expect(
      within(screen.getByRole("group", { name: "Site B - Default" })).getByRole(
        "combobox",
        {
          name: "Site B - Default exportTools:kiloCode.labels.legacyModelId",
        },
      ),
    ).toHaveTextContent("legacy/custom")
    expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(
      modelLoadCount,
    )
    expect(mockResolveApiTokenKey).not.toHaveBeenCalled()
  })

  it("blocks oversized downloads without creating a URL while keeping copy available", async () => {
    const user = userEvent.setup()
    const createObjectUrl = vi.spyOn(URL, "createObjectURL")
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click")
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "masked-key" },
    ])
    mockBuildKiloCodeExportOutput.mockReturnValueOnce({
      filename: "kilo-settings.json",
      copyPayload: { provider: {}, model: "example/model" },
      downloadPayload: { provider: {}, model: "example/model" },
      downloadJson: "exact oversized JSON",
      isDownloadTooLarge: true,
      itemCount: 1,
      modelCount: 3,
    })

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )
    const download = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.downloadKiloV7Settings",
    })
    await waitFor(() => expect(download).toBeEnabled())
    await user.click(download)

    await screen.findByText(
      "exportTools:kiloCode.messages.settingsFileTooLargeMultiple",
    )
    expectKiloCodeSettingsSizeGuidance("multiple")
    expect(createObjectUrl).not.toHaveBeenCalled()
    expect(clickSpy).not.toHaveBeenCalled()
    expect(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    ).toBeEnabled()
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
        insights: expect.objectContaining({ itemCount: 1, modelCount: 3 }),
      },
    )

    const sitePicker = screen.getByRole("combobox", {
      name: "exportTools:kiloCode.labels.selectedSites",
    })
    await user.click(sitePicker)
    await user.click(await screen.findByRole("option", { name: "Site B" }))
    await waitFor(() => {
      expect(
        screen.queryByText(
          "exportTools:kiloCode.messages.settingsFileTooLargeMultiple",
        ),
      ).not.toBeInTheDocument()
    })
  })

  it("contains invalid site facts as disabled UI state without calling policy", async () => {
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({ id: "bad", name: "Bad", baseUrl: "not a url" }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "masked-key" },
    ])

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["bad"]}
      />,
    )

    expect(
      await screen.findByText("exportTools:kiloCode.messages.invalidProfile"),
    ).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    ).toBeDisabled()
    expect(mockBuildKiloCodeExportOutput).not.toHaveBeenCalled()
  })

  it("contains unavailable native secrets and invalid URL siblings without loading models", async () => {
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "malformed-key",
          name: "Malformed key",
          baseUrl: "https://valid.example.invalid",
        }),
        createDisplayAccount({
          id: "invalid-url",
          name: "Invalid URL",
          baseUrl: "not a url",
        }),
      ],
    })
    mockFetchAccountTokens.mockImplementation(
      async (request: { accountId: string }) => [
        {
          id: 1,
          name: "Default",
          key:
            request.accountId === "malformed-key"
              ? (null as unknown as string)
              : "valid-key",
        },
      ],
    )
    mockResolveApiTokenKey.mockClear()
    mockFetchOpenAICompatibleModelIds.mockClear()

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["malformed-key", "invalid-url"]}
      />,
    )

    expect(
      await screen.findByText("exportTools:kiloCode.messages.invalidProfile"),
    ).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    ).toBeDisabled()
    expect(mockResolveApiTokenKey).toHaveBeenCalledTimes(1)
    expect(mockFetchOpenAICompatibleModelIds).not.toHaveBeenCalled()
    expect(mockBuildKiloCodeExportOutput).not.toHaveBeenCalled()
  })

  it("ignores a stale model result after close and reopen for the same token", async () => {
    let resolveStale: ((modelIds: string[]) => void) | undefined
    let resolveCurrent: ((modelIds: string[]) => void) | undefined
    const staleModels = new Promise<string[]>((resolve) => {
      resolveStale = resolve
    })
    const currentModels = new Promise<string[]>((resolve) => {
      resolveCurrent = resolve
    })
    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValue([
      { id: 1, name: "Default", key: "masked-key" },
    ])
    mockFetchOpenAICompatibleModelIds
      .mockReturnValueOnce(staleModels)
      .mockReturnValueOnce(currentModels)

    const { rerender } = render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )
    await waitFor(() => {
      expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(1)
    })

    rerender(
      <KiloCodeExportDialog
        isOpen={false}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )
    rerender(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )
    await waitFor(() => {
      expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(2)
    })

    await act(async () => {
      resolveStale?.(["stale-model"])
      await staleModels
    })
    expect(screen.queryByText("stale-model")).not.toBeInTheDocument()
    expect(
      screen.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultProvider),
    ).toBeDisabled()

    await act(async () => {
      resolveCurrent?.(["current-model"])
      await currentModels
    })
    await waitFor(() => {
      expect(
        screen.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultModel),
      ).toHaveTextContent("current-model")
    })
  })

  it("copies export configs with resolved full keys instead of masked inventory values", async () => {
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)

    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.test",
        }),
      ],
    })

    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-abcd************wxyz" },
    ])
    mockResolveApiTokenKey.mockResolvedValue("sk-full-secret")

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )

    const copyButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.copyKiloV7Provider",
    })
    await waitFor(() => expect(copyButton).toBeEnabled())

    mockResolveApiTokenKey.mockClear()
    await user.click(copyButton)

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1)
    })

    const copiedPayload = String(writeText.mock.calls[0]?.[0] ?? "")
    expect(copiedPayload).toContain("sk-full-secret")
    expect(copiedPayload).not.toContain("sk-abcd************wxyz")
    expect(screen.queryByText("sk-full-secret")).not.toBeInTheDocument()
    expect(mockResolveApiTokenKey).toHaveBeenCalledTimes(1)
    expectKiloAccountExportActionStarted(
      PRODUCT_ANALYTICS_ACTION_IDS.CopyKiloCodeAccountExportConfig,
    )
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      {
        insights: {
          itemCount: 1,
          modelCount: 1,
          selectedCount: 1,
          kiloCodeExportTarget:
            PRODUCT_ANALYTICS_KILO_CODE_EXPORT_TARGETS.KiloV7,
        },
      },
    )
  })

  it.each([
    {
      failure: "the clipboard environment is missing",
      message: "common:feedback.copyFailed",
    },
    { failure: "resolving export secrets throws", message: "resolve failed" },
  ])(
    "shows copy failure feedback when $failure",
    async ({ failure, message }) => {
      const user = userEvent.setup()

      mockUseAccountData.mockReturnValue({
        enabledAccounts: [],
        enabledDisplayData: [
          createDisplayAccount({
            id: "b",
            name: "Site B",
            baseUrl: "https://b.test",
          }),
        ],
      })

      mockFetchAccountTokens.mockResolvedValueOnce([
        { id: 1, name: "Default", key: "sk-abcd************wxyz" },
      ])
      mockResolveApiTokenKey.mockImplementation(
        async (
          requestOrPayload: unknown | { token?: { key: string } },
          token?: { key: string },
        ) => {
          if (
            requestOrPayload &&
            typeof requestOrPayload === "object" &&
            "token" in requestOrPayload
          ) {
            return (requestOrPayload as { token: { key: string } }).token.key
          }

          return token?.key
        },
      )

      render(
        <KiloCodeExportDialog
          isOpen={true}
          onClose={() => {}}
          initialSelectedSiteIds={["b"]}
        />,
      )

      const copyButton = await screen.findByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      })
      await waitFor(() => expect(copyButton).toBeEnabled())

      if (failure === "the clipboard environment is missing") {
        const previousResolutions = mockResolveApiTokenKey.mock.calls.length
        vi.stubGlobal("navigator", undefined)
        try {
          fireEvent.click(copyButton)
        } finally {
          vi.unstubAllGlobals()
        }
        expect(mockResolveApiTokenKey).toHaveBeenCalledTimes(
          previousResolutions,
        )
      } else {
        mockResolveApiTokenKey.mockRejectedValueOnce(
          new Error("resolve failed"),
        )
        await user.click(copyButton)
      }

      await waitFor(() => {
        expect(toastErrorMock).toHaveBeenCalledWith(message)
      })
      expectKiloAccountExportActionStarted(
        PRODUCT_ANALYTICS_ACTION_IDS.CopyKiloCodeAccountExportConfig,
      )
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
          insights: {
            itemCount: 1,
            modelCount: 1,
            selectedCount: 1,
            kiloCodeExportTarget:
              PRODUCT_ANALYTICS_KILO_CODE_EXPORT_TARGETS.KiloV7,
          },
        },
      )
    },
  )

  it("defaults to Kilo v7 and downloads policy output with resolved full keys", async () => {
    const user = userEvent.setup()
    const createObjectUrl = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:kilo-code-settings")
    const revokeObjectUrl = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {})
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {})

    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.test",
        }),
      ],
    })

    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-abcd************wxyz" },
    ])
    mockResolveApiTokenKey.mockResolvedValue("sk-full-secret")
    mockBuildKiloCodeExportOutput.mockReturnValueOnce({
      filename: "kilo-settings.json",
      copyPayload: { format: "v7-copy" },
      downloadPayload: { format: "v7-download" },
      downloadJson: JSON.stringify({ format: "v7-download" }, null, 2),
      isDownloadTooLarge: false,
      itemCount: 1,
      modelCount: 1,
    })

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )

    const downloadButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.downloadKiloV7Settings",
    })
    await waitFor(() => expect(downloadButton).toBeEnabled())

    expect(
      screen.getByRole("combobox", {
        name: "exportTools:kiloCode.labels.exportTarget",
      }),
    ).toHaveTextContent("exportTools:kiloCode.targets.kiloV7")
    expect(
      screen.queryByText("exportTools:kiloCode.labels.currentApiConfigName"),
    ).not.toBeInTheDocument()
    expect(downloadButton).toHaveAccessibleName(
      "exportTools:kiloCode.actions.downloadKiloV7Settings",
    )
    expectKiloCodeUsageGuidance(KILO_CODE_EXPORT_TARGETS.KiloV7)
    expect(
      screen.queryByText("exportTools:kiloCode.help.kiloV7Description"),
    ).not.toBeInTheDocument()

    await user.click(downloadButton)

    await waitFor(() => {
      expect(createObjectUrl).toHaveBeenCalledTimes(1)
    })

    const blob = createObjectUrl.mock.calls[0]?.[0] as Blob
    const payload = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result ?? ""))
      reader.onerror = () =>
        reject(reader.error ?? new Error("failed to read blob"))
      reader.readAsText(blob)
    })

    expect(mockBuildKiloCodeExportOutput).toHaveBeenCalledWith({
      target: KILO_CODE_EXPORT_TARGETS.KiloV7,
      selections: [
        expect.objectContaining({
          tokenKey: "sk-full-secret",
          selectionId: "b:1",
          discoveredModelIds: ["gpt-4o-mini"],
        }),
      ],
      defaultModel: {
        selectionId: "b:1",
        modelId: "gpt-4o-mini",
      },
    })
    expect(payload).toBe(JSON.stringify({ format: "v7-download" }, null, 2))
    expect(clickSpy).toHaveBeenCalledTimes(1)
    await waitFor(
      () =>
        expect(revokeObjectUrl).toHaveBeenCalledWith("blob:kilo-code-settings"),
      { timeout: 2000 },
    )
    expect(toastSuccessMock).toHaveBeenCalledWith(
      "exportTools:kiloCode.messages.downloadedSettings",
    )
    expectKiloAccountExportActionStarted(
      PRODUCT_ANALYTICS_ACTION_IDS.ExportKiloCodeAccountSettingsFile,
    )
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      {
        insights: {
          itemCount: 1,
          modelCount: 1,
          selectedCount: 1,
          kiloCodeExportTarget:
            PRODUCT_ANALYTICS_KILO_CODE_EXPORT_TARGETS.KiloV7,
        },
      },
    )

    clickSpy.mockRestore()
    revokeObjectUrl.mockRestore()
    createObjectUrl.mockRestore()
  })

  it("lets each V7 account provider choose a protocol without refetching models", async () => {
    const user = userEvent.setup()

    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.test",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-test" },
    ])
    mockBuildKiloCodeExportOutput.mockReturnValueOnce({
      filename: "kilo-settings.json",
      copyPayload: { format: "v7-copy" },
      downloadPayload: { format: "v7-download" },
      downloadJson: JSON.stringify({ format: "v7-download" }, null, 2),
      isDownloadTooLarge: false,
      itemCount: 1,
      modelCount: 1,
    })

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )

    const copyButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.copyKiloV7Provider",
    })
    await waitFor(() => expect(copyButton).toBeEnabled())

    const provider = screen.getByRole("group", {
      name: "Site B - Default",
    })
    const protocol = within(provider).getByRole("combobox", {
      name: "Site B - Default exportTools:kiloCode.labels.providerProtocol",
    })
    expect(protocol).toHaveTextContent(
      "exportTools:kiloCode.protocols.openAICompatible",
    )

    const modelFetchCount = mockFetchOpenAICompatibleModelIds.mock.calls.length
    await user.click(protocol)
    await user.click(
      await screen.findByRole("option", {
        name: "exportTools:kiloCode.protocols.anthropicMessages",
      }),
    )

    expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(
      modelFetchCount,
    )
    expect(protocol).toHaveTextContent(
      "exportTools:kiloCode.protocols.anthropicMessages",
    )

    await user.click(copyButton)
    await waitFor(() =>
      expect(mockBuildKiloCodeExportOutput).toHaveBeenCalled(),
    )
    expect(mockBuildKiloCodeExportOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({
        selections: [
          expect.objectContaining({ protocol: "anthropic-messages" }),
        ],
      }),
    )
  })

  it("keeps protocol changes isolated across V7 account providers", async () => {
    const user = userEvent.setup()

    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "account-a",
          name: "Site A",
          baseUrl: "https://a.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "First", key: "sk-first" },
      { id: 2, name: "Second", key: "sk-second" },
    ])

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
        initialSelectedTokenIdsBySite={{ "account-a": ["1", "2"] }}
      />,
    )

    const firstProviderName = "Site A - First"
    const secondProviderName = "Site A - Second"
    await waitFor(() => {
      expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(2)
    })

    await chooseProviderProtocol(user, firstProviderName, "anthropicMessages")

    expect(
      within(screen.getByRole("group", { name: firstProviderName })).getByRole(
        "combobox",
        {
          name: `${firstProviderName} exportTools:kiloCode.labels.providerProtocol`,
        },
      ),
    ).toHaveTextContent("exportTools:kiloCode.protocols.anthropicMessages")
    expect(
      within(screen.getByRole("group", { name: secondProviderName })).getByRole(
        "combobox",
        {
          name: `${secondProviderName} exportTools:kiloCode.labels.providerProtocol`,
        },
      ),
    ).toHaveTextContent("exportTools:kiloCode.protocols.openAICompatible")

    await chooseProviderProtocol(user, secondProviderName, "openAIResponses")
    await user.click(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    )

    await waitFor(() =>
      expect(mockBuildKiloCodeExportOutput).toHaveBeenCalled(),
    )
    expect(mockBuildKiloCodeExportOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({
        selections: expect.arrayContaining([
          expect.objectContaining({
            selectionId: "account-a:1",
            protocol: "anthropic-messages",
          }),
          expect.objectContaining({
            selectionId: "account-a:2",
            protocol: "openai-responses",
          }),
        ]),
      }),
    )
  })

  it("preserves V7 protocols across target changes and resets them after reopening", async () => {
    const user = userEvent.setup()

    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "account-a",
          name: "Site A",
          baseUrl: "https://a.example.invalid",
        }),
      ],
    })
    const token = { id: 1, name: "Default", key: "sk-test" }
    mockFetchAccountTokens.mockResolvedValueOnce([token])

    const { rerender } = render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
      />,
    )

    const providerName = "Site A - Default"
    const protocolName = `${providerName} exportTools:kiloCode.labels.providerProtocol`
    const protocol = await within(
      await screen.findByRole("group", { name: providerName }),
    ).findByRole("combobox", { name: protocolName })
    await chooseProviderProtocol(user, providerName, "anthropicMessages")
    expect(protocol).toHaveTextContent(
      "exportTools:kiloCode.protocols.anthropicMessages",
    )

    await chooseKiloCodeExportTarget(user, "legacy")
    expect(
      screen.queryByRole("combobox", { name: protocolName }),
    ).not.toBeInTheDocument()
    await chooseKiloCodeExportTarget(user, "kiloV7")
    expect(
      screen.getByRole("combobox", { name: protocolName }),
    ).toHaveTextContent("exportTools:kiloCode.protocols.anthropicMessages")

    rerender(
      <KiloCodeExportDialog
        isOpen={false}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
      />,
    )
    await waitFor(() => {
      expect(
        screen.queryByRole("combobox", { name: protocolName }),
      ).not.toBeInTheDocument()
    })

    mockFetchAccountTokens.mockResolvedValueOnce([token])
    rerender(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
      />,
    )

    expect(
      await screen.findByRole("combobox", { name: protocolName }),
    ).toHaveTextContent("exportTools:kiloCode.protocols.openAICompatible")
  })

  it("drops a delayed account export when its provider protocol changes", async () => {
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    let resolveSecret: (value: string) => void = () => {}
    const delayedSecret = new Promise<string>((resolve) => {
      resolveSecret = resolve
    })

    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "account-a",
          name: "Site A",
          baseUrl: "https://a.example.invalid",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-masked********" },
    ])

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["account-a"]}
      />,
    )

    const copyButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.copyKiloV7Provider",
    })
    await waitFor(() => expect(copyButton).toBeEnabled())
    mockResolveApiTokenKey.mockClear()
    mockResolveApiTokenKey.mockReturnValueOnce(delayedSecret)

    await user.click(copyButton)
    await waitFor(() => expect(mockResolveApiTokenKey).toHaveBeenCalledTimes(1))
    await chooseProviderProtocol(user, "Site A - Default", "anthropicMessages")

    resolveSecret("sk-full-secret")
    await delayedSecret
    await act(async () => {})

    expect(writeText).not.toHaveBeenCalled()
    expect(toastSuccessMock).not.toHaveBeenCalled()
    expect(completeProductAnalyticsActionMock).not.toHaveBeenCalled()
  })

  it("switches to legacy policy output without refetching or resolving another secret", async () => {
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:legacy")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    let downloadedFilename = ""
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadedFilename = this.download
    })

    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.test",
        }),
      ],
    })
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-masked********" },
    ])
    mockResolveApiTokenKey.mockResolvedValue("sk-full-secret")

    const { rerender } = render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )

    const targetSelect = await screen.findByRole("combobox", {
      name: "exportTools:kiloCode.labels.exportTarget",
    })
    const downloadButton = screen.getByRole("button", {
      name: "exportTools:kiloCode.actions.downloadKiloV7Settings",
    })
    await waitFor(() => expect(downloadButton).toBeEnabled())

    const tokenFetchCount = mockFetchAccountTokens.mock.calls.length
    const modelFetchCount = mockFetchOpenAICompatibleModelIds.mock.calls.length
    mockResolveApiTokenKey.mockClear()

    await user.click(targetSelect)
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument()
    await user.click(
      await screen.findByRole("option", {
        name: "exportTools:kiloCode.targets.legacy",
      }),
    )

    expect(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyLegacyApiConfigs",
      }),
    ).toBeVisible()
    expect(downloadButton).toHaveAccessibleName(
      "exportTools:kiloCode.actions.downloadLegacySettings",
    )
    expectKiloCodeUsageGuidance(KILO_CODE_EXPORT_TARGETS.Legacy)
    expect(
      screen.getByText("exportTools:kiloCode.labels.currentApiConfigName"),
    ).toBeVisible()
    expect(
      screen.queryByText("exportTools:kiloCode.help.legacyDescription"),
    ).not.toBeInTheDocument()

    expect(mockFetchAccountTokens).toHaveBeenCalledTimes(tokenFetchCount)
    expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledTimes(
      modelFetchCount,
    )
    expect(mockResolveApiTokenKey).not.toHaveBeenCalled()

    await user.click(
      screen.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyLegacyApiConfigs",
      }),
    )
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(toastSuccessMock).toHaveBeenCalledWith(
      "exportTools:kiloCode.messages.copiedExportConfig",
    )
    expect(JSON.parse(String(writeText.mock.calls[0]?.[0]))).toEqual({
      target: KILO_CODE_EXPORT_TARGETS.Legacy,
      selections: [expect.objectContaining({ tokenKey: "sk-full-secret" })],
    })

    await user.click(downloadButton)
    await waitFor(() =>
      expect(downloadedFilename).toBe("kilo-code-settings.json"),
    )
    expect(mockBuildKiloCodeExportOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({ target: KILO_CODE_EXPORT_TARGETS.Legacy }),
    )
    expect(mockResolveApiTokenKey).toHaveBeenCalledTimes(2)
    expect(completeProductAnalyticsActionMock).toHaveBeenLastCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      {
        insights: expect.objectContaining({
          kiloCodeExportTarget:
            PRODUCT_ANALYTICS_KILO_CODE_EXPORT_TARGETS.Legacy,
        }),
      },
    )

    const tokenFetchCountBeforeReopen = mockFetchAccountTokens.mock.calls.length
    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-masked********" },
    ])
    rerender(
      <KiloCodeExportDialog
        isOpen={false}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )
    rerender(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )
    await waitFor(() => {
      expect(mockFetchAccountTokens).toHaveBeenCalledTimes(
        tokenFetchCountBeforeReopen + 1,
      )
    })
    expect(
      screen.getByRole("combobox", {
        name: "exportTools:kiloCode.labels.exportTarget",
      }),
    ).toHaveTextContent("exportTools:kiloCode.targets.kiloV7")
  })

  it("tracks download completion failure when resolving export secrets throws", async () => {
    const user = userEvent.setup()

    mockUseAccountData.mockReturnValue({
      enabledAccounts: [],
      enabledDisplayData: [
        createDisplayAccount({
          id: "b",
          name: "Site B",
          baseUrl: "https://b.test",
        }),
      ],
    })

    mockFetchAccountTokens.mockResolvedValueOnce([
      { id: 1, name: "Default", key: "sk-abcd************wxyz" },
    ])
    mockResolveApiTokenKey
      .mockResolvedValueOnce("sk-full-secret")
      .mockRejectedValueOnce(new Error("resolve failed"))

    render(
      <KiloCodeExportDialog
        isOpen={true}
        onClose={() => {}}
        initialSelectedSiteIds={["b"]}
      />,
    )

    const downloadButton = await screen.findByRole("button", {
      name: "exportTools:kiloCode.actions.downloadKiloV7Settings",
    })
    await waitFor(() => expect(downloadButton).toBeEnabled())

    await user.click(downloadButton)

    expectKiloAccountExportActionStarted(
      PRODUCT_ANALYTICS_ACTION_IDS.ExportKiloCodeAccountSettingsFile,
    )
    await waitFor(() => {
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
          insights: {
            itemCount: 1,
            modelCount: 1,
            selectedCount: 1,
            kiloCodeExportTarget:
              PRODUCT_ANALYTICS_KILO_CODE_EXPORT_TARGETS.KiloV7,
          },
        },
      )
    })
  })
})
