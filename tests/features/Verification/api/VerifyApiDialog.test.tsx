import { act, renderHook } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { http, HttpResponse } from "msw"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { browser } from "wxt/browser"

import { SITE_TYPES } from "~/constants/siteType"
import { createAccountSource } from "~/features/ModelList/catalog/modelManagementSources"
import { useBatchVerificationHistory } from "~/features/ModelList/verification/useBatchVerificationHistory"
import { VerifyApiDialog } from "~/features/Verification/api"
import { getCliRetries } from "~/features/Verification/api/cliRetry"
import {
  createIdleProbe,
  projectAccountProbes,
} from "~/features/Verification/api/probeState"
import { useAccountVerificationRuntimeKeys } from "~/features/Verification/api/useAccountVerificationRuntimeKeys"
import { useVerifyApiDialogViewModel } from "~/features/Verification/api/useVerifyApiDialogViewModel"
import enVerification from "~/locales/en/aiApiVerification.json"
import enCommon from "~/locales/en/common.json"
import {
  buildAccountKeyResourceRuntimeKey,
  buildServiceCredentialRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import type { AccountRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { buildApioneCatalog } from "~/services/apiAdapters/apione/modelCatalog"
import * as siteCapabilities from "~/services/apiAdapters/registry"
import { parseSquare } from "~/services/apiService/apione/catalog"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FAILURE_STAGES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import {
  API_TYPES,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification"
import {
  API_VERIFICATION_REQUEST_PROFILES,
  API_VERIFICATION_MODES as MODE,
  API_VERIFICATION_PROBE_IDS as PROBE,
  API_VERIFICATION_PROBE_STATUSES as STATUS,
} from "~/services/verification/aiApiVerification/types"
import {
  createAccountModelVerificationHistoryTarget,
  createVerificationHistorySummary,
  verificationResultHistoryStorage,
} from "~/services/verification/verificationResultHistory"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { serveFingerprintDownloads } from "~~/tests/services/modelQuality/fingerprintFixtures"
import {
  buildApioneRuntimeKey,
  buildNewApiRuntimeKey,
} from "~~/tests/test-utils/accountKeyFixtures"
import { buildCompleteTodayStatsAvailability } from "~~/tests/test-utils/accountTodayStats"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"
import { requireHistoryTarget } from "~~/tests/test-utils/history"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"
import { buildNewApiToken } from "~~/tests/test-utils/newApiToken"
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"
import { stubVerificationOwnerStoresUnavailable } from "~~/tests/test-utils/verificationOwnerStores"
import {
  getVerificationHeader,
  mockVerificationWorkspaceLayout,
} from "~~/tests/test-utils/verificationWorkspace"

const {
  mockFetchAccountTokens,
  mockFetchDisplayAccountRuntimeKeys,
  mockResolveDisplayAccountRuntimeKeySecret,
  mockResolveTokenKey,
  mockStartProductAnalyticsAction,
  mockCompleteProductAnalyticsAction,
} = vi.hoisted(() => ({
  mockFetchAccountTokens: vi.fn(),
  mockFetchDisplayAccountRuntimeKeys: vi.fn(),
  mockResolveDisplayAccountRuntimeKeySecret: vi.fn(),
  mockResolveTokenKey: vi.fn(),
  mockStartProductAnalyticsAction: vi.fn(),
  mockCompleteProductAnalyticsAction: vi.fn(),
}))

vi.mock("~/services/apiAdapters/registry", () => ({
  getSiteTypeCapabilities: () => ({
    account: {
      keyResourceManagement: {
        inventorySecretAvailability: "recoverable",
        open: vi.fn(),
      },
    },
  }),
}))

vi.mock(
  "~/services/accounts/utils/apiServiceRequest",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/accounts/utils/apiServiceRequest")
      >()
    const fixtures = await import("~~/tests/test-utils/accountKeyFixtures")
    const runtimeKeyHelpers = await vi.importActual<
      typeof import("~/services/accounts/keys/accountRuntimeKeys")
    >("~/services/accounts/keys/accountRuntimeKeys")

    const toRuntimeKeys = async (account: any) => {
      const runtimeKeys = await mockFetchDisplayAccountRuntimeKeys(account)
      if (runtimeKeys !== undefined) return runtimeKeys

      const tokens = await mockFetchAccountTokens(account)
      return tokens.map((token: any) =>
        fixtures.buildNewApiRuntimeKey(account, token),
      )
    }

    return {
      ...actual,
      fetchDisplayAccountRuntimeKeys: (...args: unknown[]) =>
        toRuntimeKeys(args[0]),
      resolveDisplayAccountRuntimeKeySecret: async (...args: unknown[]) => {
        const resolvedRuntimeKey =
          await mockResolveDisplayAccountRuntimeKeySecret(...args)
        if (resolvedRuntimeKey !== undefined) return resolvedRuntimeKey

        const [account, runtimeKey, options] = args as [
          any,
          AccountRuntimeKey,
          { abortSignal?: AbortSignal } | undefined,
        ]
        if (runtimeKeyHelpers.isAccountKeyResourceRuntimeKey(runtimeKey)) {
          const resolvedKey = await mockResolveTokenKey({
            request: {
              baseUrl: account.baseUrl,
              accountId: account.id,
              abortSignal: options?.abortSignal,
            },
            token: { id: runtimeKey.legacyTokenId, key: runtimeKey.secret },
          })
          return runtimeKeyHelpers.formatAccountRuntimeKeySecretForSite({
            ...runtimeKey,
            secret: resolvedKey,
          })
        }

        return runtimeKey
      },
    }
  },
)

vi.mock("~/services/productAnalytics/actions", () => ({
  resolveProductAnalyticsErrorCategoryFromError: (error: unknown) =>
    error &&
    typeof error === "object" &&
    (error as { statusCode?: unknown }).statusCode === 401
      ? PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth
      : PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
  startProductAnalyticsAction: (...args: unknown[]) =>
    mockStartProductAnalyticsAction(...args),
}))

const mockRunApiVerificationProbe = vi.fn()
const mockProbeDefinitions = vi.fn()
const mockRunPelicanTest = vi.fn()

vi.mock("~/services/verification/modelQuality/pelican", () => ({
  runPelicanTest: (...args: unknown[]) => mockRunPelicanTest(...args),
}))

vi.mock("~/services/verification/aiApiVerification", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("~/services/verification/aiApiVerification")
    >()
  return {
    ...original,
    getProbesForModality: (
      modality: Parameters<typeof original.getProbesForModality>[0],
      apiType: Parameters<typeof original.getProbesForModality>[1],
    ) =>
      (modality === undefined ||
      modality === original.MODEL_TEST_MODALITIES.Text
        ? mockProbeDefinitions(apiType)
        : undefined) ?? original.getProbesForModality(modality, apiType),
  }
})

vi.mock(
  "~/services/verification/aiApiVerification/apiVerificationService",
  () => ({
    runApiVerificationProbe: (...args: unknown[]) =>
      mockRunApiVerificationProbe(...args),
  }),
)

describe("VerifyApiDialog", () => {
  it("locks the Responses action until the other account probe finishes", async () => {
    const user = userEvent.setup()
    mockFetchAccountTokens.mockResolvedValue([
      buildNewApiToken({ key: "synthetic-key" }),
    ])
    const pending = createDeferred<ApiVerificationProbeResult>()
    mockRunApiVerificationProbe
      .mockResolvedValueOnce({
        id: PROBE.TextGeneration,
        mode: MODE.Streaming,
        status: STATUS.Fail,
        latencyMs: 1,
        input: { apiType: API_TYPES.OPENAI_COMPATIBLE },
        summaryParams: { status: 400 },
        summary: "仅开放 OpenAI Responses 协议（/v1/responses）",
      })
      .mockReturnValueOnce(pending.promise)
    render(
      <VerifyApiDialog
        isOpen
        onClose={vi.fn()}
        account={buildDisplaySiteData()}
        initialModelId="gpt-first"
      />,
    )
    const text = within(
      await screen.findByTestId(`verify-probe-${PROBE.TextGeneration}`),
    )
    const run = text.getByRole("button", { name: /actions.runOne/ })
    await waitFor(() => expect(run).toBeEnabled())
    await user.click(run)
    await user.click(
      text.getByRole("button", { name: /probes.text-generation/ }),
    )
    const change = await screen.findByRole("button", {
      name: /responsesOnly.switch/,
    })
    await user.click(
      within(screen.getByTestId(`verify-probe-${PROBE.ToolCalling}`)).getByRole(
        "button",
        { name: /actions.runOne/ },
      ),
    )
    await waitFor(() => expect(change).toBeDisabled())
    await act(async () => {
      pending.resolve({
        id: PROBE.ToolCalling,
        status: STATUS.Pass,
        latencyMs: 1,
        summary: "OK",
      })
    })
    await waitFor(() => expect(change).toBeEnabled())
    await user.click(change)
    expect(
      screen.getByRole("combobox", { name: /meta.apiType/ }),
    ).toHaveTextContent(/apiTypes.openai$/)
    expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2)
  })

  it("locks the model in an idle test while another single probe is running", async () => {
    const user = userEvent.setup()
    const i18n = await createResourceTestI18n({
      en: { aiApiVerification: enVerification, common: enCommon },
    })
    mockFetchAccountTokens.mockResolvedValue([
      buildNewApiToken({ key: "synthetic-key" }),
    ])
    const pending = createDeferred<ApiVerificationProbeResult>()
    mockRunApiVerificationProbe.mockReturnValue(pending.promise)
    render(
      <I18nextProvider i18n={i18n}>
        <VerifyApiDialog
          isOpen
          onClose={vi.fn()}
          account={buildDisplaySiteData()}
          initialModelId="gpt-first"
        />
      </I18nextProvider>,
    )
    const row = await screen.findByTestId("verify-probe-text-generation")
    const run = within(row).getByRole("button", { name: "Run" })
    await waitFor(() => expect(run).toBeEnabled())
    await user.click(run)
    await waitFor(() =>
      expect(mockRunApiVerificationProbe).toHaveBeenCalledOnce(),
    )
    await user.click(
      screen.getByRole("button", {
        name: "Tool/function calling",
      }),
    )
    const detail = screen
      .getByRole("textbox", {
        name: "Tool/function calling prompt",
      })
      .closest("[data-verification-detail]")!
    expect(
      within(detail as HTMLElement).getByRole("button", {
        name: "Model",
      }),
    ).toBeDisabled()
    await act(async () => {
      pending.resolve({
        id: "text-generation",
        status: "pass",
        latencyMs: 1,
        summary: "Finished",
      })
    })
    expect(
      within(detail as HTMLElement).getByRole("button", {
        name: "Model",
      }),
    ).toBeEnabled()
  })
  it("enables testing after retry retrieves a usable runtime key", async () => {
    const account = buildDisplaySiteData()
    const runtime = buildNewApiRuntimeKey(
      account,
      buildNewApiToken({ key: "synthetic-runtime-key", status: 1 }),
    )
    mockFetchDisplayAccountRuntimeKeys
      .mockRejectedValueOnce(new Error("Unavailable"))
      .mockResolvedValue([runtime])
    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: { isOpen: true, account, initialModelId: "test-model" },
    })
    await waitFor(() => expect(result.current.runtimeKeysLoadFailed).toBe(true))
    expect(result.current.canRunAll).toBe(false)
    await act(async () => {
      await result.current.reloadRuntimeKeys()
    })
    expect(result.current.runtimeKeysLoadFailed).toBe(false)
    expect(result.current.selectedRuntimeKey?.id).toBe(runtime.id)
    expect(result.current.canRunAll).toBe(true)
    expect(result.current.tools.contextCapacity?.canRun).toBe(true)
  })
  it("distinguishes runtime-key loading failure from an empty inventory and retries it", async () => {
    const user = userEvent.setup()
    const i18n = await createResourceTestI18n({
      en: { aiApiVerification: enVerification, common: enCommon },
    })
    const first = createDeferred<void>()
    mockFetchDisplayAccountRuntimeKeys
      .mockImplementationOnce(async () => {
        await first.promise
        throw new Error("Unavailable")
      })
      .mockResolvedValue([])
    render(
      <I18nextProvider i18n={i18n}>
        <VerifyApiDialog
          isOpen
          onClose={vi.fn()}
          account={buildDisplaySiteData()}
          initialModelId="test-model"
        />
      </I18nextProvider>,
    )
    await act(async () => first.resolve())
    const failure = screen.getByText(
      "Could not load API keys. Retry to retrieve the key list.",
    )
    expect(failure).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Retry" }))
    expect(
      await screen.findByText(
        "Select an API key in configuration to run tests.",
      ),
    ).toBeVisible()
    expect(failure).not.toBeInTheDocument()
    expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledTimes(2)
  })
  it("explains missing runtime keys and opens configuration with a management destination", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900)
    const user = userEvent.setup()
    const i18n = await createResourceTestI18n({
      en: { aiApiVerification: enVerification, common: enCommon },
    })
    const initial = createDeferred<AccountRuntimeKey[]>()
    mockFetchDisplayAccountRuntimeKeys.mockReturnValueOnce(initial.promise)
    const onManageModelKey = vi.fn()
    render(
      <I18nextProvider i18n={i18n}>
        <VerifyApiDialog
          isOpen
          onClose={vi.fn()}
          account={buildDisplaySiteData()}
          initialModelId="test-model"
          onManageModelKey={onManageModelKey}
        />
      </I18nextProvider>,
    )
    await act(async () => initial.resolve([]))
    expect(
      screen.getByText("Select an API key in configuration to run tests."),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "Expand configuration" }),
    )
    const manage = await screen.findByRole("button", {
      name: enVerification.verifyDialog.actions.manageModelKey,
    })
    expect(manage).toBeVisible()
    await user.click(manage)
    expect(onManageModelKey).toHaveBeenCalledOnce()
  })
  afterEach(() => vi.restoreAllMocks())

  beforeEach(async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1440)
    mockVerificationWorkspaceLayout()

    // This suite passes accounts in as props instead of persisting them, so the
    // orphan sweep must not read the empty owner stores as "every owner is gone".
    stubVerificationOwnerStoresUnavailable()

    // Prevent cross-test leakage from `mockResolvedValueOnce` and call counts.
    mockFetchAccountTokens.mockReset()
    mockFetchDisplayAccountRuntimeKeys.mockReset()
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue(undefined)
    mockResolveDisplayAccountRuntimeKeySecret.mockReset()
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(undefined)
    mockResolveTokenKey.mockReset()
    mockResolveTokenKey.mockImplementation(
      async ({ token }: { token: { key: string } }) => token.key,
    )
    mockRunApiVerificationProbe.mockReset()
    mockProbeDefinitions.mockReset()
    mockStartProductAnalyticsAction.mockReset()
    mockCompleteProductAnalyticsAction.mockReset()
    mockStartProductAnalyticsAction.mockReturnValue({
      complete: mockCompleteProductAnalyticsAction,
    })
    await verificationResultHistoryStorage.clearAllData()
    mockRunPelicanTest.mockReset()
  })

  it("checks the selected runtime credential only on demand and discloses IDs without another call", async () => {
    const url = await import("~/utils/browser/extensionResourceUrl")
    vi.spyOn(url, "getExtensionResourceUrl").mockImplementation(
      (path) => "https://extension.invalid/" + path,
    )
    serveFingerprintDownloads()
    const user = userEvent.setup()
    const account = buildDisplaySiteData({
      baseUrl: "https://authenticity.example.invalid",
    })
    const key = buildNewApiRuntimeKey(
      account,
      buildNewApiToken({ key: "sk-runtime" }),
    )
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
    const auth: string[] = []
    server.use(
      http.get(account.baseUrl + "/v1/models", () =>
        HttpResponse.json({ data: [{ id: "gpt-4o" }] }),
      ),
      http.post(account.baseUrl + "/v1/chat/completions", ({ request }) => {
        auth.push(request.headers.get("Authorization")!)
        return HttpResponse.json({
          model: "gpt-4",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "OK" },
              finish_reason: "stop",
            },
          ],
        })
      }),
    )
    render(
      <VerifyApiDialog
        isOpen
        onClose={vi.fn()}
        account={account}
        initialModelId="gpt-4o"
      />,
    )
    await user.click(
      await screen.findByRole("button", { name: /identity\.title$/ }),
    )
    const run = await screen.findByRole("button", { name: /identity\.run$/ })
    expect(await screen.findByText(/identity\.fixedMode$/)).toBeVisible()
    await waitFor(() => expect(run).toBeEnabled())
    expect(auth).toHaveLength(0)
    await user.click(run)
    await waitFor(
      () => expect(auth).toEqual(Array(3).fill("Bearer sk-runtime")),
      { timeout: 10000 },
    )
    const disclosure = await screen.findByText(/identity\.details$/)
    expect(screen.queryByText("gpt-4")).not.toBeInTheDocument()
    await user.click(disclosure)
    expect(await screen.findByText(/identity\.hideDetails$/)).toBeVisible()
    expect(screen.getByText("gpt-4")).toBeVisible()
    expect(screen.queryByText(/identity\.declaration$/)).not.toBeInTheDocument()
    expect(auth).toHaveLength(3)
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
  })

  it("prefers a text fallback from key suggestions and distinguishes them from a protocol list", async () => {
    const account = buildDisplaySiteData()
    const key = buildNewApiRuntimeKey(account, buildNewApiToken())
    const suggestedKey = {
      ...key,
      modelAccess: {
        ...key.modelAccess,
        suggestedModelIds: ["text-embedding-3-small", "gpt-5"],
      },
    }
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([suggestedKey])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(suggestedKey)
    mockRunApiVerificationProbe.mockResolvedValue({
      id: "text-generation",
      status: "pass",
      latencyMs: 1,
      summary: "OK",
    })
    render(<VerifyApiDialog isOpen onClose={vi.fn()} account={account} />)
    const user = userEvent.setup()
    const row = await screen.findByTestId("verify-probe-text-generation")
    const run = within(row).getByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runOne",
    })
    await waitFor(() => expect(run).toBeEnabled())
    await user.click(run)
    await waitFor(() =>
      expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
        expect.objectContaining({ fallbackModelId: "gpt-5" }),
      ),
    )
    const model = screen.getByRole("textbox", {
      name: "aiApiVerification:verifyDialog.meta.model",
    })
    await user.clear(model)
    await user.type(model, "custom")
    expect(await screen.findByText(/modelCheck.notSuggested/)).toBeVisible()
    expect(screen.queryByText(/modelCheck.missing/)).toBeNull()
    expect(
      screen.getByRole("button", { name: /modelCheck.check/ }),
    ).toBeEnabled()
    await user.clear(model)
    await user.type(model, "gpt-5")
    const suggestion = await screen.findByText(/modelCheck.suggested/)
    expect(suggestion).toBeVisible()
    expect(suggestion.closest('[role="status"]')).toHaveAttribute(
      "data-tone",
      "info",
    )
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "models",
      status: "pass",
      latencyMs: 1,
      summary: "Models found",
      output: { modelIdsPreview: ["other"] },
    })
    await user.click(screen.getByRole("button", { name: /modelCheck.check/ }))
    expect(await screen.findByText(/modelCheck.missing/)).toBeVisible()
    expect(model).toHaveValue("gpt-5")
  })

  it("labels carried key suggestions without offering an unavailable model list probe", async () => {
    const user = userEvent.setup()
    const account = buildDisplaySiteData()
    const key = buildNewApiRuntimeKey(account, buildNewApiToken())
    key.modelAccess = { ...key.modelAccess, suggestedModelIds: ["gpt-5"] }
    mockProbeDefinitions.mockReturnValue([
      { id: "text-generation", requiresModelId: true },
    ])
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    render(
      <VerifyApiDialog
        isOpen
        onClose={vi.fn()}
        account={account}
        initialModelId="gpt-5"
      />,
    )
    const apiType = await screen.findByRole("combobox", {
      name: /meta.apiType$/,
    })
    await waitFor(() =>
      expect(
        screen.getByRole("combobox", { name: /meta.runtimeKey$/ }),
      ).toBeEnabled(),
    )
    expect(screen.queryByText(/modelCheck.suggested/)).toBeNull()
    await user.click(apiType)
    await user.click(
      await screen.findByRole("option", { name: /apiTypes.anthropic$/ }),
    )
    expect(await screen.findByText(/modelCheck.suggested/)).toBeVisible()
    expect(
      screen.queryByRole("button", { name: /modelCheck.check/ }),
    ).toBeNull()
  })

  it("keeps the initial embedding target for requests and history when the field is cleared", async () => {
    const account = buildDisplaySiteData()
    const initialModelId = "text-embedding-3-small"
    const key = buildNewApiRuntimeKey(account, buildNewApiToken())
    key.modelAccess = {
      ...key.modelAccess,
      suggestedModelIds: [initialModelId, "gpt-5"],
    }
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
    mockRunApiVerificationProbe.mockResolvedValue({
      id: "embedding",
      status: "pass",
      latencyMs: 1,
      summary: "Embedded",
    })
    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: { isOpen: true, account, initialModelId },
    })
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeTruthy())
    act(() => result.current.setModelId(""))
    expect(result.current.modelModality).toBe("embedding")
    act(() => result.current.runSingleProbe("embedding"))
    await waitFor(() => expect(result.current.persistedSummary).toBeTruthy())
    expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
      expect.objectContaining({
        probeId: "embedding",
        modelId: initialModelId,
      }),
    )
    expect(result.current.persistedSummary).toMatchObject({
      target: createAccountModelVerificationHistoryTarget(
        account.id,
        initialModelId,
      ),
      resolvedModelId: initialModelId,
    })
  })

  it("skips model-dependent requests in both single and batch runs after clearing a model without a key hint", async () => {
    const account = buildDisplaySiteData()
    const key = buildNewApiRuntimeKey(account, buildNewApiToken())
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
    mockProbeDefinitions.mockReturnValue([
      { id: "text-generation", requiresModelId: true },
    ])
    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: { isOpen: true, account, initialModelId: "gpt-5" },
    })
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeTruthy())
    act(() => result.current.setModelId(""))
    await act(async () => result.current.runSingleProbe("text-generation"))
    await act(async () => {
      await result.current.runAll()
    })
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    expect(mockResolveDisplayAccountRuntimeKeySecret).not.toHaveBeenCalled()
  })

  it.each(["edit", "switch"])(
    "accepts account catalog results only for the current selection after %s",
    async (action) => {
      const account = buildDisplaySiteData()
      const key = buildNewApiRuntimeKey(account, buildNewApiToken())
      const pending = createDeferred<ApiVerificationProbeResult>()
      mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
      mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
      mockRunApiVerificationProbe.mockReturnValueOnce(pending.promise)
      const { result } = renderHook(useVerifyApiDialogViewModel, {
        initialProps: {
          isOpen: true,
          account,
          initialModelId: action === "edit" ? "gpt-5" : "",
        },
      })
      await waitFor(() =>
        expect(result.current.selectedRuntimeKey).toBeTruthy(),
      )
      act(() => result.current.setModelId(""))
      act(() => result.current.runSingleProbe("models"))
      await waitFor(() =>
        expect(mockRunApiVerificationProbe).toHaveBeenCalledOnce(),
      )
      act(() => {
        if (action === "edit") result.current.setModelId("manual")
        else result.current.setApiType(API_TYPES.ANTHROPIC)
      })
      await act(async () => {
        pending.resolve({
          id: "models",
          status: "pass",
          latencyMs: 1,
          summary: "Catalog returned",
          output: { modelIdsPreview: ["from-probe"] },
        })
      })
      if (action === "edit") {
        await waitFor(() =>
          expect(result.current.persistedSummary?.resolvedModelId).toBe(
            "manual",
          ),
        )
        expect(result.current.modelId).toBe("manual")
      } else {
        expect(result.current.modelId).toBe("")
        expect(result.current.hasAnyResult).toBe(false)
      }
    },
  )

  it.each([
    { ids: ["text-embedding-3-small", "gpt-5"], expected: "gpt-5" },
    { ids: [], expected: "" },
  ])(
    "fills an empty account model only when discovery provides a default (%j)",
    async ({ ids, expected }) => {
      const account = buildDisplaySiteData()
      const key = buildNewApiRuntimeKey(account, buildNewApiToken())
      mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
      mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
      mockRunApiVerificationProbe.mockResolvedValue({
        id: "models",
        status: "pass",
        latencyMs: 1,
        summary: "Models found",
        output: { modelIdsPreview: ids },
      })
      render(<VerifyApiDialog isOpen onClose={vi.fn()} account={account} />)
      const models = await screen.findByTestId("verify-probe-models")
      const run = within(models).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      })
      await waitFor(() => expect(run).toBeEnabled())
      await userEvent.setup().click(run)
      await waitFor(() =>
        expect(getVerificationHeader(models)).toHaveTextContent("Models found"),
      )
      await waitFor(() =>
        expect(
          screen.getByRole("textbox", {
            name: "aiApiVerification:verifyDialog.meta.model",
          }),
        ).toHaveValue(expected),
      )
    },
  )

  it.each([{ ids: [] }, { ids: ["first-only"] }])(
    "preserves manual input while the account catalog loads (%j)",
    async ({ ids }) => {
      const user = userEvent.setup()
      const account = buildDisplaySiteData()
      const key = buildNewApiRuntimeKey(account, buildNewApiToken())
      const pending = createDeferred<ApiVerificationProbeResult>()
      mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
      mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
      mockRunApiVerificationProbe.mockReturnValueOnce(pending.promise)
      render(<VerifyApiDialog isOpen onClose={vi.fn()} account={account} />)
      const row = await screen.findByTestId("verify-probe-models")
      const run = within(row).getByRole("button", { name: /actions.runOne/ })
      await waitFor(() => expect(run).toBeEnabled())
      await user.click(run)
      const input = screen.getByRole("textbox", { name: /meta.model$/ })
      await user.type(input, "manual")
      await act(async () => {
        pending.resolve({
          id: "models",
          status: "pass",
          latencyMs: 1,
          summary: "Catalog returned",
          output: { modelIdsPreview: ids },
        })
      })
      expect(
        await screen.findByText(
          ids.length ? /modelCheck.missing/ : /modelCheck.empty/,
        ),
      ).toBeVisible()
      expect(input).toHaveValue("manual")
    },
  )

  it("offers the previous protocol model in the account prompt without duplicating it", async () => {
    const user = userEvent.setup()
    const account = buildDisplaySiteData()
    const key = buildNewApiRuntimeKey(account, buildNewApiToken())
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    render(
      <VerifyApiDialog
        isOpen
        onClose={vi.fn()}
        account={account}
        initialModelId="gpt-5"
      />,
    )
    const apiType = await screen.findByRole("combobox", {
      name: /meta.apiType$/,
    })
    await user.click(apiType)
    await user.click(
      await screen.findByRole("option", { name: /apiTypes.anthropic$/ }),
    )
    const model = screen.getByRole("textbox", { name: /meta.model$/ })
    await user.clear(model)
    await user.type(model, "custom")
    await user.click(apiType)
    await user.click(
      await screen.findByRole("option", { name: /apiTypes.openaiCompatible$/ }),
    )
    expect(model).toHaveValue("custom")
    await user.click(
      within(screen.getByTestId("verify-probe-text-generation")).getByRole(
        "button",
        { name: /probes.text-generation$/ },
      ),
    )
    await user.click(screen.getByRole("button", { name: /meta.model$/ }))
    await user.click(await screen.findByRole("option", { name: "gpt-5" }))
    expect(model).toHaveValue("gpt-5")
  })

  it("does not autofill an empty model from a previous key's late response", async () => {
    const user = userEvent.setup()
    const account = buildDisplaySiteData()
    const keys = [1, 2].map((id) =>
      buildNewApiRuntimeKey(
        account,
        buildNewApiToken({ id, name: "Key " + id }),
      ),
    )
    const pending = createDeferred<ApiVerificationProbeResult>()
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue(keys)
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(keys[0])
    mockRunApiVerificationProbe.mockReturnValueOnce(pending.promise)
    render(<VerifyApiDialog isOpen onClose={vi.fn()} account={account} />)
    const row = await screen.findByTestId("verify-probe-models")
    const run = within(row).getByRole("button", { name: /actions.runOne/ })
    await waitFor(() => expect(run).toBeEnabled())
    await user.click(run)
    await user.click(screen.getByRole("combobox", { name: /meta.runtimeKey$/ }))
    await user.click(await screen.findByRole("option", { name: /Key 2/ }))
    await act(async () => {
      pending.resolve({
        id: "models",
        status: "pass",
        latencyMs: 1,
        summary: "Models found",
        output: { modelIdsPreview: ["first-only"] },
      })
    })
    await waitFor(() =>
      expect(
        within(row).queryByRole("button", { name: /stopProbe/ }),
      ).toBeNull(),
    )
    expect(getVerificationHeader(row)).not.toHaveTextContent("Models found")
    expect(screen.getByRole("textbox", { name: /meta.model$/ })).toHaveValue("")
  })

  it("reports an incomplete account list without claiming the model is missing", async () => {
    const user = userEvent.setup()
    const account = buildDisplaySiteData()
    const key = buildNewApiRuntimeKey(account, buildNewApiToken())
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
    mockRunApiVerificationProbe.mockResolvedValue({
      id: "models",
      status: "pass",
      latencyMs: 1,
      summary: "Partial",
      output: {
        modelIdsPreview: ["other"],
        pagination: { partialError: true },
      },
    })
    render(
      <VerifyApiDialog
        isOpen
        onClose={vi.fn()}
        account={account}
        initialModelId="gpt-5"
      />,
    )
    const row = await screen.findByTestId("verify-probe-models")
    const run = within(row).getByRole("button", { name: /actions.runOne/ })
    await waitFor(() => expect(run).toBeEnabled())
    await user.click(run)
    expect(await screen.findByText(/modelsResult.truncated/)).toBeVisible()
    expect(screen.queryByText(/modelsResult.currentMissing/)).toBeNull()
    expect(screen.queryByText(/modelCheck.missing/)).toBeNull()
    expect(screen.getByRole("textbox", { name: /meta.model$/ })).toHaveValue(
      "gpt-5",
    )
  })

  it("uses only the selected key's live catalog for feedback and prompt options", async () => {
    const user = userEvent.setup()
    const account = buildDisplaySiteData()
    const keys = [1, 2].map((id) =>
      buildNewApiRuntimeKey(
        account,
        buildNewApiToken({ id, name: "Key " + id }),
      ),
    )
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue(keys)
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(keys[0])
    mockRunApiVerificationProbe.mockResolvedValue({
      id: "models",
      status: "pass",
      latencyMs: 1,
      summary: "First catalog",
      output: { modelIdsPreview: ["first-only"] },
    })
    render(
      <VerifyApiDialog
        isOpen
        onClose={vi.fn()}
        account={account}
        initialModelId="gpt-5"
      />,
    )
    const row = await screen.findByTestId("verify-probe-models")
    const run = within(row).getByRole("button", { name: /actions.runOne/ })
    await waitFor(() => expect(run).toBeEnabled())
    await user.click(run)
    expect(await screen.findByText(/modelCheck.missing/)).toBeVisible()
    expect(getVerificationHeader(row)).toHaveTextContent("First catalog")
    await user.click(screen.getByRole("combobox", { name: /meta.runtimeKey$/ }))
    await user.click(await screen.findByRole("option", { name: /Key 2/ }))
    expect(screen.queryByText(/modelCheck.missing/)).toBeNull()
    expect(getVerificationHeader(row)).not.toHaveTextContent("First catalog")
    expect(screen.getByRole("textbox", { name: /meta.model$/ })).toHaveValue(
      "gpt-5",
    )
    await user.click(
      within(screen.getByTestId("verify-probe-text-generation")).getByRole(
        "button",
        { name: /probes.text-generation$/ },
      ),
    )
    await user.click(screen.getByRole("button", { name: /meta.model$/ }))
    expect(await screen.findByRole("option", { name: "gpt-5" })).toBeVisible()
    expect(screen.queryByRole("option", { name: "first-only" })).toBeNull()
    expect(mockRunApiVerificationProbe).toHaveBeenCalledOnce()
  })

  const apioneModels = buildApioneCatalog(
    parseSquare({
      items: [
        { id: "deepseek-v4-flash", family: "openai_compatible" },
        {
          id: "Doubao-Seed-2.2-turbo",
          family: "openai_compatible",
          price: { inputPriceMicro: "300000", outputPriceMicro: "1200000" },
          groups: [{ groupId: 5, multiplier: 2000, eligibleProviderCount: 1 }],
        },
        { id: "MiniMax-H3", family: "video" },
        { id: "kling-3.0", family: "video" },
        { id: "gemini-3.1-flash-tts-preview", family: "audio" },
        { id: "doubao-seedream-3-0-t2i-250415", family: "image" },
      ],
    }),
  ).data

  function setupApione() {
    const account = buildDisplaySiteData({ siteType: SITE_TYPES.APIONE })
    const key = buildApioneRuntimeKey(account)
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
    return { account, key }
  }

  it("uses the APIONE key hint's media restrictions after clearing a text model", async () => {
    const { account, key } = setupApione()
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([
      {
        ...key,
        modelAccess: {
          ...key.modelAccess,
          groups: ["4"],
          suggestedModelIds: ["MiniMax-H3"],
        },
      },
    ])
    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: {
        isOpen: true,
        account,
        initialModelId: "deepseek-v4-flash",
        modelCatalog: apioneModels,
      },
    })
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeTruthy())
    act(() => result.current.setModelId(""))
    expect(result.current.probes.map((p) => p.definition.id)).toEqual([
      PROBE.Models,
    ])
    expect(result.current.historyTarget).toBeNull()
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    act(() => result.current.setModelId("Doubao-Seed-2.2-turbo"))
    expect(result.current.selectedRuntimeKeyIsCompatible).toBe(false)
    expect(result.current.canRunAll).toBe(false)
    expect(result.current.probes.map((p) => p.definition.id)).toContain(
      PROBE.TextGeneration,
    )
  })

  it("normalizes an APIONE image hint without filling the cleared field", async () => {
    const { account, key } = setupApione()
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([
      {
        ...key,
        modelAccess: { ...key.modelAccess, suggestedModelIds: ["gpt-image-1"] },
      },
    ])
    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: {
        isOpen: true,
        account,
        initialModelId: "deepseek-v4-flash",
        initialRequestProfile: API_VERIFICATION_REQUEST_PROFILES.Claude,
        modelCatalog: apioneModels,
      },
    })
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeTruthy())
    expect(result.current.apiType).toBe(API_TYPES.ANTHROPIC)
    act(() => result.current.setModelId(""))
    expect(result.current.modelId).toBe("")
    expect(result.current.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
    expect(result.current.requestProfile).toBe(
      API_VERIFICATION_REQUEST_PROFILES.Default,
    )
    expect(result.current.probes.map((p) => p.definition.id)).toContain(
      PROBE.ImageGeneration,
    )
  })

  it("keeps APIONE inventory-only checks while the opening catalog row is unavailable", async () => {
    const { account } = setupApione()
    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: {
        isOpen: true,
        account,
        initialModelId: "MiniMax-H3",
        initialModelsOnly: true,
        modelCatalog: [],
      },
    })
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeTruthy())
    expect(result.current.probes.map((p) => p.definition.id)).toEqual([
      PROBE.Models,
    ])
    act(() => result.current.setModelId("deepseek-v4-flash"))
    expect(result.current.probes.map((p) => p.definition.id)).toContain(
      PROBE.TextGeneration,
    )
  })

  it("disables APIONE client simulation only while a media row is selected", async () => {
    const { account } = setupApione()
    render(
      <VerifyApiDialog
        isOpen
        onClose={vi.fn()}
        account={account}
        initialModelId="doubao-seedream-3-0-t2i-250415"
        modelCatalog={apioneModels}
      />,
    )
    const client = await screen.findByRole("combobox", {
      name: /meta.requestProfile$/,
    })
    const model = screen.getByRole("textbox", { name: /meta.model$/ })
    expect(client).toBeDisabled()
    fireEvent.change(model, { target: { value: "MiniMax-H3" } })
    expect(client).toBeDisabled()
    fireEvent.change(model, { target: { value: "deepseek-v4-flash" } })
    expect(client).toBeEnabled()
  })

  it.each(["doubao-seedream-3-0-t2i-250415", "gpt-image-1"])(
    "normalizes the protocol when discovery selects an APIONE image automatically (%s)",
    async (image) => {
      const { account } = setupApione()
      const { result } = renderHook(useVerifyApiDialogViewModel, {
        initialProps: {
          isOpen: true,
          account,
          initialModelId: "deepseek-v4-flash",
          initialRequestProfile: API_VERIFICATION_REQUEST_PROFILES.Claude,
          modelCatalog: apioneModels,
        },
      })
      await waitFor(() =>
        expect(result.current.selectedRuntimeKey).toBeTruthy(),
      )
      expect(result.current.apiType).toBe(API_TYPES.ANTHROPIC)
      act(() => result.current.setModelId(""))
      mockRunApiVerificationProbe.mockResolvedValueOnce({
        id: PROBE.Models,
        status: STATUS.Pass,
        latencyMs: 2,
        summary: "Inventory",
        output: { modelIdsPreview: [image] },
      })
      act(() => result.current.runSingleProbe(PROBE.Models))
      await waitFor(() => expect(result.current.modelId).toBe(image))
      expect(result.current.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
      expect(result.current.requestProfile).toBe(
        API_VERIFICATION_REQUEST_PROFILES.Default,
      )
      expect(result.current.probes.map((probe) => probe.definition.id)).toEqual(
        [PROBE.Models, PROBE.ImageGeneration],
      )
      expect(result.current.hasAnyResult).toBe(false)
      expect(mockRunApiVerificationProbe).toHaveBeenCalledOnce()
    },
  )

  it.each(["manual", "inventory"])(
    "limits unlisted APIONE video to inventory (%s)",
    async (source) => {
      const { account } = setupApione()
      const { result } = renderHook(useVerifyApiDialogViewModel, {
        initialProps: {
          isOpen: true,
          account,
          initialModelId: "deepseek-v4-flash",
          modelCatalog: apioneModels,
        },
      })
      await waitFor(() =>
        expect(result.current.selectedRuntimeKey).toBeTruthy(),
      )
      const video = "veo-3-unlisted"
      mockRunApiVerificationProbe.mockResolvedValue({
        id: PROBE.Models,
        status: STATUS.Pass,
        latencyMs: 2,
        summary: "Inventory",
        output: { modelIdsPreview: [video] },
      })
      if (source === "inventory") {
        act(() => result.current.setModelId(""))
        act(() => result.current.runSingleProbe(PROBE.Models))
        await waitFor(() => expect(result.current.modelId).toBe(video))
      } else act(() => result.current.setModelId(video))
      expect
        .soft(result.current.probes.map((p) => p.definition.id))
        .toEqual([PROBE.Models])
      expect.soft(result.current.historyTarget).toBeNull()
      expect(result.current.canChangeRequestProfile).toBe(false)
      mockRunApiVerificationProbe.mockClear()
      act(() => result.current.runSingleProbe(PROBE.VideoGeneration))
      await act(async () => result.current.runAll())
      expect(
        mockRunApiVerificationProbe.mock.calls.map(
          ([request]) => request.probeId,
        ),
      ).toEqual([PROBE.Models])
    },
  )

  it("uses the image protocol for a manually entered APIONE image outside the catalog", async () => {
    const { account } = setupApione()
    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: {
        isOpen: true,
        account,
        initialModelId: "deepseek-v4-flash",
        initialRequestProfile: API_VERIFICATION_REQUEST_PROFILES.Claude,
        modelCatalog: apioneModels,
      },
    })
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeTruthy())
    act(() => result.current.setModelId("gpt-image-1"))
    expect(result.current.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
    expect(result.current.canChangeRequestProfile).toBe(false)
    act(() => result.current.setModelId("uncatalogued-chat"))
    expect(result.current.canChangeRequestProfile).toBe(true)
  })

  it.each(["doubao-seedream-3-0-t2i-250415", "gemini-2.5-flash-image"])(
    "never dispatches a CLI preset on an APIONE image request (%s)",
    async (image) => {
      const { account } = setupApione()
      const { result } = renderHook(useVerifyApiDialogViewModel, {
        initialProps: {
          isOpen: true,
          account,
          initialModelId: image,
          initialRequestProfile: API_VERIFICATION_REQUEST_PROFILES.Claude,
          modelCatalog: apioneModels,
        },
      })
      await waitFor(() =>
        expect(result.current.selectedRuntimeKey).toBeTruthy(),
      )
      act(() =>
        result.current.setRequestProfile(
          API_VERIFICATION_REQUEST_PROFILES.Codex,
        ),
      )
      act(() => result.current.setRequestProfileEnhanced(true))
      expect(result.current.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
      mockRunApiVerificationProbe.mockResolvedValueOnce({
        id: PROBE.ImageGeneration,
        status: STATUS.Pass,
        latencyMs: 1,
        summary: "Image",
      })
      act(() => result.current.runSingleProbe(PROBE.ImageGeneration))
      await waitFor(() =>
        expect(mockRunApiVerificationProbe).toHaveBeenCalledOnce(),
      )
      const request = mockRunApiVerificationProbe.mock.calls[0]?.[0]
      expect(request.requestProfile).toBeUndefined()
      expect(request.requestProfileEnhanced).toBeUndefined()
      expect(request.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
      expect(result.current.showRequestProfileHint).toBe(false)
    },
  )

  it.each(["completion", "stop"])(
    "locks APIONE settings during a single probe and releases them after %s",
    async (end) => {
      const user = userEvent.setup()
      const { account } = setupApione()
      const pending = createDeferred<ApiVerificationProbeResult>()
      mockRunApiVerificationProbe.mockReturnValueOnce(pending.promise)
      render(
        <VerifyApiDialog
          isOpen
          onClose={vi.fn()}
          account={account}
          initialModelId="deepseek-v4-flash"
          modelCatalog={apioneModels}
        />,
      )
      const model = await screen.findByRole("textbox", { name: /meta.model$/ })
      const key = screen.getByRole("combobox", { name: /meta.runtimeKey$/ })
      const run = within(
        screen.getByTestId("verify-probe-text-generation"),
      ).getByRole("button", { name: /actions.runOne/ })
      await waitFor(() => expect(run).toBeEnabled())
      expect(model).toBeEnabled()
      expect(key).toBeEnabled()
      await user.click(run)
      await waitFor(() =>
        expect(mockRunApiVerificationProbe).toHaveBeenCalledOnce(),
      )
      expect(model).toBeDisabled()
      expect(key).toBeDisabled()
      if (end === "stop") {
        await user.click(
          screen.getByRole("button", { name: /actions.stopProbe/ }),
        )
        expect(
          mockRunApiVerificationProbe.mock.calls[0]?.[0].abortSignal.aborted,
        ).toBe(true)
      }
      await act(async () => {
        pending.resolve({
          id: PROBE.TextGeneration,
          status: STATUS.Pass,
          latencyMs: 11,
          summary: "Finished",
        })
      })
      expect(model).toBeEnabled()
      expect(key).toBeEnabled()
    },
  )

  it("keeps a delayed APIONE generation out of the next model's tool history", async () => {
    const { account, key } = setupApione()
    const first = "deepseek-v4-flash"
    const second = "Doubao-Seed-2.2-turbo"
    const pending = createDeferred<ApiVerificationProbeResult>()
    mockRunApiVerificationProbe.mockReturnValueOnce(pending.promise)
    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: {
        account,
        isOpen: true,
        initialModelId: first,
        modelCatalog: apioneModels,
      },
    })
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeTruthy())
    act(() => result.current.runSingleProbe(PROBE.TextGeneration))
    await waitFor(() =>
      expect(mockRunApiVerificationProbe).toHaveBeenCalledOnce(),
    )
    act(() => {
      result.current.setModelId(second)
      result.current.setSelectedRuntimeKeyId("")
    })
    expect(result.current.canClose).toBe(false)
    expect(result.current.modelId).toBe(first)
    expect(result.current.selectedRuntimeKeyId).toBe(key.id)
    await act(async () =>
      pending.resolve({
        id: PROBE.TextGeneration,
        status: STATUS.Pass,
        latencyMs: 11,
        summary: first,
      }),
    )
    await waitFor(() =>
      expect(result.current.persistedSummary?.resolvedModelId).toBe(first),
    )
    act(() => result.current.setModelId(second))
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: PROBE.ToolCalling,
      status: STATUS.Pass,
      latencyMs: 21,
      summary: second,
    })
    act(() => result.current.runSingleProbe(PROBE.ToolCalling))
    await waitFor(() =>
      expect(result.current.persistedSummary?.resolvedModelId).toBe(second),
    )
    expect(result.current.persistedSummary?.probes.map((p) => p.id)).toEqual([
      PROBE.ToolCalling,
    ])
  })

  it.each(["select", "reload", "select-before-edit"])(
    "reuses APIONE inventory only for the same key after %s",
    async (change) => {
      const { account, key } = setupApione()
      const other = buildApioneRuntimeKey(account, "18")
      mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key, other])
      const { result } = renderHook(useVerifyApiDialogViewModel, {
        initialProps: {
          account,
          isOpen: true,
          initialModelId: "deepseek-v4-flash",
          modelCatalog: apioneModels,
        },
      })
      await waitFor(() =>
        expect(result.current.accountRuntimeKeys).toHaveLength(2),
      )
      act(() => result.current.setSelectedRuntimeKeyId(key.id))
      mockRunApiVerificationProbe.mockResolvedValueOnce({
        id: PROBE.Models,
        status: STATUS.Pass,
        latencyMs: 1,
        summary: "Only for the first key",
        output: { modelIdsPreview: ["first-key-only"] },
      })
      const inventory = () =>
        result.current.probes.find((p) => p.definition.id === PROBE.Models)
      act(() => result.current.runSingleProbe(PROBE.Models))
      await waitFor(() => expect(inventory()?.result?.status).toBe(STATUS.Pass))
      if (change !== "select-before-edit")
        act(() => result.current.setModelId("MiniMax-H3"))
      expect(inventory()?.result?.output).toEqual({
        modelIdsPreview: ["first-key-only"],
      })
      if (change === "reload") {
        mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([other])
        await act(async () => result.current.reloadRuntimeKeys())
      } else {
        act(() => result.current.setSelectedRuntimeKeyId(other.id))
      }
      expect(result.current.selectedRuntimeKeyId).toBe(other.id)
      expect(inventory()?.result).toBeNull()
      act(() => result.current.setModelId("kling-3.0"))
      expect(inventory()?.result).toBeNull()
      expect(inventory()?.attempts).toBe(0)
      expect(mockRunApiVerificationProbe).toHaveBeenCalledOnce()
    },
  )

  describe("APIONE history during key changes", () => {
    const first = "deepseek-v4-flash"
    const second = "Doubao-Seed-2.2-turbo"
    const storage = verificationResultHistoryStorage

    async function openDialog() {
      const { account, key } = setupApione()
      const other = buildApioneRuntimeKey(account, "18")
      mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key, other])
      mockResolveDisplayAccountRuntimeKeySecret.mockImplementation(
        async (_, selected) => selected,
      )
      const { result, unmount } = renderHook(useVerifyApiDialogViewModel, {
        initialProps: {
          account,
          isOpen: true,
          initialModelId: first,
          modelCatalog: apioneModels,
        },
      })
      await waitFor(() =>
        expect(result.current.selectedRuntimeKeyId).toBe(key.id),
      )
      const switchKey = () =>
        act(() => result.current.setSelectedRuntimeKeyId(other.id))
      const probe = (id: ApiVerificationProbeResult["id"]) =>
        result.current.probes.find((row) => row.definition.id === id)
      const run = async (
        id: ApiVerificationProbeResult["id"],
        status: ApiVerificationProbeResult["status"],
      ) => {
        mockRunApiVerificationProbe.mockResolvedValueOnce({
          id,
          status,
          latencyMs: 13,
          summary: result.current.selectedRuntimeKeyId,
        })
        act(() => result.current.runSingleProbe(id))
        await waitFor(() => expect(probe(id)?.result?.status).toBe(status))
        if (id !== PROBE.Models)
          await waitFor(() =>
            expect(
              result.current.persistedSummary?.probes.some((p) => p.id === id),
            ).toBe(true),
          )
      }
      return { result, unmount, account, key, other, switchKey, probe, run }
    }

    function delayClear(clearHistory: () => Promise<void>, holdStore = false) {
      const gate = createDeferred<void>()
      const clear = storage.clearTarget.bind(storage)
      const clearSpy = vi.spyOn(storage, "clearTarget")
      if (holdStore) {
        const set = browser.storage.local.set.bind(browser.storage.local)
        vi.spyOn(browser.storage.local, "set").mockImplementationOnce(
          async (items) => {
            await gate.promise
            return set(items)
          },
        )
      } else
        clearSpy.mockImplementationOnce(async (target) => {
          await gate.promise
          return clear(target)
        })
      let pending!: Promise<void>
      act(() => {
        pending = clearHistory()
      })
      return { gate, pending }
    }

    it("keeps the shared APIONE inventory after switching models during deletion", async () => {
      const { result, run, probe, key } = await openDialog()
      await run(PROBE.Models, STATUS.Pass)
      const { gate, pending } = delayClear(result.current.clearHistory)
      await act(async () => result.current.setModelId(second))
      await act(async () => {
        gate.resolve()
        await pending
      })
      expect(probe(PROBE.Models)?.result?.summary).toBe(key.id)
    })

    it("does not restore the deleted APIONE verdict after returning to the original model", async () => {
      const { result, run, probe } = await openDialog()
      await run(PROBE.TextGeneration, STATUS.Fail)
      const { gate, pending } = delayClear(result.current.clearHistory)
      act(() => result.current.setModelId(second))
      await act(async () => result.current.setModelId(first))
      await act(async () => {
        gate.resolve()
        await pending
      })
      expect.soft(probe(PROBE.TextGeneration)?.result).toBeNull()
      await run(PROBE.ToolCalling, STATUS.Pass)
      expect(result.current.persistedSummary?.probes.map((p) => p.id)).toEqual([
        PROBE.ToolCalling,
      ])
    })

    it("clears the original APIONE inventory and keeps only a new result that finishes before deletion", async () => {
      const { result, run, probe } = await openDialog()
      await run(PROBE.Models, STATUS.Pass)
      await run(PROBE.TextGeneration, STATUS.Fail)
      const { gate, pending } = delayClear(result.current.clearHistory, true)
      mockRunApiVerificationProbe.mockResolvedValueOnce({
        id: PROBE.ToolCalling,
        status: STATUS.Pass,
        latencyMs: 1,
        summary: "Success",
      })
      act(() => result.current.runSingleProbe(PROBE.ToolCalling))
      await waitFor(() =>
        expect(probe(PROBE.ToolCalling)?.result?.status).toBe(STATUS.Pass),
      )
      await act(async () => {
        gate.resolve()
        await pending
      })
      expect(probe(PROBE.Models)?.result).toBeNull()
      await waitFor(() =>
        expect(
          result.current.persistedSummary?.probes.map((p) => p.id),
        ).toEqual([PROBE.ToolCalling]),
      )
      expect(
        (
          await storage.getLatestSummary(
            requireHistoryTarget(result.current.historyTarget),
          )
        )?.status,
      ).toBe(STATUS.Pass)
    })

    it("restores APIONE results on deletion failure without overwriting a refreshed inventory", async () => {
      const { result, run, probe, switchKey, other } = await openDialog()
      await run(PROBE.TextGeneration, STATUS.Fail)
      const { gate, pending } = delayClear(result.current.clearHistory)
      switchKey()
      await run(PROBE.Models, STATUS.Pass)
      await act(async () => {
        gate.reject(new Error("storage offline"))
        await expect(pending).rejects.toThrow("storage offline")
      })
      expect(probe(PROBE.TextGeneration)?.result?.status).toBe(STATUS.Fail)
      expect(probe(PROBE.Models)?.result?.summary).toBe(other.id)
      expect(result.current.persistedSummary?.status).toBe(STATUS.Fail)
      expect(result.current.tools.canRunPelican).toBe(true)
    })

    it("waits for a pending APIONE deletion after closing and reopening the dialog", async () => {
      const firstDialog = await openDialog()
      await firstDialog.run(PROBE.TextGeneration, STATUS.Fail)
      mockRunPelicanTest.mockResolvedValueOnce({
        runAt: Date.now(),
        latencyMs: 9,
        text: "<svg/>",
        svg: "<svg/>",
      })
      act(() => firstDialog.result.current.tools.runPelican())
      await waitFor(() =>
        expect(firstDialog.result.current.tools.pelicanSummary).toBeTruthy(),
      )
      const { gate, pending } = delayClear(
        firstDialog.result.current.clearHistory,
      )
      firstDialog.unmount()
      const { result, probe } = await openDialog()
      expect.soft(result.current.tools.canRunPelican).toBe(false)
      expect.soft(result.current.tools.pelicanSummary).toBeNull()
      expect.soft(probe(PROBE.TextGeneration)?.result).toBeNull()
      await act(async () => {
        gate.resolve()
        await pending
      })
      await waitFor(() => expect(result.current.tools.canRunPelican).toBe(true))
      expect(result.current.tools.pelicanSummary).toBeNull()
      expect(probe(PROBE.TextGeneration)?.result).toBeNull()
    })

    it.each([
      "same protocol",
      "new protocol",
      "transient read failure",
      "read failure",
    ] as const)(
      "preserves APIONE history boundaries if a clear fails during a fresh probe (%s)",
      async (scenario) => {
        const { result, probe, run } = await openDialog()
        await run(PROBE.TextGeneration, STATUS.Fail)
        const { gate, pending } = delayClear(result.current.clearHistory, true)
        if (scenario === "new protocol")
          act(() => result.current.setApiType(API_TYPES.ANTHROPIC))
        mockRunApiVerificationProbe.mockResolvedValueOnce({
          id: PROBE.ToolCalling,
          status: STATUS.Pass,
          latencyMs: 3,
          summary: "New",
        })
        act(() => result.current.runSingleProbe(PROBE.ToolCalling))
        await waitFor(() =>
          expect(probe(PROBE.ToolCalling)?.result?.status).toBe(STATUS.Pass),
        )
        if (
          scenario === "read failure" ||
          scenario === "transient read failure"
        ) {
          const error = new Error("storage unavailable")
          const read = vi
            .spyOn(browser.storage.local, "get")
            .mockRejectedValueOnce(error)
          if (scenario === "read failure") read.mockRejectedValueOnce(error)
        }
        await act(async () => {
          gate.reject(new Error("storage offline"))
          await expect(pending).rejects.toThrow("storage offline")
        })
        const saved = await storage.getLatestSummary(
          requireHistoryTarget(result.current.historyTarget),
        )
        const expected = {
          "same protocol": [PROBE.TextGeneration, PROBE.ToolCalling],
          "transient read failure": [PROBE.TextGeneration, PROBE.ToolCalling],
          "new protocol": [PROBE.ToolCalling],
          "read failure": [PROBE.TextGeneration],
        }
        expect(saved?.probes.map((p) => p.id)).toEqual(expected[scenario])
        expect(probe(PROBE.TextGeneration)?.result?.status).toBe(
          scenario === "new protocol" ? undefined : STATUS.Fail,
        )
        expect(probe(PROBE.ToolCalling)?.result?.status).toBe(STATUS.Pass)
        expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2)
      },
    )

    async function startBatch(
      account: ReturnType<typeof setupApione>["account"],
      models = [first],
    ) {
      const batch = renderHook(useBatchVerificationHistory)
      for (const modelId of models)
        await batch.result.current.persistResult(
          {
            key: modelId,
            modelId,
            enableGroups: null,
            source: createAccountSource(account),
          },
          API_TYPES.OPENAI_COMPATIBLE,
          [
            {
              id: PROBE.TextGeneration,
              status: STATUS.Pass,
              latencyMs: 2,
              summary: "New batch",
            },
          ],
        )
      return batch.result.current.flushPendingResults
    }

    it.each(["retry first", "tool first", "newer batch"] as const)(
      "reconciles an APIONE CLI comparison after a failed clear (%s)",
      async (order) => {
        const { result, run, probe, account } = await openDialog()
        const text = PROBE.TextGeneration
        const original: ApiVerificationProbeResult = {
          id: text,
          mode: MODE.Streaming,
          status: STATUS.Fail,
          latencyMs: 13,
          summary: "Codex CLI required",
          input: {
            apiType: API_TYPES.OPENAI_COMPATIBLE,
            modelId: first,
            prompt: "Reply with exactly: OK",
          },
          output: { inferredHttpStatus: 400 },
        }
        mockRunApiVerificationProbe.mockResolvedValueOnce(original)
        act(() => result.current.runSingleProbe(text))
        await waitFor(() =>
          expect(result.current.persistedSummary?.status).toBe(STATUS.Fail),
        )
        const target = requireHistoryTarget(result.current.historyTarget)
        const initial = await storage.getLatestSummary(target)
        const { gate, pending } = delayClear(result.current.clearHistory)
        await act(async () => {
          gate.reject(new Error("storage offline"))
          await expect(pending).rejects.toThrow("storage offline")
        })

        if (order === "tool first") await run(PROBE.ToolCalling, STATUS.Pass)
        expect(probe(text)?.result).toEqual(original)
        const [retry] = getCliRetries(original)
        expect(retry?.request.requestProfile).toBe(
          API_VERIFICATION_REQUEST_PROFILES.Codex,
        )
        const success: ApiVerificationProbeResult = {
          id: text,
          mode: MODE.Streaming,
          status: STATUS.Pass,
          latencyMs: 7,
          summary: "OK",
          requestProfile: API_VERIFICATION_REQUEST_PROFILES.Codex,
          requestProfileEnhanced: true,
        }
        mockRunApiVerificationProbe.mockResolvedValueOnce(success)
        act(() => result.current.runSingleProbe(text, retry))
        await waitFor(() => expect(probe(text)?.result).toEqual(success))
        if (order === "newer batch") {
          const flush = await startBatch(account)
          await flush()
        }
        if (order !== "tool first") await run(PROBE.ToolCalling, STATUS.Pass)

        const saved = await storage.getLatestSummary(target)
        expect(saved?.probes).toContainEqual(
          expect.objectContaining({
            id: PROBE.ToolCalling,
            status: STATUS.Pass,
          }),
        )
        const savedText = saved?.probes.find((row) => row.id === text)
        if (order === "newer batch") {
          expect(savedText?.summary).toBe("New batch")
          expect(probe(text)?.result?.summary).toBe("New batch")
          expect(probe(text)?.cliRetry).toBeUndefined()
        } else {
          expect(savedText).toEqual(
            initial?.probes.find((row) => row.id === text),
          )
          expect(probe(text)?.result).toEqual(success)
          expect(probe(text)?.cliRetry?.original).toEqual(original)
        }
      },
    )

    it("preserves a newer APIONE batch verdict on the next probe after a failed clear", async () => {
      const { result, run, probe, account } = await openDialog()
      await run(PROBE.TextGeneration, STATUS.Fail)
      const { gate, pending } = delayClear(result.current.clearHistory)
      await act(async () => {
        gate.reject(new Error("storage offline"))
        await expect(pending).rejects.toThrow("storage offline")
      })
      const flush = await startBatch(account)
      await flush()
      await run(PROBE.ToolCalling, STATUS.Pass)
      expect(
        (
          await storage.getLatestSummary(
            requireHistoryTarget(result.current.historyTarget),
          )
        )?.status,
      ).toBe(STATUS.Pass)
      expect(probe(PROBE.TextGeneration)?.result?.summary).toBe("New batch")
    })

    it.each(["live details", "later batch", "batch then clear"] as const)(
      "orders APIONE recovery at acceptance (%s)",
      async (scenario) => {
        const { result, run, probe, account } = await openDialog()
        await run(PROBE.TextGeneration, STATUS.Fail)
        const target = requireHistoryTarget(result.current.historyTarget)
        const { gate, pending } = delayClear(result.current.clearHistory, true)
        for (const id of [PROBE.TextGeneration, PROBE.ToolCalling] as const) {
          mockRunApiVerificationProbe.mockResolvedValueOnce({
            id,
            status: STATUS.Pass,
            latencyMs: 3,
            summary: "Live " + id,
            output: { detail: id },
          })
          act(() => result.current.runSingleProbe(id))
          await waitFor(() =>
            expect(probe(id)?.result?.status).toBe(STATUS.Pass),
          )
        }
        const writes: Promise<unknown>[] = []
        if (scenario === "later batch") {
          const saved = await storage.getLatestSummary(target)
          if (!saved) throw new Error("Missing original")
          writes.push(
            storage.upsertLatestSummaries([
              {
                ...saved,
                // This batch completed after the two live probes.
                verifiedAt: Date.now(),
                probes: saved.probes.map((p) => ({
                  ...p,
                  summary: "External batch",
                })),
              },
            ]),
          )
        }
        if (scenario === "batch then clear") {
          const flush = await startBatch(account)
          writes.push(flush(), storage.clearTarget(target))
        }
        await act(async () => {
          gate.reject(new Error("storage offline"))
          await expect(pending).rejects.toThrow("storage offline")
          await Promise.all(writes)
        })
        await waitFor(() =>
          expect(result.current.isClearingHistory).toBe(false),
        )
        const saved = await storage.getLatestSummary(target)
        if (scenario === "live details") {
          expect(saved?.probes.map((p) => p.id)).toEqual([
            PROBE.TextGeneration,
            PROBE.ToolCalling,
          ])
          expect(probe(PROBE.TextGeneration)?.result?.output).toEqual({
            detail: PROBE.TextGeneration,
          })
          expect(probe(PROBE.TextGeneration)?.historical).toBe(false)
        } else if (scenario === "later batch") {
          expect(saved?.probes.map((p) => p.summary)).toEqual([
            "External batch",
          ])
        } else expect(saved).toBeNull()
      },
    )

    it.each(["commit", "reject"] as const)(
      "orders an APIONE batch started before deletion settles (%s)",
      async (outcome) => {
        const { result, account, run, probe, unmount } = await openDialog()
        await run(PROBE.TextGeneration, STATUS.Fail)
        const original = requireHistoryTarget(result.current.historyTarget)
        const { gate, pending } = delayClear(result.current.clearHistory, true)
        mockRunApiVerificationProbe.mockResolvedValueOnce({
          id: PROBE.ToolCalling,
          status: STATUS.Pass,
          latencyMs: 2,
          summary: "New test",
        })
        act(() => result.current.runSingleProbe(PROBE.ToolCalling))
        await waitFor(() =>
          expect(probe(PROBE.ToolCalling)?.result?.status).toBe(STATUS.Pass),
        )
        unmount()
        const flush = await startBatch(account)
        const writing = createDeferred<void>()
        const save = storage.upsertLatestSummaries.bind(storage)
        vi.spyOn(storage, "upsertLatestSummaries").mockImplementationOnce(
          async (rows) => {
            await writing.promise
            return save(rows)
          },
        )
        const batch = flush()
        expect(storage.upsertLatestSummaries).toHaveBeenCalledOnce()
        await act(async () => {
          gate.reject(new Error("storage offline"))
          await expect(pending).rejects.toThrow("storage offline")
        })
        await waitFor(() =>
          expect(storage.upsertLatestSummaries).toHaveBeenCalledOnce(),
        )
        await act(async () => {
          if (outcome === "commit") writing.resolve()
          else writing.reject(new Error("batch write failed"))
          await batch
        })
        const saved = await storage.getLatestSummary(original)
        expect(saved?.probes.map((row) => row.id)).toEqual(
          outcome === "commit"
            ? [PROBE.TextGeneration]
            : [PROBE.TextGeneration, PROBE.ToolCalling],
        )
        expect(saved?.status).toBe(
          outcome === "commit" ? STATUS.Pass : STATUS.Fail,
        )
      },
    )

    it.each([
      "another model",
      "newer save",
      "newer clear",
      "newer batch",
      "failed batch",
      "failed cleanup",
      "failed retry",
      "reopen during recovery",
      "protocol switch during recovery",
      "retry after reopening",
      "second tab clear",
      "second tab batch",
      "fresh probe after reopening",
      "mixed batch",
      "batch after late probe",
    ])("isolates delayed APIONE recovery from %s", async (action) => {
      const { result, run, probe, account, unmount } = await openDialog()
      await run(PROBE.TextGeneration, STATUS.Fail)
      const original = requireHistoryTarget(result.current.historyTarget)
      const { gate, pending } = delayClear(result.current.clearHistory)
      const recovery = createDeferred<void>()
      const read = storage.getLatestSummary.bind(storage)
      const delayed = vi
        .spyOn(storage, "getLatestSummary")
        .mockImplementationOnce(async (target) => {
          await recovery.promise
          return read(target)
        })
      const completed: ApiVerificationProbeResult = {
        id: PROBE.ToolCalling,
        status: STATUS.Pass,
        latencyMs: 2,
        summary: "New test",
      }
      const late = createDeferred<ApiVerificationProbeResult>()
      const waitForClear = action === "batch after late probe"
      mockRunApiVerificationProbe.mockReturnValueOnce(
        waitForClear ? late.promise : Promise.resolve(completed),
      )
      act(() => result.current.runSingleProbe(PROBE.ToolCalling))
      if (!waitForClear)
        await waitFor(() =>
          expect(probe(PROBE.ToolCalling)?.result?.status).toBe(STATUS.Pass),
        )
      await act(async () => {
        gate.reject(new Error("storage offline"))
        await expect(pending).rejects.toThrow("storage offline")
      })
      if (waitForClear) await act(async () => late.resolve(completed))
      await waitFor(() => expect(delayed).toHaveBeenCalledWith(original))
      if (action === "second tab clear" || action === "second tab batch") {
        // An independent writer uses the same store without this page's queue.
        if (action === "second tab clear") await storage.clearTarget(original)
        else {
          const current = await read(original)
          if (!current) throw new Error("Expected existing history")
          await storage.upsertLatestSummaries([
            {
              ...current,
              status: STATUS.Pass,
              probes: [
                {
                  id: PROBE.TextGeneration,
                  latencyMs: 8,
                  status: STATUS.Pass,
                  summary: "Other tab",
                },
              ],
            },
          ])
        }
        const updated = await read(original)
        await act(async () => recovery.resolve())
        expect(await read(original)).toEqual(updated)
        expect(result.current.persistedSummary).toEqual(updated)
        expect(probe(PROBE.TextGeneration)?.result?.summary).toBe(
          updated?.probes[0]?.summary,
        )
        expect(probe(PROBE.ToolCalling)?.result?.summary).toBe("New test")
        await run(PROBE.TextGeneration, STATUS.Pass)
        await waitFor(async () =>
          expect((await read(original))?.probes).toEqual([
            expect.objectContaining({
              id: PROBE.TextGeneration,
              status: STATUS.Pass,
              summary: result.current.selectedRuntimeKeyId,
            }),
          ]),
        )
        return
      }
      if (action === "fresh probe after reopening") {
        unmount()
        const reopened = await openDialog()
        mockRunApiVerificationProbe.mockResolvedValueOnce({
          ...completed,
          summary: "Fresh tool",
        })
        act(() => reopened.result.current.runSingleProbe(PROBE.ToolCalling))
        await waitFor(() =>
          expect(reopened.probe(PROBE.ToolCalling)?.result?.summary).toBe(
            "Fresh tool",
          ),
        )
        await act(async () => recovery.resolve())
        const stored = await read(original)
        expect(stored?.probes.map((p) => p.id)).toEqual([
          PROBE.TextGeneration,
          PROBE.ToolCalling,
        ])
        expect(stored?.probes[1]?.summary).toBe("Fresh tool")
        expect(reopened.probe(PROBE.TextGeneration)?.result?.status).toBe(
          STATUS.Fail,
        )
        return
      }
      if (action === "mixed batch") {
        unmount()
        const flush = await startBatch(account, [first, second])
        const batch = flush()
        const other = requireHistoryTarget(
          createAccountModelVerificationHistoryTarget(account.id, second),
        )
        try {
          await waitFor(async () =>
            expect((await read(other))?.status).toBe(STATUS.Pass),
          )
        } finally {
          recovery.resolve()
          await batch
        }
        expect((await read(original))?.status).toBe(STATUS.Pass)
        return
      }
      if (
        action === "reopen during recovery" ||
        action === "protocol switch during recovery" ||
        action === "retry after reopening"
      ) {
        unmount()
        const reopened = await openDialog()
        const view = reopened.result
        if (action === "protocol switch during recovery")
          act(() => view.current.setApiType(API_TYPES.ANTHROPIC))
        if (action === "retry after reopening") {
          expect.soft(view.current.isClearingHistory).toBe(true)
          expect.soft(view.current.canClose).toBe(true)
          act(() => {
            void view.current.clearHistory()
          })
        }
        await act(async () => recovery.resolve())
        if (action === "protocol switch during recovery") {
          expect(reopened.probe(PROBE.ToolCalling)?.result).toBeNull()
          act(() => view.current.setApiType(API_TYPES.OPENAI_COMPATIBLE))
        }
        if (action === "retry after reopening") {
          expect(storage.clearTarget).toHaveBeenCalledOnce()
          expect(view.current.isClearingHistory).toBe(false)
          const retry = delayClear(view.current.clearHistory)
          await act(async () => {
            retry.gate.reject(new Error("retry failed"))
            await expect(retry.pending).rejects.toThrow("retry failed")
          })
          expect(
            view.current.persistedSummary?.probes.map((p) => p.id),
          ).toEqual([PROBE.TextGeneration, PROBE.ToolCalling])
        }
        await waitFor(() =>
          expect(reopened.probe(PROBE.ToolCalling)?.result?.status).toBe(
            STATUS.Pass,
          ),
        )
        return
      }
      let nextWrite: Promise<void> | undefined
      if (action === "another model") {
        act(() => result.current.setModelId(second))
        await run(PROBE.ToolCalling, STATUS.Pass)
      } else if (action === "newer save") {
        mockRunApiVerificationProbe.mockResolvedValueOnce({
          id: PROBE.TextGeneration,
          status: STATUS.Pass,
          latencyMs: 4,
          summary: "New verdict",
        })
        act(() => result.current.runSingleProbe(PROBE.TextGeneration))
        await waitFor(() =>
          expect(probe(PROBE.TextGeneration)?.result?.status).toBe(STATUS.Pass),
        )
      } else if (
        action === "newer batch" ||
        waitForClear ||
        action === "failed batch" ||
        action === "failed cleanup"
      ) {
        unmount()
        const flush = await startBatch(account)
        if (action === "failed batch")
          vi.spyOn(storage, "upsertLatestSummaries").mockRejectedValueOnce(
            new Error("batch write failed"),
          )
        if (action === "failed cleanup") {
          const commit = storage.upsertLatestSummaries.bind(storage)
          vi.spyOn(storage, "upsertLatestSummaries").mockImplementationOnce(
            async (summaries) => {
              await commit(summaries)
              throw new Error("cleanup failed after commit")
            },
          )
        }
        nextWrite = flush()
      } else {
        expect.soft(result.current.isClearingHistory).toBe(true)
        await act(async () => recovery.resolve())
        expect(result.current.isClearingHistory).toBe(false)
        if (action === "failed retry")
          vi.mocked(storage.clearTarget).mockRejectedValueOnce(
            new Error("retry failed"),
          )
        act(() => {
          nextWrite = result.current.clearHistory()
          if (action === "failed retry")
            nextWrite = expect(nextWrite).rejects.toThrow("retry failed")
        })
      }
      await act(async () => {
        recovery.resolve()
        await nextWrite
      })
      const stored = await read(original)
      if (
        action === "newer batch" ||
        action === "failed cleanup" ||
        waitForClear
      ) {
        expect(stored?.status).toBe(STATUS.Pass)
        expect(stored?.probes.map((row) => row.id)).toEqual([
          PROBE.TextGeneration,
        ])
        return
      }
      if (action === "failed batch" || action === "failed retry") {
        expect(stored?.probes.map((row) => row.id)).toEqual([
          PROBE.TextGeneration,
          PROBE.ToolCalling,
        ])
        return
      }
      if (action === "newer clear") {
        expect(stored).toBeNull()
        expect(result.current.persistedSummary).toBeNull()
        return
      }
      expect(stored?.probes.map((row) => row.id)).toEqual([
        PROBE.TextGeneration,
        PROBE.ToolCalling,
      ])
      if (action === "another model") {
        expect(probe(PROBE.TextGeneration)?.result).toBeNull()
        expect(stored?.status).toBe(STATUS.Fail)
      } else {
        expect(stored?.status).toBe(STATUS.Pass)
        expect(probe(PROBE.TextGeneration)?.result?.status).toBe(STATUS.Pass)
      }
      expect(probe(PROBE.ToolCalling)?.result?.status).toBe(STATUS.Pass)
      expect(result.current.persistedSummary?.target).toEqual(
        result.current.historyTarget,
      )
    })

    it.each([
      "unchanged",
      "revisited",
      "revisited without storage",
      "remounted",
    ])(
      "restores APIONE history only for its own protocol after a failed clear (%s)",
      async (scenario) => {
        const original = await openDialog()
        await original.run(PROBE.TextGeneration, STATUS.Fail)
        const { gate, pending } = delayClear(
          original.result.current.clearHistory,
        )
        if (scenario === "remounted") original.unmount()
        const { result, probe } =
          scenario === "remounted" ? await openDialog() : original
        if (scenario.startsWith("revisited")) {
          act(() => result.current.setModelId(second))
          act(() => result.current.setModelId(first))
        }
        if (scenario === "revisited without storage") {
          vi.spyOn(storage, "getLatestSummary").mockRejectedValue(
            new Error("storage unavailable"),
          )
        }
        act(() => result.current.setApiType(API_TYPES.ANTHROPIC))
        await act(async () => {
          gate.reject(new Error("storage offline"))
          await expect(pending).rejects.toThrow("storage offline")
        })
        expect(result.current.persistedSummary).toBeNull()
        expect(probe(PROBE.TextGeneration)?.result).toBeNull()
        act(() => result.current.setApiType(API_TYPES.OPENAI_COMPATIBLE))
        expect(result.current.persistedSummary?.status).toBe(STATUS.Fail)
        expect(probe(PROBE.TextGeneration)?.result?.status).toBe(STATUS.Fail)
        // Repeat in the opposite direction, with matching history hidden at start.
        act(() => result.current.setApiType(API_TYPES.ANTHROPIC))
        const again = delayClear(result.current.clearHistory)
        act(() => result.current.setApiType(API_TYPES.OPENAI_COMPATIBLE))
        await act(async () => {
          again.gate.reject(new Error("storage offline"))
          await expect(again.pending).rejects.toThrow("storage offline")
        })
        expect(result.current.persistedSummary?.status).toBe(STATUS.Fail)
        expect(probe(PROBE.TextGeneration)?.result?.status).toBe(STATUS.Fail)
      },
    )

    it("keeps the new APIONE model's verdict if an earlier deletion fails", async () => {
      const { result, run, probe } = await openDialog()
      await run(PROBE.TextGeneration, STATUS.Fail)
      const original = requireHistoryTarget(result.current.historyTarget)
      const { gate, pending } = delayClear(result.current.clearHistory)
      await result.current.clearHistory()
      expect(storage.clearTarget).toHaveBeenCalledOnce()
      act(() => result.current.setModelId(second))
      await run(PROBE.ToolCalling, STATUS.Pass)
      await act(async () => {
        gate.reject(new Error("storage offline"))
        await expect(pending).rejects.toThrow("storage offline")
      })
      expect(probe(PROBE.TextGeneration)?.result).toBeNull()
      expect(probe(PROBE.ToolCalling)?.result?.status).toBe(STATUS.Pass)
      expect(result.current.persistedSummary?.target).toEqual(
        result.current.historyTarget,
      )
      expect((await storage.getLatestSummary(original))?.status).toBe(
        STATUS.Fail,
      )
    })

    it("removes an old APIONE drawing independently of a new text probe", async () => {
      const { result, probe } = await openDialog()
      mockRunPelicanTest.mockResolvedValueOnce({
        runAt: Date.now(),
        latencyMs: 9,
        text: "<svg/>",
        svg: "<svg/>",
      })
      act(() => result.current.tools.runPelican())
      await waitFor(() =>
        expect(result.current.tools.pelicanSummary).toBeTruthy(),
      )
      const { gate, pending } = delayClear(result.current.clearHistory)
      const next = createDeferred<ApiVerificationProbeResult>()
      mockRunApiVerificationProbe.mockReturnValueOnce(next.promise)
      act(() => result.current.runSingleProbe(PROBE.TextGeneration))
      await waitFor(() =>
        expect(probe(PROBE.TextGeneration)?.isRunning).toBe(true),
      )
      await act(async () => {
        gate.resolve()
        await pending
      })
      expect.soft(result.current.tools.pelican).toBeNull()
      expect.soft(result.current.tools.pelicanSummary).toBeNull()
      expect(probe(PROBE.TextGeneration)?.isRunning).toBe(true)
      await act(async () =>
        next.resolve({
          id: PROBE.TextGeneration,
          status: STATUS.Pass,
          latencyMs: 1,
          summary: "Success",
        }),
      )
      expect(probe(PROBE.TextGeneration)?.result?.status).toBe(STATUS.Pass)
    })

    it("keeps APIONE tools from racing deletion on the same model after switching keys", async () => {
      const { result, switchKey } = await openDialog()
      expect(result.current.tools.canRunPelican).toBe(true)
      const { gate, pending } = delayClear(result.current.clearHistory)
      switchKey()
      expect.soft(result.current.tools.canRunPelican).toBe(false)
      expect.soft(result.current.tools.contextCapacity?.canRun).toBe(false)
      act(() => result.current.tools.runPelican())
      await act(async () => {
        gate.resolve()
        await pending
      })
      expect(mockRunPelicanTest).not.toHaveBeenCalled()
      expect(result.current.tools.canRunPelican).toBe(true)
    })

    it("keeps a new APIONE drawing when an earlier model's clear finishes", async () => {
      const { result } = await openDialog()
      const { gate, pending } = delayClear(result.current.clearHistory)
      act(() => result.current.setModelId(second))
      mockRunPelicanTest.mockResolvedValueOnce({
        runAt: Date.now(),
        latencyMs: 9,
        text: "<svg/>",
        svg: "<svg/>",
      })
      act(() => result.current.tools.runPelican())
      await waitFor(() =>
        expect(result.current.tools.pelican?.svg).toBe("<svg/>"),
      )
      await act(async () => {
        gate.resolve()
        await pending
      })
      expect(result.current.tools.pelican?.svg).toBe("<svg/>")
      expect(result.current.tools.pelicanSummary?.modelId).toBe(second)
    })

    it.each(["none", "pending", "completed"])(
      "clears a delayed failure before saving a later tool pass (new inventory: %s)",
      async (refresh) => {
        const { result, other, switchKey, probe, run } = await openDialog()
        await run(PROBE.TextGeneration, STATUS.Fail)
        await run(PROBE.Models, STATUS.Pass)
        const target = requireHistoryTarget(result.current.historyTarget)
        const { gate, pending } = delayClear(result.current.clearHistory)
        expect(storage.clearTarget).toHaveBeenCalledWith(target)
        switchKey()
        expect(probe(PROBE.Models)?.result).toBeNull()
        const inventory = createDeferred<ApiVerificationProbeResult>()
        if (refresh === "completed") await run(PROBE.Models, STATUS.Pass)
        if (refresh === "pending") {
          mockRunApiVerificationProbe.mockReturnValueOnce(inventory.promise)
          act(() => result.current.runSingleProbe(PROBE.Models))
          await waitFor(() => expect(probe(PROBE.Models)?.isRunning).toBe(true))
        }
        await act(async () => {
          gate.resolve()
          await pending
        })
        expect(await storage.getLatestSummary(target)).toBeNull()
        expect.soft(result.current.persistedSummary).toBeNull()
        expect.soft(probe(PROBE.TextGeneration)?.result).toBeNull()
        if (refresh === "pending") {
          expect(result.current.targetLocked).toBe(true)
          await act(async () =>
            inventory.resolve({
              id: PROBE.Models,
              status: STATUS.Pass,
              latencyMs: 17,
              summary: other.id,
            }),
          )
          expect(result.current.targetLocked).toBe(false)
        }
        expect(probe(PROBE.Models)?.result?.summary).toBe(
          refresh === "none" ? undefined : other.id,
        )
        await run(PROBE.ToolCalling, STATUS.Pass)
        const saved = await storage.getLatestSummary(target)
        expect
          .soft(saved?.probes.map((row) => row.id))
          .toEqual([PROBE.ToolCalling])
        expect(saved?.status).toBe(STATUS.Pass)
      },
    )

    it("keeps a pending model save when a key change invalidates its inventory", async () => {
      const { result, switchKey, probe, run } = await openDialog()
      await run(PROBE.Models, STATUS.Pass)
      const gate = createDeferred<void>()
      const save = storage.upsertLatestSummary.bind(storage)
      const pending = vi
        .spyOn(storage, "upsertLatestSummary")
        .mockImplementationOnce(async (summary) => {
          await gate.promise
          return save(summary)
        })
      mockRunApiVerificationProbe.mockResolvedValueOnce({
        id: PROBE.ToolCalling,
        status: STATUS.Pass,
        latencyMs: 17,
        summary: "Tool pass",
      })
      act(() => result.current.runSingleProbe(PROBE.ToolCalling))
      await waitFor(() => expect(pending).toHaveBeenCalledOnce())
      switchKey()
      await act(async () => gate.resolve())
      await waitFor(() =>
        expect(result.current.persistedSummary?.status).toBe(STATUS.Pass),
      )
      expect(probe(PROBE.Models)?.result).toBeNull()
    })

    it.each(["same key", "switch", "switch and refresh", "switch and reject"])(
      "settles the edited model's delayed history read with %s",
      async (scenario) => {
        const { result, account, key, other, switchKey, probe, run } =
          await openDialog()
        const target = requireHistoryTarget(
          createAccountModelVerificationHistoryTarget(account.id, second),
        )
        const summary = createVerificationHistorySummary({
          target,
          apiType: API_TYPES.OPENAI_COMPATIBLE,
          preferredModelId: second,
          results: [
            {
              id: PROBE.ToolCalling,
              status: STATUS.Pass,
              latencyMs: 23,
              summary: "Saved tool",
            },
          ],
        })
        if (!summary) throw new Error("Expected model history")
        const stored = await storage.upsertLatestSummary(summary)
        await run(PROBE.Models, STATUS.Pass)
        const gate = createDeferred<void>()
        const load = storage.getLatestSummary.bind(storage)
        const delayed = gate.promise.then(() => load(target))
        const read = vi
          .spyOn(storage, "getLatestSummary")
          .mockReturnValueOnce(delayed)
        act(() => result.current.setModelId(second))
        expect(read).toHaveBeenCalledWith(target)
        expect(probe(PROBE.Models)?.result?.summary).toBe(key.id)
        if (scenario !== "same key") switchKey()
        if (scenario === "switch and refresh")
          await run(PROBE.Models, STATUS.Pass)
        const rejected = scenario === "switch and reject"
        await act(async () => {
          if (rejected) gate.reject(new Error("History unavailable"))
          else gate.resolve()
          await delayed.catch(() => null)
        })
        expect(result.current.persistedSummary).toEqual(
          rejected ? null : stored,
        )
        expect(probe(PROBE.ToolCalling)?.result?.summary).toBe(
          rejected ? undefined : "Saved tool",
        )
        expect(probe(PROBE.Models)?.result?.summary).toBe(
          scenario === "same key"
            ? key.id
            : scenario === "switch and refresh"
              ? other.id
              : undefined,
        )
      },
    )
  })

  it.each(["MiniMax-H3", "deepseek-v4-flash"])(
    "resolves APIONE checks and history for each edited model starting at %s",
    async (initialModelId) => {
      const { account } = setupApione()
      const { result } = renderHook(useVerifyApiDialogViewModel, {
        initialProps: {
          isOpen: true,
          account,
          initialModelId,
          modelCatalog: apioneModels,
        },
      })
      await waitFor(() =>
        expect(result.current.selectedRuntimeKey).toBeTruthy(),
      )
      for (const model of ["kling-3.0", "gemini-3.1-flash-tts-preview"]) {
        act(() => result.current.setModelId(model))
        expect(result.current.probes.map((p) => p.definition.id)).toEqual([
          PROBE.Models,
        ])
        expect(result.current.historyTarget).toBeNull()
      }
      const image = "doubao-seedream-3-0-t2i-250415"
      act(() => result.current.setModelId(image))
      expect(result.current.probes.map((p) => p.definition.id)).toEqual([
        PROBE.Models,
        PROBE.ImageGeneration,
      ])
      mockRunApiVerificationProbe.mockResolvedValue({
        id: PROBE.ImageGeneration,
        status: STATUS.Pass,
        latencyMs: 42,
        summary: "Image",
      })
      act(() => result.current.runSingleProbe(PROBE.ImageGeneration))
      const target = (id: string) =>
        requireHistoryTarget(
          createAccountModelVerificationHistoryTarget(account.id, id),
        )
      await waitFor(() =>
        expect(result.current.persistedSummary?.target).toEqual(target(image)),
      )
      expect(
        await verificationResultHistoryStorage.getLatestSummary(
          target(initialModelId),
        ),
      ).toBeNull()
      act(() => result.current.setModelId("other-image"))
      expect(result.current.hasAnyResult).toBe(false)
      act(() => result.current.setModelId(image))
      await waitFor(() =>
        expect(result.current.persistedSummary?.target).toEqual(target(image)),
      )
      expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledOnce()
    },
  )

  it.each(["deepseek-v4-flash", "doubao-seedream-3-0-t2i-250415"])(
    "keeps a successful APIONE inventory read out of %s history",
    async (initialModelId) => {
      const { account } = setupApione()
      const { result } = renderHook(useVerifyApiDialogViewModel, {
        initialProps: {
          isOpen: true,
          account,
          initialModelId,
          modelCatalog: apioneModels,
        },
      })
      await waitFor(() =>
        expect(result.current.selectedRuntimeKey).toBeTruthy(),
      )
      mockRunApiVerificationProbe.mockResolvedValue({
        id: PROBE.Models,
        status: STATUS.Pass,
        latencyMs: 1,
        summary: "Inventory",
      })
      act(() => result.current.runSingleProbe(PROBE.Models))
      await waitFor(() =>
        expect(result.current.hasAnyResult && result.current.canClose).toBe(
          true,
        ),
      )
      expect(result.current.persistedSummary).toBeNull()
      expect(
        await verificationResultHistoryStorage.getLatestSummary(
          requireHistoryTarget(result.current.historyTarget),
        ),
      ).toBeNull()
    },
  )

  it.each([true, false])(
    "keeps OpenAI history out of Claude rows and subsequent saves (catalog %s)",
    async (catalog) => {
      const { account } = setupApione()
      const initialModelId = "deepseek-v4-flash"
      const target = requireHistoryTarget(
        createAccountModelVerificationHistoryTarget(account.id, initialModelId),
      )
      const summary = createVerificationHistorySummary({
        target,
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        preferredModelId: initialModelId,
        results: [
          {
            id: PROBE.TextGeneration,
            status: STATUS.Pass,
            latencyMs: 20,
            summary: "OpenAI response",
          },
        ],
      })
      if (!summary) throw new Error("Expected model history")
      await verificationResultHistoryStorage.upsertLatestSummary(summary)
      const read = vi.spyOn(
        verificationResultHistoryStorage,
        "getLatestSummary",
      )
      const { result } = renderHook(useVerifyApiDialogViewModel, {
        initialProps: {
          isOpen: true,
          account,
          initialModelId,
          modelCatalog: catalog ? apioneModels : undefined,
          initialRequestProfile: API_VERIFICATION_REQUEST_PROFILES.Claude,
        },
      })
      expect(read).toHaveBeenCalledWith(target)
      await act(async () => {
        await read.mock.results[0]?.value
      })
      expect(result.current.apiType).toBe(API_TYPES.ANTHROPIC)
      expect(result.current.persistedSummary).toBeNull()
      expect(result.current.hasAnyResult).toBe(false)
      mockRunApiVerificationProbe.mockResolvedValueOnce({
        id: PROBE.ToolCalling,
        status: STATUS.Pass,
        latencyMs: 8,
        summary: "Claude tools",
      })
      act(() => result.current.runSingleProbe(PROBE.ToolCalling))
      await waitFor(() =>
        expect(result.current.persistedSummary?.apiType).toBe(
          API_TYPES.ANTHROPIC,
        ),
      )
      expect(
        result.current.persistedSummary?.probes.map((probe) => probe.id),
      ).toEqual([PROBE.ToolCalling])
    },
  )

  it.each([true, false])(
    "keeps the CLI enhancement choice (%s) across an APIONE media model",
    async (enhanced) => {
      const { account } = setupApione()
      const initialModelId = "deepseek-v4-flash"
      const { result } = renderHook(useVerifyApiDialogViewModel, {
        initialProps: {
          isOpen: true,
          account,
          initialModelId,
          modelCatalog: apioneModels,
          initialRequestProfile: API_VERIFICATION_REQUEST_PROFILES.Claude,
        },
      })
      await waitFor(() =>
        expect(result.current.selectedRuntimeKey).toBeTruthy(),
      )
      expect(result.current.requestProfileEnhanced).toBe(true)
      if (!enhanced) act(() => result.current.setRequestProfileEnhanced(false))

      act(() => result.current.setModelId("MiniMax-H3"))
      expect(result.current.requestProfileEnhanced).toBe(false)
      expect(result.current.canChangeRequestProfile).toBe(false)

      act(() => result.current.setModelId(initialModelId))
      expect(result.current.requestProfileEnhanced).toBe(false)
      act(() =>
        result.current.setRequestProfile(
          API_VERIFICATION_REQUEST_PROFILES.Codex,
        ),
      )
      expect(result.current.requestProfileEnhanced).toBe(enhanced)
    },
  )

  it("preserves a failed APIONE model verdict when the CLI inventory passes and limits a media switch", async () => {
    const { account } = setupApione()
    const initialModelId = "deepseek-v4-flash"
    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: {
        isOpen: true,
        account,
        initialModelId,
        modelCatalog: apioneModels,
        initialRequestProfile: API_VERIFICATION_REQUEST_PROFILES.Claude,
      },
    })
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeTruthy())
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: PROBE.TextGeneration,
      status: STATUS.Fail,
      latencyMs: 12,
      summary: "Failed",
    })
    act(() => result.current.runSingleProbe(PROBE.TextGeneration))
    await waitFor(() =>
      expect(result.current.persistedSummary?.status).toBe(STATUS.Fail),
    )
    const saved = result.current.persistedSummary
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: PROBE.Models,
      status: STATUS.Pass,
      latencyMs: 9,
      summary: "Available",
    })
    act(() => result.current.runSingleProbe(PROBE.Models))
    await waitFor(() =>
      expect(
        result.current.probes.find((p) => p.definition.id === PROBE.Models)
          ?.result?.status,
      ).toBe(STATUS.Pass),
    )
    expect(
      await verificationResultHistoryStorage.getLatestSummary(
        requireHistoryTarget(result.current.historyTarget),
      ),
    ).toEqual(saved)
    const reopened = renderHook(useVerifyApiDialogViewModel, {
      initialProps: {
        isOpen: true,
        account,
        initialModelId,
        modelCatalog: apioneModels,
        initialRequestProfile: API_VERIFICATION_REQUEST_PROFILES.Claude,
      },
    })
    await waitFor(() =>
      expect(reopened.result.current.persistedSummary).toEqual(saved),
    )
    reopened.unmount()
    act(() => result.current.setModelId("MiniMax-H3"))
    expect(result.current.requestProfile).toBe(
      API_VERIFICATION_REQUEST_PROFILES.Default,
    )
    expect(result.current.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
    expect(result.current.hasAnyResult).toBe(false)
    expect(result.current.persistedSummary).toBeNull()
  })

  it.each(["missing", "empty", "failed"])(
    "avoids direct test advice for APIONE inventory-only models (%s)",
    async (scenario) => {
      const { account } = setupApione()
      mockRunApiVerificationProbe.mockResolvedValue({
        id: PROBE.Models,
        status: scenario === "failed" ? STATUS.Fail : STATUS.Pass,
        latencyMs: 1,
        summary: "Inventory",
        output: {
          modelIdsPreview: scenario === "missing" ? ["deepseek-v4-flash"] : [],
        },
      })
      render(
        <VerifyApiDialog
          isOpen
          onClose={vi.fn()}
          account={account}
          initialModelId="veo-3-unlisted"
          modelCatalog={apioneModels}
        />,
      )
      const row = await screen.findByTestId("verify-probe-models")
      const run = within(row).getByRole("button", { name: /actions.runOne/ })
      await waitFor(() => expect(run).toBeEnabled())
      await userEvent.setup().click(run)
      await screen.findByText(/actions.retry/)
      expect(
        screen.queryAllByText(
          /modelsResult.currentMissing|modelCheck\.(missing|empty|failed|variant)/,
        ),
      ).toHaveLength(0)
      if (scenario === "missing") {
        expect(
          screen.getAllByText(/modelsResult.inventoryMissing/),
        ).toHaveLength(2)
        fireEvent.change(screen.getByRole("textbox", { name: /meta.model$/ }), {
          target: { value: "unlisted-text" },
        })
        expect(screen.getByText(/modelsResult.currentMissing/)).toBeVisible()
      } else {
        expect(
          screen.getByText(
            scenario === "failed"
              ? /modelCheck.inventoryFailed/
              : /summaries.noModelsReturned/,
          ),
        ).toBeVisible()
        expect(screen.getByText(/modelCheck.retry/)).toBeVisible()
      }
    },
  )

  it("checks only the key inventory without marking an unsupported generation model as tested", async () => {
    const { account, key } = setupApione()
    const modelId = "gemini-3.1-flash-tts-preview"
    mockRunApiVerificationProbe.mockResolvedValue({
      id: PROBE.Models,
      status: STATUS.Pass,
      latencyMs: 1,
      summary: "Inventory returned",
    })
    render(
      <VerifyApiDialog
        isOpen
        onClose={vi.fn()}
        account={account}
        initialModelId={modelId}
        modelCatalog={apioneModels}
      />,
    )
    const run = await screen.findByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runAll",
    })
    await waitFor(() => expect(run).toBeEnabled())
    expect(screen.getAllByTestId(/^verify-probe-/)).toHaveLength(1)
    expect(
      screen.getByText(
        "aiApiVerification:verifyDialog.modalityNotice.modelsOnly",
      ),
    ).toBeVisible()
    expect(
      screen.queryByText("aiApiVerification:verifyDialog.sections.onDemand"),
    ).not.toBeInTheDocument()
    await userEvent.setup().click(run)
    await waitFor(() =>
      expect(mockCompleteProductAnalyticsAction).toHaveBeenCalled(),
    )
    expect(mockRunApiVerificationProbe).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        probeId: PROBE.Models,
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: key.baseUrl,
      }),
    )
    expect(
      await verificationResultHistoryStorage.getLatestSummary(
        createAccountModelVerificationHistoryTarget(account.id, modelId)!,
      ),
    ).toBeNull()
  })

  it("offers models discovered by the Models probe in the prompt selector", async () => {
    const user = userEvent.setup()
    const account = buildDisplaySiteData()
    const key = buildServiceCredentialRuntimeKey(account, {
      kind: "singleton_service_key",
      service: "codex",
      label: "Codex",
      key: "credential",
      isAuthenticated: true,
      baseUrl: account.baseUrl,
    })
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
    mockRunApiVerificationProbe.mockResolvedValue({
      id: "models",
      status: "pass",
      latencyMs: 1,
      summary: "Models found",
      output: { modelIdsPreview: ["discovered-model"] },
    })
    render(
      <VerifyApiDialog
        isOpen
        onClose={vi.fn()}
        account={account}
        initialModelId="initial-model"
      />,
    )
    const models = await screen.findByTestId("verify-probe-models")
    const run = within(models).getByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runOne",
    })
    await waitFor(() => expect(run).toBeEnabled())
    await user.click(run)
    await waitFor(() =>
      expect(mockRunApiVerificationProbe).toHaveBeenCalledOnce(),
    )
    await waitFor(() =>
      expect(getVerificationHeader(models)).toHaveTextContent("Models found"),
    )
    expect(await screen.findByText(/modelCheck.missing/)).toBeVisible()
    await user.click(
      within(screen.getByTestId("verify-probe-text-generation")).getByRole(
        "button",
        { name: "aiApiVerification:verifyDialog.probes.text-generation" },
      ),
    )
    await user.click(
      screen.getByRole("button", {
        name: "aiApiVerification:verifyDialog.meta.model",
      }),
    )
    expect(
      await screen.findByRole("option", { name: "discovered-model" }),
    ).toBeVisible()
  })

  it("retries on the same account protocol without changing the explicit enhancement opt-out", async () => {
    const user = userEvent.setup()
    mockFetchAccountTokens.mockResolvedValue([
      buildNewApiToken({ key: "synthetic-key" }),
    ])
    const original = {
      id: PROBE.TextGeneration,
      mode: MODE.Streaming,
      requestProfile: API_VERIFICATION_REQUEST_PROFILES.Codex,
      status: STATUS.Fail,
      latencyMs: 1,
      input: {
        apiType: API_TYPES.OPENAI,
        modelId: "gpt-test",
        prompt: "Reply OK",
      },
      output: { inferredHttpStatus: 400 },
      summary: "Tools required",
    }
    mockRunApiVerificationProbe
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce({
        id: PROBE.TextGeneration,
        status: STATUS.Pass,
        latencyMs: 1,
        summary: "OK",
      })
    render(
      <VerifyApiDialog
        isOpen
        onClose={vi.fn()}
        account={buildDisplaySiteData()}
        initialModelId="gpt-test"
        initialRequestProfile={API_VERIFICATION_REQUEST_PROFILES.Codex}
      />,
    )
    const enhancement = await screen.findByRole("switch", {
      name: /enhancedLabel/,
    })
    await user.click(enhancement)
    const text = within(
      screen.getByTestId(`verify-probe-${PROBE.TextGeneration}`),
    )
    const run = text.getByRole("button", { name: /actions.runOne/ })
    await waitFor(() => expect(run).toBeEnabled())
    await user.click(run)
    await user.click(
      text.getByRole("button", { name: /probes.text-generation/ }),
    )
    const retry = await screen.findByRole("region", { name: /cliRetry.single/ })
    expect(retry).toHaveTextContent(/cliRetry.same/)
    expect(mockRunApiVerificationProbe).toHaveBeenCalledOnce()
    await user.click(
      within(retry).getByRole("button", { name: /OpenAI Responses/ }),
    )
    await waitFor(() =>
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2),
    )
    expect(mockRunApiVerificationProbe).toHaveBeenLastCalledWith(
      expect.objectContaining({
        probeId: PROBE.TextGeneration,
        apiType: API_TYPES.OPENAI,
        requestProfile: API_VERIFICATION_REQUEST_PROFILES.Codex,
        requestProfileEnhanced: true,
        probePromptOverrides: { [PROBE.TextGeneration]: "Reply OK" },
      }),
    )
    expect(enhancement).not.toBeChecked()
  })

  it("opens a CLI shortcut with editable protocol and normal test order", async () => {
    const user = userEvent.setup()
    mockProbeDefinitions.mockReturnValue([
      { id: "models", requiresModelId: false },
      { id: "text-generation", requiresModelId: true },
      { id: "tool-calling", requiresModelId: true },
    ])
    const account = buildDisplaySiteData()
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([])
    render(
      <VerifyApiDialog
        isOpen
        onClose={() => {}}
        account={account}
        initialModelId="test-model"
        initialRequestProfile="claude"
      />,
    )
    await waitFor(() =>
      expect(
        screen.getByRole("combobox", {
          name: "aiApiVerification:verifyDialog.meta.requestProfile",
        }),
      ).toHaveTextContent(
        "aiApiVerification:verifyDialog.requestProfiles.claude",
      ),
    )
    expect(
      screen.getByRole("combobox", {
        name: "aiApiVerification:verifyDialog.meta.apiType",
      }),
    ).toHaveTextContent("aiApiVerification:verifyDialog.apiTypes.anthropic")
    expect(
      screen
        .getAllByTestId(/^verify-probe-/)
        .map((node) => node.getAttribute("data-testid")),
    ).toEqual([
      "verify-probe-models",
      "verify-probe-text-generation",
      "verify-probe-tool-calling",
    ])
    expect(
      screen.getByRole("combobox", {
        name: "aiApiVerification:verifyDialog.meta.apiType",
      }),
    ).toBeEnabled()
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    expect(screen.queryByTestId("cli-tool-comparison")).not.toBeInTheDocument()
    expect(
      screen.getByText(
        "aiApiVerification:verifyDialog.requestProfiles.shortcutHint",
      ),
    ).toBeVisible()
    expect(screen.getByRole("switch", { name: /enhancedLabel/ })).toBeChecked()
    await user.click(screen.getByRole("switch", { name: /enhancedLabel/ }))
    await user.click(
      screen.getByRole("combobox", {
        name: "aiApiVerification:verifyDialog.meta.apiType",
      }),
    )
    await user.click(
      screen.getByRole("option", {
        name: "aiApiVerification:verifyDialog.apiTypes.openaiCompatible",
      }),
    )
    expect(
      screen.getByRole("combobox", {
        name: "aiApiVerification:verifyDialog.meta.requestProfile",
      }),
    ).toHaveTextContent("aiApiVerification:verifyDialog.requestProfiles.claude")
    expect(
      screen.getByRole("switch", { name: /enhancedLabel/ }),
    ).not.toBeChecked()
    expect(
      screen.queryByText(
        "aiApiVerification:verifyDialog.requestProfiles.shortcutHint",
      ),
    ).not.toBeInTheDocument()
    expect(
      screen.getByText(
        "aiApiVerification:verifyDialog.requestProfiles.protocolMismatch",
      ),
    ).toBeVisible()
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
  })

  it.each(["known-secret", "sk-known-secret"])(
    "restores account capacity for effective New API secret %s without fetching credentials",
    async (secret) => {
      const { contextCapacityHistory } =
        await import("~/services/verification/verificationResultHistory/contextCapacityHistory")
      const account = buildDisplaySiteData({ siteType: SITE_TYPES.NEW_API })
      const runtime = buildServiceCredentialRuntimeKey(account, {
        kind: "singleton_service_key",
        service: "codex",
        label: "Codex",
        key: secret,
        isAuthenticated: true,
        baseUrl: "https://runtime.example.invalid",
      })
      const request = {
        apiType: "openai-compatible" as const,
        baseUrl: runtime.baseUrl,
        apiKey: "sk-known-secret",
        modelId: "gpt-test",
      }
      const target = requireHistoryTarget(
        createAccountModelVerificationHistoryTarget(account.id, "gpt-test"),
      )
      await contextCapacityHistory.save(
        request,
        {
          lowerBoundTokens: 4096,
          reason: "test-limit",
          attempts: [],
          counter: { encoding: "o200k_base", estimated: true },
        },
        target,
      )
      mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([runtime])
      const first = renderHook(useVerifyApiDialogViewModel, {
        initialProps: { isOpen: true, account, initialModelId: "gpt-test" },
      })
      await waitFor(() =>
        expect(
          first.result.current.tools.contextCapacity?.history?.lowerBoundTokens,
        ).toBe(4096),
      )
      expect(mockResolveDisplayAccountRuntimeKeySecret).not.toHaveBeenCalled()
      await act(async () => first.result.current.clearHistory())
      expect(first.result.current.tools.contextCapacity?.history).toBeNull()
      first.unmount()
      await contextCapacityHistory.save(
        request,
        {
          lowerBoundTokens: 4096,
          reason: "test-limit",
          attempts: [],
          counter: { encoding: "o200k_base", estimated: true },
        },
        target,
      )
      mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([
        {
          ...runtime,
          secret: "rotated",
          baseUrl: "https://changed.example.invalid",
        },
      ])
      const second = renderHook(useVerifyApiDialogViewModel, {
        initialProps: { isOpen: true, account, initialModelId: "gpt-test" },
      })
      await waitFor(() =>
        expect(second.result.current.selectedRuntimeKey?.secret).toBe(
          "rotated",
        ),
      )
      expect(second.result.current.tools.contextCapacity?.history).toBeNull()
      expect(mockResolveDisplayAccountRuntimeKeySecret).not.toHaveBeenCalled()
    },
  )

  it.each(["masked", "empty"])(
    "restores %s New API capacity history after a run through the real secret resolver",
    async (inventory) => {
      const realRegistry = await vi.importActual<
        typeof import("~/services/apiAdapters/registry")
      >("~/services/apiAdapters/registry")
      vi.spyOn(siteCapabilities, "getSiteTypeCapabilities").mockReturnValue(
        realRegistry.getSiteTypeCapabilities(SITE_TYPES.NEW_API),
      )
      const realApi = await vi.importActual<
        typeof import("~/services/accounts/utils/apiServiceRequest")
      >("~/services/accounts/utils/apiServiceRequest")
      mockResolveDisplayAccountRuntimeKeySecret.mockImplementation(
        realApi.resolveDisplayAccountRuntimeKeySecret,
      )
      const account = buildDisplaySiteData({
        id: `masked-capacity-${inventory}`,
        siteType: SITE_TYPES.NEW_API,
        baseUrl: `https://${inventory}.masked-capacity.example.invalid`,
      })
      const runtime = {
        ...buildNewApiRuntimeKey(
          account,
          buildNewApiToken({
            id: 73291,
            key: "sk-visible****suffix",
            status: 1,
          }),
        ),
        keyMask: { prefix: "sk-visible", suffix: "suffix" },
        ...(inventory === "empty" ? { secret: "" } : {}),
      }
      mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([runtime])
      let reveals = 0
      server.use(
        http.get(`${account.baseUrl}/api/token/73291`, () =>
          HttpResponse.json({
            success: true,
            data: buildNewApiToken({
              id: 73291,
              key: "sk-visible****suffix",
              status: 1,
            }),
          }),
        ),
        http.post(`${account.baseUrl}/api/token/73291/key`, () => {
          reveals++
          return HttpResponse.json({
            success: true,
            data: { key: "masked-resolved-secret" },
          })
        }),
      )
      const capacity =
        await import("~/services/verification/modelQuality/contextCapacityRun")
      const run = vi.spyOn(capacity, "runContextCapacity").mockResolvedValue({
        lowerBoundTokens: 4096,
        reason: "test-limit",
        attempts: [],
        counter: { encoding: "o200k_base", estimated: true },
      })
      const props = { isOpen: true, account, initialModelId: "gpt-test" }
      try {
        const first = renderHook(useVerifyApiDialogViewModel, {
          initialProps: props,
        })
        await waitFor(() =>
          expect(first.result.current.tools.contextCapacity?.canRun).toBe(true),
        )
        expect(reveals).toBe(0)
        act(() => first.result.current.tools.contextCapacity!.run())
        await waitFor(() =>
          expect(first.result.current.tools.contextCapacity?.running).toBe(
            false,
          ),
        )
        expect(first.result.current.tools.contextCapacity?.error).toBeNull()
        await waitFor(() =>
          expect(
            first.result.current.tools.contextCapacity?.history
              ?.lowerBoundTokens,
          ).toBe(4096),
        )
        expect(run).toHaveBeenCalledWith(
          expect.objectContaining({ apiKey: "sk-masked-resolved-secret" }),
        )
        expect(reveals).toBe(1)
        first.unmount()
        const second = renderHook(useVerifyApiDialogViewModel, {
          initialProps: props,
        })
        await waitFor(() =>
          expect(
            second.result.current.tools.contextCapacity?.history
              ?.lowerBoundTokens,
          ).toBe(4096),
        )
        expect(
          second.result.current.tools.contextCapacity?.history
            ?.requiresCredentialVerification,
        ).toBe(true)
        expect(reveals).toBe(1)
        expect(mockResolveDisplayAccountRuntimeKeySecret).toHaveBeenCalledOnce()
      } finally {
        run.mockRestore()
      }
    },
  )

  it.each([
    [undefined, "aiApiVerification:verifyDialog.unreadableKeyHint"],
    ["gpt-test", "modelList:keyDialog.secretUnavailable"],
  ])(
    "guides unreadable key recovery for model %s",
    async (initialModelId, hint) => {
      const account = buildDisplaySiteData()
      const key = buildNewApiRuntimeKey(account, buildNewApiToken({ key: "" }))
      mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([
        { ...key, capabilities: { ...key.capabilities, verify: false } },
      ])
      render(
        <VerifyApiDialog
          isOpen
          onClose={vi.fn()}
          account={account}
          initialModelId={initialModelId}
        />,
      )
      expect(await screen.findByText(hint)).toBeVisible()
      expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    },
  )

  it("blocks capacity when no runtime key is available", async () => {
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([])
    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: {
        isOpen: true,
        onClose: vi.fn(),
        account: buildDisplaySiteData(),
        initialModelId: "gpt-test",
      },
    })
    await waitFor(() => expect(result.current.isLoadingRuntimeKeys).toBe(false))
    expect(result.current.tools.contextCapacity?.canRun).toBe(false)
  })

  it("explains credential-library recovery for keys only revealed at creation", async () => {
    vi.spyOn(siteCapabilities, "getSiteTypeCapabilities").mockReturnValue({
      siteType: SITE_TYPES.VERCEL_AI_GATEWAY,
      account: {
        keyResourceManagement: {
          inventorySecretAvailability: "create-response-only",
        },
      },
    } as any)
    mockFetchAccountTokens.mockResolvedValue([])
    const onManageModelKey = vi.fn()
    render(
      <VerifyApiDialog
        isOpen
        onClose={() => {}}
        account={buildDisplaySiteData({
          siteType: SITE_TYPES.VERCEL_AI_GATEWAY,
        })}
        onManageModelKey={onManageModelKey}
        initialModelId="deepseek/deepseek-v4.1-flash-1017"
      />,
    )
    expect(
      await screen.findByText(
        "aiApiVerification:verifyDialog.associatedCredentialHint",
      ),
    ).toBeVisible()
    await userEvent.setup().click(
      screen.getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.manageModelKey",
      }),
    )
    expect(onManageModelKey).toHaveBeenCalledOnce()
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
  })

  it("shows key loading inside the key select and restores selection when loaded", async () => {
    const pending = createDeferred<AccountRuntimeKey[]>()
    const account = buildDisplaySiteData({ siteType: SITE_TYPES.NEW_API })
    const key = buildServiceCredentialRuntimeKey(account, {
      kind: "singleton_service_key",
      service: "codex",
      label: "Loaded key",
      key: "synthetic-key",
      isAuthenticated: true,
      baseUrl: account.baseUrl,
    })
    mockFetchDisplayAccountRuntimeKeys.mockReturnValueOnce(pending.promise)
    render(
      <VerifyApiDialog
        isOpen
        onClose={() => {}}
        account={account}
        initialModelId="gpt-test"
      />,
    )
    const select = await screen.findByRole("combobox", {
      name: "aiApiVerification:verifyDialog.meta.runtimeKey",
    })
    await waitFor(() =>
      expect(select).toHaveTextContent(
        "aiApiVerification:verifyDialog.loadingRuntimeKeysHint",
      ),
    )
    expect(select).toHaveAttribute("aria-busy", "true")
    expect(select).toBeDisabled()
    expect(
      screen.getAllByText(
        "aiApiVerification:verifyDialog.loadingRuntimeKeysHint",
      ),
    ).toHaveLength(1)
    await act(async () => {
      pending.resolve([key])
      await pending.promise
    })
    await waitFor(() => expect(select).toHaveTextContent("Loaded key"))
    expect(select).toBeEnabled()
    expect(select).not.toHaveAttribute("aria-busy", "true")
    expect(
      screen.queryByText(
        "aiApiVerification:verifyDialog.loadingRuntimeKeysHint",
      ),
    ).not.toBeInTheDocument()
  })

  it("lets an account text test opt into a CLI profile and resets it on reopening", async () => {
    const account = buildDisplaySiteData({ id: "profile-selection" })
    const key = buildServiceCredentialRuntimeKey(account, {
      kind: "singleton_service_key",
      service: "codex",
      label: "Codex",
      key: "credential",
      isAuthenticated: true,
      baseUrl: account.baseUrl,
    })
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
    mockRunApiVerificationProbe.mockResolvedValue({
      id: "text-generation",
      status: "pass",
      latencyMs: 1,
      summary: "OK",
    })
    const props = { isOpen: true, account, initialModelId: "gpt-4o" }
    const { result, rerender } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: props,
    })
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeTruthy())
    expect(result.current.requestProfile).toBe("default")
    act(() =>
      result.current.setRequestProfile(API_VERIFICATION_REQUEST_PROFILES.Codex),
    )
    expect(result.current.apiType).toBe("openai")
    expect(result.current.requestProfileEnhanced).toBe(true)
    act(() => result.current.runSingleProbe("text-generation"))
    await waitFor(() =>
      expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
        expect.objectContaining({
          requestProfile: API_VERIFICATION_REQUEST_PROFILES.Codex,
          requestProfileEnhanced: true,
          probeId: "text-generation",
        }),
      ),
    )
    await waitFor(() => expect(result.current.canClose).toBe(true))
    rerender({ ...props, isOpen: false })
    rerender(props)
    expect(result.current.requestProfile).toBe("default")
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeTruthy())
  })

  it("dynamically updates modality and probe definitions when modelId changes in input", async () => {
    const account = buildDisplaySiteData({ id: "session-a" })
    const key = buildServiceCredentialRuntimeKey(account, {
      kind: "singleton_service_key",
      service: "codex",
      label: "Codex",
      key: "credential",
      isAuthenticated: true,
      baseUrl: account.baseUrl,
    })
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
    const props = { isOpen: true, account, initialModelId: "gpt-4o" }
    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: props,
    })
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeTruthy())
    expect(result.current.modelModality).toBe("text")
    expect(result.current.probes.map((p) => p.definition.id)).toEqual([
      "models",
      "text-generation",
      "tool-calling",
      "structured-output",
      "web-search",
    ])

    act(() => {
      result.current.setModelId("text-embedding-3-small")
    })

    await waitFor(() => {
      expect(result.current.modelModality).toBe("embedding")
    })
    expect(result.current.probes.map((p) => p.definition.id)).toEqual([
      "models",
      "embedding",
    ])
  })

  it("clears outcomes from another API protocol without changing the model", async () => {
    const account = buildDisplaySiteData({ id: "protocol-switch" })
    const key = buildServiceCredentialRuntimeKey(account, {
      kind: "singleton_service_key",
      service: "codex",
      label: "Codex",
      key: "credential",
      isAuthenticated: true,
      baseUrl: account.baseUrl,
    })
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
    mockRunApiVerificationProbe.mockResolvedValue({
      id: "text-generation",
      status: "pass",
      latencyMs: 1,
      summary: "Old protocol",
    })
    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: { isOpen: true, account, initialModelId: "gpt-4o" },
    })
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeTruthy())
    act(() => result.current.runSingleProbe("text-generation"))
    await waitFor(() => expect(result.current.hasAnyResult).toBe(true))

    act(() => result.current.setApiType(API_TYPES.ANTHROPIC))

    await waitFor(() => expect(result.current.hasAnyResult).toBe(false))
    expect(result.current.modelId).toBe("gpt-4o")
  })

  it.each(["target", "reopen"] as const)(
    "ignores a late account probe after %s",
    async (transition) => {
      const account = buildDisplaySiteData({ id: "session-a" })
      const key = buildServiceCredentialRuntimeKey(account, {
        kind: "singleton_service_key",
        service: "codex",
        label: "Codex",
        key: "credential",
        isAuthenticated: true,
        baseUrl: account.baseUrl,
      })
      mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
      mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
      const oldRequest = createDeferred<ApiVerificationProbeResult>()
      const newRequest = createDeferred<ApiVerificationProbeResult>()
      mockRunApiVerificationProbe
        .mockReturnValueOnce(oldRequest.promise)
        .mockReturnValueOnce(newRequest.promise)
      const props = { isOpen: true, account, initialModelId: "test-model" }
      const { result, rerender } = renderHook(useVerifyApiDialogViewModel, {
        initialProps: props,
      })
      await waitFor(() =>
        expect(result.current.selectedRuntimeKey).toBeTruthy(),
      )
      act(() => result.current.runSingleProbe("text-generation"))
      await waitFor(() =>
        expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(1),
      )
      if (transition === "reopen") rerender({ ...props, isOpen: false })
      rerender(
        transition === "target"
          ? { ...props, account: { ...account, id: "session-b" } }
          : props,
      )
      await waitFor(() =>
        expect(result.current.selectedRuntimeKey).toBeTruthy(),
      )
      act(() => result.current.runSingleProbe("text-generation"))
      await waitFor(() =>
        expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2),
      )
      await act(async () => {
        oldRequest.resolve({
          id: "text-generation",
          status: "pass",
          latencyMs: 1,
          summary: "old",
        })
        await oldRequest.promise
      })
      expect(
        result.current.probes.find(
          (row) => row.definition.id === "text-generation",
        )?.isRunning,
      ).toBe(true)
      expect(result.current.persistedSummary).toBeNull()
      await act(async () => {
        newRequest.resolve({
          id: "text-generation",
          status: "pass",
          latencyMs: 1,
          summary: "new",
        })
        await newRequest.promise
      })
      await waitFor(() =>
        expect(
          result.current.probes.find(
            (row) => row.definition.id === "text-generation",
          )?.result?.summary,
        ).toBe("new"),
      )
    },
  )

  it("uses the selected mode and keeps completed results labeled when the selection changes", async () => {
    const user = userEvent.setup()
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "secret",
        status: 1,
        name: "token-1",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])
    let finishProbe!: () => void
    mockRunApiVerificationProbe.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishProbe = () =>
            resolve({
              id: "text-generation",
              status: "pass",
              latencyMs: 12,
              summary: "Text generation succeeded",
              mode: "non-streaming",
            })
        }),
    )

    render(
      <VerifyApiDialog
        isOpen
        onClose={() => {}}
        initialModelId="gpt-test"
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.invalid",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
      />,
    )

    const modeSelect = await screen.findByRole("combobox", {
      name: "aiApiVerification:verifyDialog.meta.mode",
    })
    expect(modeSelect).toHaveTextContent(
      "aiApiVerification:verifyDialog.modes.streaming",
    )
    await user.click(modeSelect)
    await user.click(
      await screen.findByRole("option", {
        name: "aiApiVerification:verifyDialog.modes.nonStreaming",
      }),
    )
    const probeCard = screen.getByTestId("verify-probe-text-generation")
    const runButton = within(probeCard).getByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runOne",
    })
    await waitFor(() => expect(runButton).toBeEnabled())
    await user.click(runButton)
    expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "non-streaming",
        probeId: "text-generation",
      }),
    )
    expect(modeSelect).toBeDisabled()

    await act(async () => finishProbe())
    expect(
      await within(
        within(probeCard)
          .getByRole("button", {
            name: "aiApiVerification:verifyDialog.probes.text-generation",
          })
          .closest<HTMLElement>("[data-verification-summary]")!,
      ).findByText("aiApiVerification:verifyDialog.modes.nonStreaming"),
    ).toBeVisible()
    await waitFor(() => expect(modeSelect).toBeEnabled())
    await user.click(modeSelect)
    await user.click(
      await screen.findByRole("option", {
        name: "aiApiVerification:verifyDialog.modes.streaming",
      }),
    )
    expect(
      within(
        within(probeCard)
          .getByRole("button", {
            name: "aiApiVerification:verifyDialog.probes.text-generation",
          })
          .closest<HTMLElement>("[data-verification-summary]")!,
      ).getByText("aiApiVerification:verifyDialog.modes.nonStreaming"),
    ).toBeVisible()
  })

  it.each([
    ["claude-3-5-sonnet", "aiApiVerification:verifyDialog.apiTypes.anthropic"],
    ["gemini-2.5-flash", "aiApiVerification:verifyDialog.apiTypes.google"],
  ])(
    "keeps AUTO protocol initialization for %s",
    async (initialModelId, expectedApiTypeLabel) => {
      mockFetchAccountTokens.mockResolvedValueOnce([])

      render(
        <VerifyApiDialog
          isOpen={true}
          onClose={() => {}}
          account={{
            id: "a1",
            name: "Account",
            username: "u",
            balance: { USD: 0, CNY: 0 },
            todayConsumption: { USD: 0, CNY: 0 },
            todayIncome: { USD: 0, CNY: 0 },
            todayTokens: { upload: 0, download: 0 },
            todayStatsAvailability: buildCompleteTodayStatsAvailability(),
            health: { status: "healthy" as any },
            siteType: SITE_TYPES.NEW_API,
            baseUrl: "https://example.invalid",
            token: "t",
            userId: "1",
            authType: "access_token" as any,
            checkIn: buildCheckInConfig(),
          }}
          initialModelId={initialModelId}
        />,
      )

      const apiTypeLabel = await screen.findByText(
        "aiApiVerification:verifyDialog.meta.apiType",
      )
      const apiTypeField = apiTypeLabel.parentElement

      expect(apiTypeField).not.toBeNull()
      expect(within(apiTypeField!).getByRole("combobox")).toHaveTextContent(
        expectedApiTypeLabel,
      )
    },
  )

  it("renders probe items before running", async () => {
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "secret",
        status: 1,
        name: "token-1",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        initialModelId="gpt-test"
      />,
    )

    const sourceLink = await screen.findByRole("link", {
      name: "https://example.com",
    })
    expect(sourceLink).toHaveAttribute("href", "https://example.com")
    expect(sourceLink).toHaveAttribute("target", "_blank")
    expect(
      await screen.findByRole("button", {
        name: "aiApiVerification:verifyDialog.probes.text-generation",
      }),
    ).toBeInTheDocument()
    expect(
      await screen.findByRole("button", {
        name: "aiApiVerification:verifyDialog.probes.tool-calling",
      }),
    ).toBeInTheDocument()
    expect(
      await screen.findByRole("button", {
        name: "aiApiVerification:verifyDialog.probes.structured-output",
      }),
    ).toBeInTheDocument()
    expect(
      await screen.findByRole("button", {
        name: "aiApiVerification:verifyDialog.probes.web-search",
      }),
    ).toBeInTheDocument()
  })

  it("runs and retries a single probe and shows input/output in request details", async () => {
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "secret",
        status: 1,
        name: "token-1",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])

    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "pass",
      latencyMs: 12,
      summary: "Text generation succeeded",
      input: { foo: 1 },
      output: { bar: 2 },
    })

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        initialModelId="gpt-test"
      />,
    )

    const probeCard = await screen.findByTestId("verify-probe-text-generation")
    const runButton = within(probeCard).getByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runOne",
    })

    // The action button is disabled until runtime keys are fetched and selected.
    await waitFor(() => expect(runButton).toBeEnabled())
    fireEvent.click(runButton)

    await waitFor(() =>
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(1),
    )

    expect(
      await within(getVerificationHeader(probeCard)).findByText(
        "Text generation succeeded",
      ),
    ).toBeInTheDocument()

    expect(
      within(probeCard).getByRole("button", {
        name: "common:actions.retry",
      }),
    ).toBeInTheDocument()

    fireEvent.click(
      within(probeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.probes.text-generation",
      }),
    )
    await userEvent.setup().click(
      within(probeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.generation.requestDetails",
      }),
    )
    expect(await within(probeCard).findByText(/"foo": 1/)).toBeInTheDocument()

    expect(await within(probeCard).findByText(/"bar": 2/)).toBeInTheDocument()
  })

  it("explains an unreadable Qulink key instead of a group mismatch during verification", async () => {
    const account = buildDisplaySiteData({ siteType: SITE_TYPES.QULINK })
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([
      buildAccountKeyResourceRuntimeKey(account, {
        ref: {
          accountId: account.id,
          siteType: account.siteType,
          scopeKey: "account",
          resourceId: "free:1",
        },
        label: "Archive",
        status: "active",
        secret: "",
        secretAvailable: false,
      }),
    ])
    render(
      <VerifyApiDialog
        isOpen
        onClose={() => {}}
        account={account}
        initialModelId="gpt-5.6"
      />,
    )
    expect(
      await screen.findByText("modelList:keyDialog.secretUnavailable"),
    ).toBeVisible()
    expect(
      screen.queryByText(
        "aiApiVerification:verifyDialog.noCompatibleRuntimeKeyHint",
      ),
    ).toBeNull()
    expect(mockResolveDisplayAccountRuntimeKeySecret).not.toHaveBeenCalled()
  })

  it("uses the first readable Qulink key for an explicit verification request", async () => {
    const account = buildDisplaySiteData({
      id: "points",
      siteType: SITE_TYPES.QULINK,
      baseUrl: "https://qulink.cyou",
      authType: AuthTypeEnum.Cookie,
    })
    const realRegistry = await vi.importActual<
      typeof import("~/services/apiAdapters/registry")
    >("~/services/apiAdapters/registry")
    vi.spyOn(siteCapabilities, "getSiteTypeCapabilities").mockReturnValue(
      realRegistry.getSiteTypeCapabilities(account.siteType),
    )
    const keys = [false, true].map((secretAvailable, index) =>
      buildAccountKeyResourceRuntimeKey(account, {
        ref: {
          accountId: account.id,
          siteType: account.siteType,
          scopeKey: "account",
          resourceId: String(index),
        },
        label: String(index),
        status: "active",
        secret: "",
        secretAvailable,
      }),
    )
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue(keys)
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue({
      ...keys[1],
      secret: "sk-fixture",
    })
    mockRunApiVerificationProbe.mockResolvedValue({
      id: "text-generation",
      status: "pass",
      latencyMs: 1,
      summary: "OK",
    })
    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: { isOpen: true, account, initialModelId: "gpt-5.6" },
    })
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeDefined())
    expect(result.current.selectedRuntimeKey).toBe(keys[1])
    act(() => result.current.runSingleProbe("text-generation"))
    await waitFor(() =>
      expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
        expect.objectContaining({ apiKey: "sk-fixture", modelId: "gpt-5.6" }),
      ),
    )
    expect(mockResolveDisplayAccountRuntimeKeySecret).toHaveBeenCalledWith(
      account,
      keys[1],
      expect.objectContaining({
        protectionBypassExecution: expect.objectContaining({
          kind: "user_command",
          command: "manage_api_keys",
        }),
      }),
    )
  })

  it("defaults to a token compatible with the requested model group", async () => {
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "default-secret",
        status: 1,
        name: "default-token",
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
      {
        id: 2,
        user_id: 1,
        key: "vip-secret",
        status: 1,
        name: "vip-token",
        group: "vip",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])

    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "pass",
      latencyMs: 12,
      summary: "Text generation succeeded",
    })

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        initialModelId="gpt-test"
        modelEnableGroups={["vip"]}
      />,
    )

    const probeCard = await screen.findByTestId("verify-probe-text-generation")
    const runButton = within(probeCard).getByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runOne",
    })

    await waitFor(() => expect(runButton).toBeEnabled())
    fireEvent.click(runButton)

    await waitFor(() =>
      expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
        expect.objectContaining({
          apiKey: "sk-vip-secret",
          fallbackModelId: undefined,
        }),
      ),
    )
  })

  it("uses enabled tokens without group filtering when model group context is omitted", async () => {
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "default-secret",
        status: 1,
        name: "default-token",
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])

    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "pass",
      latencyMs: 12,
      summary: "Text generation succeeded",
    })

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        initialModelId="gpt-test"
      />,
    )

    const probeCard = await screen.findByTestId("verify-probe-text-generation")
    const runButton = within(probeCard).getByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runOne",
    })

    await waitFor(() => expect(runButton).toBeEnabled())
    fireEvent.click(runButton)

    await waitFor(() =>
      expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
        expect.objectContaining({
          apiKey: "sk-default-secret",
          fallbackModelId: undefined,
        }),
      ),
    )
  })

  it("keeps probes disabled when runtime-key loading fails", async () => {
    mockFetchDisplayAccountRuntimeKeys.mockRejectedValueOnce(
      new Error("inventory offline"),
    )

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        initialModelId="gpt-test"
      />,
    )

    await waitFor(() =>
      expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledTimes(1),
    )

    const probeCard = await screen.findByTestId("verify-probe-text-generation")
    const runButton = within(probeCard).getByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runOne",
    })
    expect(runButton).toBeDisabled()
    fireEvent.click(runButton)
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
  })

  it("verifies service-credential runtime keys without token conversion", async () => {
    const account = {
      id: "a1",
      name: "Account",
      username: "u",
      balance: { USD: 0, CNY: 0 },
      todayConsumption: { USD: 0, CNY: 0 },
      todayIncome: { USD: 0, CNY: 0 },
      todayTokens: { upload: 0, download: 0 },
      todayStatsAvailability: buildCompleteTodayStatsAvailability(),
      health: { status: "healthy" as any },
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://example.invalid",
      token: "t",
      userId: "1",
      authType: "access_token" as any,
      checkIn: buildCheckInConfig(),
      tagIds: [],
    }
    const serviceCredentialRuntimeKey = buildServiceCredentialRuntimeKey(
      account,
      {
        kind: "singleton_service_key",
        service: "codex",
        label: "Codex",
        key: "service-secret",
        isAuthenticated: true,
        baseUrl: "https://runtime.example.invalid",
      },
    )

    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([
      serviceCredentialRuntimeKey,
    ])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValueOnce({
      ...serviceCredentialRuntimeKey,
      secret: "resolved-service-secret",
      credential: {
        ...serviceCredentialRuntimeKey.credential,
        key: "resolved-service-secret",
      },
    })
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "pass",
      latencyMs: 12,
      summary: "Text generation succeeded",
    })

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={account}
        initialModelId="gpt-test"
        modelEnableGroups={["vip"]}
      />,
    )

    const probeCard = await screen.findByTestId("verify-probe-text-generation")
    const runButton = within(probeCard).getByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runOne",
    })

    await waitFor(() => expect(runButton).toBeEnabled())
    fireEvent.click(runButton)

    await waitFor(() => {
      expect(mockResolveDisplayAccountRuntimeKeySecret).toHaveBeenCalledWith(
        account,
        serviceCredentialRuntimeKey,
        { abortSignal: expect.any(AbortSignal) },
      )
      expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
        expect.objectContaining({
          baseUrl: "https://runtime.example.invalid",
          apiKey: "resolved-service-secret",
          fallbackModelId: undefined,
        }),
      )
    })
    expect(mockResolveTokenKey).not.toHaveBeenCalled()
  })

  it("does not fall back to selecting empty service-credential runtime keys", async () => {
    const account = {
      id: "a1",
      name: "Account",
      username: "u",
      balance: { USD: 0, CNY: 0 },
      todayConsumption: { USD: 0, CNY: 0 },
      todayIncome: { USD: 0, CNY: 0 },
      todayTokens: { upload: 0, download: 0 },
      todayStatsAvailability: buildCompleteTodayStatsAvailability(),
      health: { status: "healthy" as any },
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://example.invalid",
      token: "t",
      userId: "1",
      authType: "access_token" as any,
      checkIn: buildCheckInConfig(),
      tagIds: [],
    }
    const emptyServiceCredentialRuntimeKey = buildServiceCredentialRuntimeKey(
      account,
      {
        kind: "singleton_service_key",
        service: "codex",
        label: "Codex",
        key: "",
        isAuthenticated: false,
        baseUrl: "https://runtime.example.invalid",
      },
    )

    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([
      emptyServiceCredentialRuntimeKey,
    ])

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={account}
        initialModelId="gpt-test"
      />,
    )

    const probeCard = await screen.findByTestId("verify-probe-text-generation")
    const runButton = within(probeCard).getByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runOne",
    })

    await waitFor(() => expect(runButton).toBeDisabled())
    fireEvent.click(runButton)

    expect(mockResolveDisplayAccountRuntimeKeySecret).not.toHaveBeenCalled()
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
  })

  it.each(["allow", "deny"] as const)(
    "enforces the model %s-list without model groups",
    async (policy) => {
      const account = buildDisplaySiteData()
      const key = buildNewApiRuntimeKey(account, buildNewApiToken())
      key.modelAccess = {
        ...key.modelAccess,
        allowedModelIds: policy === "allow" ? ["other-model"] : null,
        deniedModelIds: policy === "deny" ? ["gpt-test"] : [],
      }
      const runtimeKeys = createDeferred<AccountRuntimeKey[]>()
      mockFetchDisplayAccountRuntimeKeys.mockReturnValueOnce(
        runtimeKeys.promise,
      )
      render(
        <VerifyApiDialog
          isOpen
          onClose={() => {}}
          account={account}
          initialModelId="gpt-test"
        />,
      )
      const probe = await screen.findByTestId("verify-probe-text-generation")
      const runButton = within(probe).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      })
      expect(runButton).toBeDisabled()
      // Resolve the external read inside React's update boundary; rendering the
      // dialog must not consume the hint query's default one-second deadline.
      await act(async () => {
        runtimeKeys.resolve([key])
        await runtimeKeys.promise
      })
      expect(
        screen.getByText(
          "aiApiVerification:verifyDialog.noCompatibleRuntimeKeyHint",
        ),
      ).toBeInTheDocument()
      expect(runButton).toBeDisabled()
      expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    },
  )

  it("does not fall back to an incompatible enabled token for a requested model group", async () => {
    const onManageModelKey = vi.fn()
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "default-secret",
        status: 1,
        name: "default-token",
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        initialModelId="gpt-test"
        modelEnableGroups={["vip"]}
        onManageModelKey={onManageModelKey}
      />,
    )

    const probeCard = await screen.findByTestId("verify-probe-text-generation")
    const runButton = within(probeCard).getByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runOne",
    })

    await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(1))
    expect(
      screen.getByText(
        "aiApiVerification:verifyDialog.noCompatibleRuntimeKeyHint",
      ),
    ).toBeInTheDocument()
    const manageButton = screen.getByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.manageModelKey",
    })
    fireEvent.click(manageButton)
    expect(onManageModelKey).toHaveBeenCalledTimes(1)
    expect(runButton).toBeDisabled()
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
  })

  it("blocks verification when the selected token becomes incompatible with the model group", async () => {
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "default-secret",
        status: 1,
        name: "default-token",
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
      {
        id: 2,
        user_id: 1,
        key: "vip-secret",
        status: 1,
        name: "vip-token",
        group: "vip",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        modelEnableGroups={["vip"]}
      />,
    )

    const probeCard = await screen.findByTestId("verify-probe-text-generation")
    const runButton = within(probeCard).getByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runOne",
    })

    await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(1))
    fireEvent.change(
      screen.getByPlaceholderText(
        "aiApiVerification:verifyDialog.meta.modelPlaceholder",
      ),
      { target: { value: "gpt-test" } },
    )

    expect(
      screen.getByText(
        "aiApiVerification:verifyDialog.selectedRuntimeKeyIncompatibleHint",
      ),
    ).toBeInTheDocument()
    expect(runButton).toBeDisabled()
    fireEvent.click(runButton)
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
  })

  it("shows i18n summary for unsupported probes", async () => {
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "secret",
        status: 1,
        name: "token-1",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])

    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "web-search",
      status: "unsupported",
      latencyMs: 0,
      summary: "service-provided summary",
    })

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        initialModelId="gpt-test"
      />,
    )

    const probeCard = await screen.findByTestId("verify-probe-web-search")
    const runButton = within(probeCard).getByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runOne",
    })

    // Wait for async token load/selection so the click reliably triggers `runProbe`.
    await waitFor(() => expect(runButton).toBeEnabled())
    fireEvent.click(runButton)

    await waitFor(() =>
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(1),
    )
    expect(
      await within(getVerificationHeader(probeCard)).findByText(
        "aiApiVerification:verifyDialog.unsupportedProbeForApiType",
      ),
    ).toBeInTheDocument()
  })

  it.each([API_VERIFICATION_REQUEST_PROFILES.Claude, undefined])(
    "restores the original Claude failure when reopened with profile %s",
    async (initialRequestProfile) => {
      const account = buildDisplaySiteData()
      const initialModelId = "claude-sonnet-4-6"
      const target = requireHistoryTarget(
        createAccountModelVerificationHistoryTarget(account.id, initialModelId),
      )
      const summary = createVerificationHistorySummary({
        target,
        apiType: API_TYPES.ANTHROPIC,
        results: [
          {
            id: PROBE.TextGeneration,
            status: STATUS.Fail,
            mode: MODE.Streaming,
            requestProfile: API_VERIFICATION_REQUEST_PROFILES.Claude,
            latencyMs: 2,
            summary: "Original failure",
          },
        ],
      })
      if (!summary) throw new Error("Expected Claude history")
      await verificationResultHistoryStorage.upsertLatestSummary(summary)
      mockFetchAccountTokens.mockResolvedValue([buildNewApiToken()])
      const i18n = await createResourceTestI18n({
        en: { aiApiVerification: enVerification, common: enCommon },
      })
      render(
        <I18nextProvider i18n={i18n}>
          <VerifyApiDialog
            isOpen
            onClose={vi.fn()}
            account={account}
            initialModelId={initialModelId}
            initialRequestProfile={initialRequestProfile}
          />
        </I18nextProvider>,
      )
      const row = await screen.findByTestId(
        `verify-probe-${PROBE.TextGeneration}`,
      )
      await waitFor(() => expect(row).toHaveTextContent("Previously: Fail"))
      expect(screen.getByTestId("verification-header")).toHaveTextContent(
        "Fail",
      )
      const field = screen.getByRole("textbox", { name: "Model" })
      fireEvent.change(field, { target: { value: "gpt-4o" } })
      expect(row).toHaveTextContent("Pending")
      expect(screen.getByTestId("verification-header")).not.toHaveTextContent(
        "Fail",
      )
      fireEvent.change(field, { target: { value: initialModelId } })
      expect(row).toHaveTextContent("Previously: Fail")
      expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    },
  )

  describe("edited model history", () => {
    const a = "gpt-4o"
    const b = "gpt-4o-mini"
    const text = PROBE.TextGeneration
    const fail = {
      id: text,
      status: STATUS.Fail,
      latencyMs: 1,
      summary: "A failed",
    }
    const pass = {
      id: text,
      status: STATUS.Pass,
      latencyMs: 2,
      summary: "B passed",
    }

    it("never shows an unowned live verdict for a model", () => {
      const empty = createIdleProbe({ id: text, requiresModelId: true })
      expect(
        projectAccountProbes({
          rows: [empty],
          storedProbes: [{ ...empty, result: pass }],
          probeTargetKey: "selected",
          effectiveModelId: a,
        }),
      ).toEqual([empty])
    })

    it.each(["before", "after"])(
      "keeps the selected model's saved pass when another model fails %s switching",
      async (order) => {
        const account = buildDisplaySiteData()
        const target = requireHistoryTarget(
          createAccountModelVerificationHistoryTarget(account.id, b),
        )
        const saved =
          await verificationResultHistoryStorage.upsertLatestSummary(
            createVerificationHistorySummary({
              target,
              apiType: API_TYPES.OPENAI_COMPATIBLE,
              results: [pass],
            })!,
          )
        const request = createDeferred<ApiVerificationProbeResult>()
        mockFetchAccountTokens.mockResolvedValue([buildNewApiToken()])
        mockRunApiVerificationProbe.mockReturnValueOnce(request.promise)
        const i18n = await createResourceTestI18n({
          en: { aiApiVerification: enVerification, common: enCommon },
        })
        render(
          <I18nextProvider i18n={i18n}>
            <VerifyApiDialog
              isOpen
              onClose={vi.fn()}
              account={account}
              initialModelId={a}
            />
          </I18nextProvider>,
        )
        const row = await screen.findByTestId(`verify-probe-${text}`)
        const header = screen.getByTestId("verification-header")
        const field = screen.getByRole("textbox", { name: "Model" })
        const user = userEvent.setup()
        const run = within(row).getByRole("button", { name: "Run" })
        await waitFor(() => expect(run).toBeEnabled())
        await user.click(run)
        await user.click(
          within(row).getByRole("button", { name: "Text generation" }),
        )
        await waitFor(() =>
          expect(mockRunApiVerificationProbe).toHaveBeenCalledOnce(),
        )
        const finish = async () => {
          await act(async () =>
            request.resolve({ ...fail, input: { modelId: a } }),
          )
        }
        if (order === "before") await finish()
        fireEvent.change(field, { target: { value: b } })
        if (order === "after") await finish()
        await waitFor(() => expect(row).toHaveTextContent("Previously: Pass"))
        expect(header).toHaveTextContent("Pass")
        expect(header).not.toHaveTextContent("Fail")
        expect(await screen.findByRole("alert")).toHaveTextContent(fail.summary)
        expect(
          await verificationResultHistoryStorage.getLatestSummary(target),
        ).toEqual(saved)
        fireEvent.change(field, { target: { value: a } })
        await waitFor(() => expect(header).toHaveTextContent("Fail"))
        expect(row).toHaveTextContent("Fail")
        expect(mockRunApiVerificationProbe).toHaveBeenCalledOnce()
      },
    )

    it.each(["before", "after"])(
      "isolates the other key's failure %s switching without hiding distinct saved history",
      async (order) => {
        const { result, saved, start, row } = await reopenWithHistory(pass, [
          buildNewApiToken({ name: "Bravo" }),
          buildNewApiToken({ id: 2, name: "Alpha", key: "other-key" }),
        ])
        const [original, other] = result.current.accountRuntimeKeys
        if (!original || !other) throw new Error("Expected both runtime keys")
        const previous = await saved(a)
        const finish = await start()
        const reject = delayNextWrite(true)
        const settle = async () => {
          await finish({ ...fail, input: { modelId: a } })
          await act(async () => reject.resolve())
        }
        if (order === "before") await settle()
        act(() => result.current.setSelectedRuntimeKeyId(other.id))
        if (order === "after") await settle()
        expect(row()?.result?.status).toBe(STATUS.Pass)
        expect(row()?.historical).toBe(true)
        expect(row()?.previousTargetError).toBe(fail.summary)
        expect(result.current.persistedSummary).toEqual(previous)
        expect(await saved(a)).toEqual(previous)
        act(() => result.current.setSelectedRuntimeKeyId(original.id))
        expect(row()?.result?.status).toBe(STATUS.Fail)
        expect(row()?.previousTargetError).toBeUndefined()
      },
    )

    async function open(
      initialModelId = a,
      account = buildDisplaySiteData(),
      initialRequestProfile?: ApiVerificationProbeResult["requestProfile"],
      tokens = [buildNewApiToken()],
    ) {
      mockFetchAccountTokens.mockResolvedValue(tokens)
      const { result, unmount } = renderHook(useVerifyApiDialogViewModel, {
        initialProps: {
          isOpen: true,
          account,
          initialModelId,
          initialRequestProfile,
        },
      })
      await waitFor(() =>
        expect(result.current.selectedRuntimeKey).toBeTruthy(),
      )
      const select = (id: string) => act(() => result.current.setModelId(id))
      const saved = (id: string) =>
        verificationResultHistoryStorage.getLatestSummary(
          requireHistoryTarget(
            createAccountModelVerificationHistoryTarget(account.id, id),
          ),
        )
      const row = (id: ApiVerificationProbeResult["id"] = text) =>
        result.current.probes.find((p) => p.definition.id === id)
      const start = async (id: ApiVerificationProbeResult["id"] = text) => {
        const request = createDeferred<ApiVerificationProbeResult>()
        mockRunApiVerificationProbe.mockReturnValueOnce(request.promise)
        act(() => result.current.runSingleProbe(id))
        await waitFor(() => expect(row(id)?.isRunning).toBe(true))
        return async (response: ApiVerificationProbeResult) => {
          await act(async () => request.resolve(response))
          await waitFor(() => expect(result.current.canClose).toBe(true))
        }
      }
      return { result, select, saved, row, start, unmount }
    }

    /** Reopen with only the persisted row, without its live counterpart. */
    async function reopenWithHistory(
      response: ApiVerificationProbeResult,
      tokens?: ReturnType<typeof buildNewApiToken>[],
    ) {
      const account = buildDisplaySiteData()
      const first = await open(a, account, undefined, tokens)
      const finish = await first.start(response.id)
      await finish(response)
      await waitFor(() =>
        expect(first.result.current.persistedSummary?.status).toBe(
          response.status,
        ),
      )
      first.unmount()
      const reopened = await open(a, account, undefined, tokens)
      await waitFor(() =>
        expect(reopened.row(response.id)?.historical).toBe(true),
      )
      return { ...reopened, account }
    }

    const embedding = "text-embedding-3-small"
    const responseOrders = ["before", "during", "after"] as const
    const models = { ...pass, id: PROBE.Models, summary: "Fetched 3 models" }
    const failedModels = { ...fail, id: PROBE.Models }

    const claudeModel = "claude-sonnet-4-6"
    const claudeProfile = API_VERIFICATION_REQUEST_PROFILES.Claude

    async function reopenWithDelayedCliHistory() {
      const account = buildDisplaySiteData()
      const first = await open(claudeModel, account, claudeProfile)
      const finish = await first.start()
      await finish(fail)
      await waitFor(() =>
        expect(first.result.current.persistedSummary?.status).toBe(STATUS.Fail),
      )
      first.unmount()
      const summary = await first.saved(claudeModel)
      const gate = createDeferred<void>()
      vi.spyOn(
        verificationResultHistoryStorage,
        "getLatestSummary",
      ).mockReturnValueOnce(gate.promise.then(() => summary))
      const reopened = await open(claudeModel, account, claudeProfile)
      return { ...reopened, summary, gate }
    }

    describe.each([true, false])("CLI clear rejected: %s", (reject) => {
      it.each(responseOrders)(
        "settles the initial CLI read %s a clear on reopen",
        async (order) => {
          const { result, row, gate, summary, saved } =
            await reopenWithDelayedCliHistory()
          const release = () => act(async () => gate.resolve())
          const write = delayNextWrite(reject)
          if (order === "before") await release()
          let clearing!: Promise<void>
          act(() => {
            clearing = result.current.clearHistory()
          })
          await waitFor(() =>
            expect(browser.storage.local.set).toHaveBeenCalledOnce(),
          )
          if (order === "during") await release()
          await act(async () => {
            write.resolve()
            if (reject) await expect(clearing).rejects.toThrow("Write failed")
            else await clearing
          })
          if (order === "after") await release()
          expect(result.current.isClearingHistory).toBe(false)
          expect(await saved(claudeModel)).toEqual(reject ? summary : null)
          expect(result.current.persistedSummary).toEqual(
            reject ? summary : null,
          )
          expect(row()?.result?.status).toBe(reject ? STATUS.Fail : undefined)
          if (reject) expect(row()?.historical).toBe(true)
          expect(mockRunApiVerificationProbe).toHaveBeenCalledOnce()
        },
      )
    })

    it.each(responseOrders)(
      "keeps the initial CLI read %s a stopped suite on reopen",
      async (order) => {
        const { result, row, gate, summary, saved } =
          await reopenWithDelayedCliHistory()
        const release = () => act(async () => gate.resolve())
        const request = createDeferred<ApiVerificationProbeResult>()
        mockRunApiVerificationProbe.mockReturnValueOnce(request.promise)
        expect(result.current.concurrency.value).toBe(1)
        if (order === "before") await release()
        let suite!: Promise<void>
        act(() => {
          suite = result.current.runAll()
        })
        await waitFor(() => expect(row(PROBE.Models)?.isRunning).toBe(true))
        await waitFor(() =>
          expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2),
        )
        if (order === "during") await release()
        act(() => result.current.stopRun())
        await act(async () => {
          request.resolve(models)
          await suite
        })
        if (order === "after") await release()
        expect(result.current.canClose).toBe(true)
        for (const probe of result.current.probes) {
          expect(probe.result?.summary).toBe("Stopped")
          expect(probe.historical).toBe(false)
        }
        expect(await saved(claudeModel)).toEqual(summary)
        expect(result.current.persistedSummary).toEqual(summary)
        expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2)
      },
    )

    it.each(responseOrders)(
      "restores CLI history read %s a protocol round trip on reopen",
      async (order) => {
        const { result, row, summary, gate } =
          await reopenWithDelayedCliHistory()
        const release = () => act(async () => gate.resolve())
        expect(row()?.result).toBeNull()
        if (order === "before") await release()
        act(() => result.current.setApiType(API_TYPES.OPENAI))
        if (order === "during") await release()
        expect(result.current.persistedSummary).toBeNull()
        expect(row()?.result).toBeNull()
        act(() => result.current.setApiType(API_TYPES.ANTHROPIC))
        if (order === "after") await release()
        expect(result.current.persistedSummary).toEqual(summary)
        expect(row()?.historical).toBe(true)
        expect(row()?.result?.status).toBe(STATUS.Fail)
        expect(mockRunApiVerificationProbe).toHaveBeenCalledOnce()
      },
    )

    it.each([
      "save",
      "clear",
      "settings reset",
      "model switch",
      "read failure",
    ])("does not restore stale CLI history after %s", async (action) => {
      const { result, row, saved, start, select, gate } =
        await reopenWithDelayedCliHistory()
      if (action === "save") {
        const finish = await start()
        await finish(pass)
        await waitFor(() =>
          expect(result.current.persistedSummary?.status).toBe(STATUS.Pass),
        )
      } else if (action === "clear") {
        await act(async () => result.current.clearHistory())
      } else if (action === "settings reset") {
        act(() => result.current.setRequestProfileEnhanced(false))
      } else if (action === "model switch") {
        select("claude-sonnet-4-5")
      }
      await act(async () => {
        if (action === "read failure") gate.reject(new Error("Offline"))
        else gate.resolve()
      })
      const committed = await saved(claudeModel)
      if (action === "save") {
        expect(committed?.status).toBe(STATUS.Pass)
        expect(result.current.persistedSummary).toEqual(committed)
        expect(row()?.result?.status).toBe(STATUS.Pass)
      } else {
        expect(committed?.status).toBe(
          action === "clear" ? undefined : STATUS.Fail,
        )
        expect(result.current.persistedSummary).toBeNull()
        expect(row()?.result).toBeNull()
      }
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(
        action === "save" ? 2 : 1,
      )
    })

    describe.each([true, false])(
      "CLI reopen with tool write rejected: %s",
      (reject) => {
        it.each(responseOrders)(
          "restores text saved by the previous dialog %s a tool probe",
          async (order) => {
            const account = buildDisplaySiteData()
            const first = await open(claudeModel, account, claudeProfile)
            const write = delayNextWrite()
            const finishText = await first.start()
            await finishText(fail)
            await waitFor(() =>
              expect(browser.storage.local.set).toHaveBeenCalledOnce(),
            )
            first.unmount()

            const { result, row, start, saved } = await open(
              claudeModel,
              account,
              claudeProfile,
            )
            const second = delayNextWrite(reject)
            const commit = () => act(async () => write.resolve())
            if (order === "before") await commit()
            const finish = await start(PROBE.ToolCalling)
            if (order === "during") await commit()
            await finish({ ...pass, id: PROBE.ToolCalling })
            if (order === "after") await commit()
            await act(async () => second.resolve())

            const summary = await saved(claudeModel)
            expect(summary?.status).toBe(STATUS.Fail)
            expect(summary?.probes.map((p) => p.id)).toEqual(
              reject ? [text] : [text, PROBE.ToolCalling],
            )
            expect(row(PROBE.ToolCalling)?.result?.status).toBe(STATUS.Pass)
            expect(result.current.persistedSummary).toEqual(summary)
            expect(row()?.historical).toBe(true)
            expect(row()?.result?.status).toBe(STATUS.Fail)
            expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2)
          },
        )
      },
    )

    it.each(responseOrders)(
      "shows the committed Models failure saved %s a protocol round trip",
      async (order) => {
        const { result, start, row, saved } = await reopenWithHistory(pass)
        const write = delayNextWrite()
        const finish = await start(PROBE.Models)
        await finish(failedModels)
        await waitFor(() =>
          expect(browser.storage.local.set).toHaveBeenCalledTimes(1),
        )
        const commit = () => act(async () => write.resolve())
        if (order === "before") await commit()
        act(() => result.current.setApiType(API_TYPES.OPENAI))
        if (order === "during") await commit()
        expect(result.current.persistedSummary).toBeNull()
        expect(row(PROBE.Models)?.result).toBeNull()
        expect(row()?.result).toBeNull()
        act(() => result.current.setApiType(API_TYPES.OPENAI_COMPATIBLE))
        if (order === "after") await commit()
        const summary = await saved(a)
        expect(summary?.status).toBe(STATUS.Fail)
        expect(row()?.result?.status).toBe(STATUS.Pass)
        expect(row(PROBE.Models)?.result?.status).toBe(STATUS.Fail)
        expect(result.current.persistedSummary).toEqual(summary)
      },
    )

    // Two same-target completions exercise FIFO save and reject ordering.
    describe.each([
      {
        initial: pass,
        failure: failedModels,
        next: { ...pass, id: PROBE.ToolCalling },
      },
      { initial: models, failure: fail, next: models },
    ])("after restoring $initial.id", ({ initial, failure, next }) => {
      it.each(responseOrders)(
        "keeps the failure saved %s another probe whose write fails",
        async (order) => {
          const { result, start, row, saved } = await reopenWithHistory(initial)
          const write = delayNextWrite()
          const finish = await start(failure.id)
          await finish(failure)
          await waitFor(() =>
            expect(browser.storage.local.set).toHaveBeenCalledTimes(1),
          )
          const rejected = delayNextWrite(true)
          const commit = () => act(async () => write.resolve())
          if (order === "before") await commit()
          const finishNext = await start(next.id)
          if (order === "during") await commit()
          await finishNext(next)
          if (order === "after") await commit()
          await act(async () => rejected.resolve())
          expect(browser.storage.local.set).toHaveBeenCalledTimes(2)
          const summary = await saved(a)
          expect(summary?.status).toBe(STATUS.Fail)
          expect(row(failure.id)?.result?.status).toBe(STATUS.Fail)
          expect(row(next.id)?.result?.status).toBe(STATUS.Pass)
          expect(result.current.persistedSummary).toEqual(summary)
        },
      )
    })

    it.each([false, true])(
      "settles a clear queued behind a committed failure (clear fails: %s)",
      async (rejectClear) => {
        const { result, start, row, saved } = await reopenWithHistory(pass)
        const write = delayNextWrite()
        const finish = await start(PROBE.Models)
        await finish(failedModels)
        const clear = delayNextWrite(rejectClear)
        let clearing!: Promise<void>
        act(() => {
          clearing = result.current.clearHistory()
        })
        await act(async () => {
          write.resolve()
          clear.resolve()
          if (rejectClear)
            await expect(clearing).rejects.toThrow("Write failed")
          else await clearing
        })
        const summary = await saved(a)
        expect(summary?.status).toBe(rejectClear ? STATUS.Fail : undefined)
        expect(row(PROBE.Models)?.result?.status).toBe(summary?.status)
        expect(result.current.persistedSummary).toEqual(summary)
      },
    )

    it.each(responseOrders)(
      "keeps saved text when Models succeeds %s a model and key switch",
      async (order) => {
        const { start, select, result, saved, row } = await reopenWithHistory(
          fail,
          [
            buildNewApiToken({ name: "Bravo" }),
            buildNewApiToken({ id: 2, name: "Alpha", key: "other-key" }),
          ],
        )
        const [bravo, alpha] = result.current.accountRuntimeKeys
        if (!bravo || !alpha) throw new Error("Expected both runtime keys")
        expect(result.current.selectedRuntimeKeyId).toBe(bravo.id)
        const finish = await start(PROBE.Models)
        if (order === "before") await finish(models)
        select(embedding)
        act(() => result.current.setSelectedRuntimeKeyId(alpha.id))
        expect(result.current.selectedRuntimeKeyId).toBe(alpha.id)
        if (order === "during") await finish(models)
        expect(row(PROBE.Models)?.result).toBeNull()
        await act(async () => select(a))
        act(() => result.current.setSelectedRuntimeKeyId(bravo.id))
        if (order === "after") await finish(models)
        expect((await saved(a))?.probes.map((p) => [p.id, p.status])).toEqual([
          [PROBE.Models, STATUS.Pass],
          [text, STATUS.Fail],
        ])
        await waitFor(() => expect(row()?.result?.status).toBe(STATUS.Fail))
        expect(result.current.persistedSummary?.status).toBe(STATUS.Fail)
        expect(await saved(embedding)).toBeNull()
      },
    )

    it.each(responseOrders)(
      "keeps saved text across an empty Models response %s a model switch and a manual retry",
      async (order) => {
        const { start, select, result, saved, row } =
          await reopenWithHistory(fail)
        const finish = await start(PROBE.Models)
        const empty = {
          ...fail,
          id: PROBE.Models,
          summary: "No models returned",
        }
        if (order === "before") await finish(empty)
        select(embedding)
        if (order === "during") await finish(empty)
        await act(async () => select(a))
        if (order === "after") await finish(empty)
        expect((await saved(a))?.probes.map((p) => [p.id, p.status])).toEqual([
          [PROBE.Models, STATUS.Fail],
          [text, STATUS.Fail],
        ])
        await waitFor(() => expect(row()?.result?.status).toBe(STATUS.Fail))
        const retry = await start(PROBE.Models)
        await retry(models)
        expect((await saved(a))?.probes.map((p) => [p.id, p.status])).toEqual([
          [PROBE.Models, STATUS.Pass],
          [text, STATUS.Fail],
        ])
        expect(result.current.persistedSummary?.status).toBe(STATUS.Fail)
        expect(await saved(embedding)).toBeNull()
      },
    )

    it("merges a successful Models response into the newly selected model on the same key", async () => {
      const account = buildDisplaySiteData()
      const first = await open(embedding, account)
      const saveEmbedding = await first.start(PROBE.Embedding)
      await saveEmbedding({ ...fail, id: PROBE.Embedding })
      first.unmount()
      const { start, select, saved, result } = await open(a, account)
      const finish = await start(PROBE.Models)
      select(embedding)
      await finish(models)
      expect(
        (await saved(embedding))?.probes.map((p) => [p.id, p.status]),
      ).toEqual([
        [PROBE.Models, STATUS.Pass],
        [PROBE.Embedding, STATUS.Fail],
      ])
      expect(result.current.persistedSummary?.status).toBe(STATUS.Fail)
      expect(await saved(a)).toBeNull()
    })

    it.each(responseOrders)(
      "keeps saved text when a tool finishes %s a switch to embeddings",
      async (order) => {
        const { account, start, select, result, saved, row } =
          await reopenWithHistory(fail)
        const finish = await start(PROBE.ToolCalling)
        const tool = { ...pass, id: PROBE.ToolCalling }
        if (order === "before") await finish(tool)
        select(embedding)
        if (order === "during") await finish(tool)
        expect(row(PROBE.Embedding)?.result).toBeNull()
        expect(result.current.persistedSummary).toBeNull()
        await act(async () => select(a))
        if (order === "after") await finish(tool)
        await waitFor(() =>
          expect(result.current.persistedSummary?.probes.at(-1)?.id).toBe(
            PROBE.ToolCalling,
          ),
        )
        expect(await saved(embedding)).toBeNull()
        const summary = await saved(a)
        expect(summary?.probes.map((p) => [p.id, p.status])).toEqual([
          [text, STATUS.Fail],
          [PROBE.ToolCalling, STATUS.Pass],
        ])
        expect(summary?.status).toBe(STATUS.Fail)
        expect(result.current.persistedSummary).toEqual(summary)
        expect(row()?.result?.status).toBe(STATUS.Fail)
        const reopened = await open(a, account)
        await waitFor(() =>
          expect(reopened.result.current.persistedSummary).toEqual(summary),
        )
        expect(reopened.row()?.result?.status).toBe(STATUS.Fail)
        expect(reopened.row(PROBE.ToolCalling)?.result?.status).toBe(
          STATUS.Pass,
        )
      },
    )

    it.each([b, a, undefined])(
      "uses legacy account history only for a compatible model (resolved %s)",
      async (resolved) => {
        const account = buildDisplaySiteData()
        const target = requireHistoryTarget(
          createAccountModelVerificationHistoryTarget(account.id, a),
        )
        const summary = createVerificationHistorySummary({
          target,
          apiType: API_TYPES.OPENAI_COMPATIBLE,
          preferredModelId: resolved,
          results: [pass],
        })
        if (!summary) throw new Error("Expected model history")
        const storage = verificationResultHistoryStorage
        await storage.upsertLatestSummary(summary)
        const { select, result, row, start, saved } = await open(b, account)
        const compatible = resolved !== b
        await act(async () => select(a))
        const cards = await storage.getLatestSummaries([target])
        expect
          .soft(cards[summary.targetKey]?.status)
          .toBe(compatible ? STATUS.Pass : undefined)
        expect
          .soft(result.current.persistedSummary?.status)
          .toBe(compatible ? STATUS.Pass : undefined)
        expect
          .soft(row()?.result?.status)
          .toBe(compatible ? STATUS.Pass : undefined)
        expect(await storage.listSummaries()).toEqual([summary])
        await (
          await start(PROBE.ToolCalling)
        )({ ...pass, id: PROBE.ToolCalling })
        await waitFor(async () =>
          expect((await saved(a))?.probes.map((p) => p.id)).toEqual(
            compatible ? [text, PROBE.ToolCalling] : [PROBE.ToolCalling],
          ),
        )
        expect((await saved(a))?.resolvedModelId).toBe(a)
        expect(await saved(b)).toBeNull()
      },
    )

    function delayNextWrite(reject = false) {
      const gate = createDeferred<void>()
      const set = browser.storage.local.set.bind(browser.storage.local)
      vi.spyOn(browser.storage.local, "set").mockImplementationOnce(
        async (items) => {
          await gate.promise
          if (reject) throw new Error("Write failed")
          return set(items)
        },
      )
      return gate
    }

    it.each([false, true])(
      "drops cleared history even if the next tool save fails (clear pending: %s)",
      async (pending) => {
        const { account, result, row, saved, start } =
          await reopenWithHistory(fail)
        const gate = delayNextWrite()
        const rejected = delayNextWrite(true)
        let clearing!: Promise<void>
        act(() => {
          clearing = result.current.clearHistory()
        })
        const completeClear = async () => {
          await act(async () => {
            gate.resolve()
            await clearing
          })
        }
        if (!pending) await completeClear()
        await (
          await start(PROBE.ToolCalling)
        )({ ...pass, id: PROBE.ToolCalling })
        if (pending) await completeClear()
        await act(async () => rejected.resolve())
        expect(await saved(a)).toBeNull()
        expect(row(PROBE.ToolCalling)?.result?.status).toBe(STATUS.Pass)
        expect.soft(row()?.result).toBeNull()
        expect.soft(result.current.persistedSummary).toBeNull()
        const reopened = await open(a, account)
        expect(reopened.result.current.persistedSummary).toBeNull()
        expect(reopened.row()?.result).toBeNull()
        expect(reopened.row(PROBE.ToolCalling)?.result).toBeNull()
      },
    )

    it.each([
      ["off", false],
      ["ordinary", false],
      ["keep", false],
      ["off", true],
      ["ordinary", true],
      ["keep", true],
    ] as const)(
      "respects explicit settings resets (%s, pending save %s)",
      async (change, delayed) => {
        const model = "claude-sonnet-4-6"
        const account = buildDisplaySiteData()
        const profile = API_VERIFICATION_REQUEST_PROFILES.Claude
        const { start, result, row, saved } = await open(
          model,
          account,
          profile,
        )
        const gate = delayed ? delayNextWrite() : undefined
        await (
          await start()
        )({ ...fail, requestProfile: profile, requestProfileEnhanced: true })
        if (!delayed)
          await waitFor(() =>
            expect(result.current.persistedSummary?.status).toBe(STATUS.Fail),
          )
        const keep = change === "keep"
        if (change === "off")
          act(() => result.current.setRequestProfileEnhanced(false))
        if (change === "ordinary")
          act(() =>
            result.current.setRequestProfile(
              API_VERIFICATION_REQUEST_PROFILES.Default,
            ),
          )
        expect(result.current.apiType).toBe(API_TYPES.ANTHROPIC)
        expect(row()?.result?.status).toBe(keep ? STATUS.Fail : undefined)
        expect((await saved(model))?.status).toBe(
          delayed ? undefined : STATUS.Fail,
        )
        await (
          await start(PROBE.ToolCalling)
        )({
          ...pass,
          id: PROBE.ToolCalling,
          requestProfile: result.current.requestProfile,
          requestProfileEnhanced: result.current.requestProfileEnhanced,
        })
        await act(async () => gate?.resolve())
        await waitFor(() =>
          expect(result.current.persistedSummary?.probes.at(-1)?.id).toBe(
            PROBE.ToolCalling,
          ),
        )
        const summary = await saved(model)
        expect.soft(row()?.result?.status).toBe(keep ? STATUS.Fail : undefined)
        expect
          .soft(summary?.probes.map((p) => p.id))
          .toEqual(keep ? [text, PROBE.ToolCalling] : [PROBE.ToolCalling])
        expect.soft(summary?.status).toBe(keep ? STATUS.Fail : STATUS.Pass)
        expect(result.current.persistedSummary).toEqual(summary)
        const reopened = await open(model, account)
        await waitFor(() =>
          expect(reopened.result.current.persistedSummary).toEqual(summary),
        )
        expect(reopened.row()?.result?.status).toBe(
          keep ? STATUS.Fail : undefined,
        )
      },
    )

    it.each([true, false])(
      "keeps only new siblings across overlapping post-reset writes (first fails %s)",
      async (rejectFirst) => {
        const { start, result, select, saved, row } = await open(
          a,
          undefined,
          API_VERIFICATION_REQUEST_PROFILES.Claude,
        )
        await (
          await start()
        )(fail)
        await waitFor(() =>
          expect(result.current.persistedSummary?.status).toBe(STATUS.Fail),
        )
        act(() =>
          result.current.setRequestProfile(
            API_VERIFICATION_REQUEST_PROFILES.Default,
          ),
        )
        select(b)
        await act(async () => select(a))
        expect(row()?.result).toBeNull()
        expect((await saved(a))?.status).toBe(STATUS.Fail)

        const gate = delayNextWrite(rejectFirst)
        await (
          await start(PROBE.ToolCalling)
        )({ ...pass, id: PROBE.ToolCalling })
        await (
          await start(PROBE.StructuredOutput)
        )({ ...pass, id: PROBE.StructuredOutput })
        await act(async () => gate.resolve())
        await waitFor(() =>
          expect(result.current.persistedSummary?.status).toBe(STATUS.Pass),
        )
        expect((await saved(a))?.probes.map((p) => p.id)).toEqual([
          PROBE.ToolCalling,
          PROBE.StructuredOutput,
        ])
        expect(row()?.result).toBeNull()
      },
    )

    it.each([
      ["clear", false],
      ["clear", true],
      ["switch", false],
      ["switch", true],
      ["reject", false],
      ["reject", true],
    ] as const)(
      "saves the right siblings after %s (text write pending at tool completion: %s)",
      async (action, delayed) => {
        const rejected = action === "reject"
        const model = rejected ? a : "claude-sonnet-4-6"
        const other = "claude-sonnet-4-5"
        const account = buildDisplaySiteData()
        const profile = rejected
          ? undefined
          : API_VERIFICATION_REQUEST_PROFILES.Claude
        const { result, start, saved, select, row } = await open(
          model,
          account,
          profile,
        )
        if (rejected) {
          await (
            await start()
          )(pass)
          await waitFor(() =>
            expect(result.current.persistedSummary?.status).toBe(STATUS.Pass),
          )
        } else {
          act(() => result.current.setRequestProfileEnhanced(false))
        }

        const gate = delayNextWrite(rejected)
        await (
          await start()
        )(fail)
        expect(row()?.result?.status).toBe(STATUS.Fail)
        if (!delayed) await act(async () => gate.resolve())
        expect((await saved(model))?.status).toBe(
          rejected ? STATUS.Pass : delayed ? undefined : STATUS.Fail,
        )
        let clearing: Promise<void> | undefined
        if (action === "clear") {
          act(() => {
            clearing = result.current.clearHistory()
          })
          if (!delayed) await act(async () => clearing)
        } else if (action === "switch") {
          select(other)
          await (
            await start()
          )(pass)
          await act(async () => select(model))
        }
        await (
          await start(PROBE.ToolCalling)
        )({ ...pass, id: PROBE.ToolCalling })
        await act(async () => {
          gate.resolve()
          await clearing
        })
        await waitFor(() =>
          expect(result.current.persistedSummary?.probes.at(-1)?.id).toBe(
            PROBE.ToolCalling,
          ),
        )
        const summary = await saved(model)
        const cleared = action === "clear"
        const expected = cleared ? undefined : STATUS.Fail
        expect
          .soft(summary?.probes.map((p) => [p.id, p.status]))
          .toEqual([
            ...(cleared ? [] : [[text, STATUS.Fail]]),
            [PROBE.ToolCalling, STATUS.Pass],
          ])
        expect.soft(summary?.status).toBe(cleared ? STATUS.Pass : STATUS.Fail)
        expect.soft(row()?.result?.status).toBe(expected)
        expect(result.current.persistedSummary).toEqual(summary)
        if (action === "switch")
          expect((await saved(other))?.status).toBe(STATUS.Pass)
        const reopened = await open(model, account, profile)
        await waitFor(() =>
          expect(reopened.result.current.persistedSummary).toEqual(summary),
        )
        expect(reopened.row()?.result?.status).toBe(expected)
      },
    )

    it.each([true, false])(
      "discards an unsaved failure only if clearing succeeds (clear fails: %s)",
      async (rejectClear) => {
        const { result, start, saved } = await open()
        await (
          await start()
        )(pass)
        await waitFor(() =>
          expect(result.current.persistedSummary?.status).toBe(STATUS.Pass),
        )
        const rejected = delayNextWrite(true)
        await (
          await start()
        )(fail)
        await act(async () => rejected.resolve())
        const gate = delayNextWrite(rejectClear)
        let clearing!: Promise<void>
        act(() => {
          clearing = result.current.clearHistory()
        })
        await (
          await start(PROBE.ToolCalling)
        )({ ...pass, id: PROBE.ToolCalling })
        await act(async () => {
          gate.resolve()
          if (rejectClear)
            await expect(clearing).rejects.toThrow("Write failed")
          else await clearing
        })
        await waitFor(() =>
          expect(result.current.persistedSummary?.probes.at(-1)?.id).toBe(
            PROBE.ToolCalling,
          ),
        )
        expect((await saved(a))?.status).toBe(
          rejectClear ? STATUS.Fail : STATUS.Pass,
        )
        expect((await saved(a))?.probes.map((p) => p.id)).toEqual(
          rejectClear ? [text, PROBE.ToolCalling] : [PROBE.ToolCalling],
        )
      },
    )

    it("respects an independent clear between queued post-reset saves", async () => {
      const { result, start, saved } = await open(
        a,
        undefined,
        API_VERIFICATION_REQUEST_PROFILES.Claude,
      )
      act(() => result.current.setRequestProfileEnhanced(false))
      const gate = delayNextWrite()
      await (
        await start()
      )(fail)
      const clearing = verificationResultHistoryStorage.clearTarget(
        requireHistoryTarget(result.current.historyTarget),
      )
      await (
        await start(PROBE.ToolCalling)
      )({ ...pass, id: PROBE.ToolCalling })
      await act(async () => {
        gate.resolve()
        await clearing
      })
      await waitFor(() =>
        expect(result.current.persistedSummary?.status).toBe(STATUS.Pass),
      )
      expect((await saved(a))?.probes.map((p) => p.id)).toEqual([
        PROBE.ToolCalling,
      ])
    })

    it("does not resurrect a failed draft after an independent clear", async () => {
      const { result, start, saved } = await open(
        a,
        undefined,
        API_VERIFICATION_REQUEST_PROFILES.Claude,
      )
      await (
        await start()
      )(pass)
      await waitFor(() =>
        expect(result.current.persistedSummary?.status).toBe(STATUS.Pass),
      )

      const rejected = delayNextWrite(true)
      await (
        await start()
      )(fail)
      await act(async () => rejected.resolve())

      const target = requireHistoryTarget(result.current.historyTarget)
      await verificationResultHistoryStorage.clearTarget(target)
      await verificationResultHistoryStorage.upsertLatestSummary(
        createVerificationHistorySummary({
          target,
          apiType: API_TYPES.ANTHROPIC,
          verifiedAt: Date.now() + 1,
          results: [
            {
              id: PROBE.Models,
              status: STATUS.Pass,
              latencyMs: 2,
              summary: "Admitted after clear",
            },
          ],
        })!,
      )
      await (
        await start(PROBE.ToolCalling)
      )({
        ...pass,
        id: PROBE.ToolCalling,
      })

      expect((await saved(a))?.probes.map((p) => p.id)).toEqual([
        PROBE.Models,
        PROBE.ToolCalling,
      ])
    })

    it("retains a key inventory result when returning to a reset model", async () => {
      const { start, result, select, saved } = await open(
        a,
        undefined,
        API_VERIFICATION_REQUEST_PROFILES.Claude,
      )
      act(() =>
        result.current.setRequestProfile(
          API_VERIFICATION_REQUEST_PROFILES.Default,
        ),
      )
      select(b)
      await (
        await start()
      )(fail)
      const finish = await start(PROBE.Models)
      select(a)
      await finish({ ...pass, id: PROBE.Models })
      await waitFor(() =>
        expect(result.current.persistedSummary?.status).toBe(STATUS.Pass),
      )
      expect((await saved(a))?.probes.map((p) => p.id)).toEqual([PROBE.Models])
      expect((await saved(b))?.status).toBe(STATUS.Fail)
    })

    it.each(["before", "after", "only B"])(
      "keeps separate saves when returning to A %s",
      async (order) => {
        const { result, select, saved, row, start } = await open()
        if (order !== "only B") {
          await (
            await start()
          )(fail)
          await waitFor(() =>
            expect(result.current.persistedSummary?.status).toBe(STATUS.Fail),
          )
        }
        const original = await saved(a)
        select(b)
        const finish = await start()
        expect.soft(row()?.result).toBeNull()
        if (order === "before") select(a)
        await finish(pass)
        if (order !== "before") select(a)
        await waitFor(async () =>
          expect((await saved(b))?.status).toBe(STATUS.Pass),
        )
        expect(await saved(a)).toEqual(original)
        await waitFor(() =>
          expect(result.current.persistedSummary).toEqual(original),
        )
        expect(row()?.result?.status).toBe(original?.status)
        select(b)
        await waitFor(() =>
          expect(result.current.persistedSummary?.status).toBe(STATUS.Pass),
        )
        await act(async () => result.current.clearHistory())
        expect(await saved(b)).toBeNull()
        select(a)
        await waitFor(() =>
          expect(row()?.result?.status).toBe(original?.status),
        )
        expect(await saved(a)).toEqual(original)
      },
    )

    it.each(["before", "during", "after", "stop"])(
      "keeps the original run when crossing modalities (%s)",
      async (order) => {
        const { result, select, saved, row, start } = await open()
        const finish = await start()
        if (order === "before") await finish(fail)
        select("text-embedding-3-small")
        if (order !== "before") {
          expect.soft(result.current.canClose).toBe(false)
          expect.soft(row()?.isRunning).toBe(true)
        }
        if (order === "stop") act(() => result.current.stopProbe(text))
        if (order === "during" || order === "stop") await finish(fail)
        select(b)
        if (order === "after") await finish(fail)
        expect.soft(row()?.result).toBeNull()
        expect.soft(result.current.persistedSummary).toBeNull()
        select(a)
        if (order === "stop") {
          expect(row()?.result?.summaryKey).toBe(
            "verifyDialog.summaries.stopped",
          )
          expect(await saved(a)).toBeNull()
        } else {
          await waitFor(() => expect(row()?.result?.summary).toBe(fail.summary))
          await waitFor(async () =>
            expect((await saved(a))?.status).toBe(STATUS.Fail),
          )
        }
        expect(await saved(b)).toBeNull()
      },
    )

    it.each([
      { success: true, runB: false },
      { success: true, runB: true },
      { success: false, runB: true },
    ])(
      "keeps a pending clear scoped to A on switch (%j)",
      async ({ success, runB }) => {
        const { result, select, row, saved, start } = await open()
        await (
          await start()
        )(fail)
        await waitFor(() =>
          expect(result.current.persistedSummary?.status).toBe(STATUS.Fail),
        )
        const gate = createDeferred<void>()
        const storage = verificationResultHistoryStorage
        const clear = storage.clearTarget.bind(storage)
        vi.spyOn(storage, "clearTarget").mockImplementationOnce(
          async (target) => {
            await gate.promise
            return clear(target)
          },
        )
        let pending!: Promise<void>
        act(() => {
          pending = result.current.clearHistory()
        })
        select(b)
        if (runB) {
          await (
            await start()
          )(pass)
          await waitFor(() =>
            expect(result.current.persistedSummary?.status).toBe(STATUS.Pass),
          )
        }
        await act(async () => {
          if (success) {
            gate.resolve()
            await pending
          } else {
            gate.reject(new Error("offline"))
            await expect(pending).rejects.toThrow("offline")
          }
        })
        const expectedB = runB ? STATUS.Pass : undefined
        expect(row()?.result?.status).toBe(expectedB)
        expect((await saved(b))?.status).toBe(expectedB)
        select(a)
        const expectedA = success ? undefined : STATUS.Fail
        await waitFor(() => expect(row()?.result?.status).toBe(expectedA))
        expect((await saved(a))?.status).toBe(expectedA)
      },
    )

    it("merges only sibling rows of the executing model", async () => {
      const { select, saved, start } = await open()
      await (
        await start(PROBE.ToolCalling)
      )({ ...fail, id: PROBE.ToolCalling })
      select(b)
      await (
        await start()
      )(pass)
      await waitFor(async () =>
        expect((await saved(b))?.probes.map((p) => p.id)).toEqual([text]),
      )
      select(a)
      await (
        await start()
      )({ ...pass, summary: "A text" })
      await waitFor(async () =>
        expect((await saved(a))?.probes.map((p) => p.id)).toEqual([
          text,
          PROBE.ToolCalling,
        ]),
      )
    })
  })

  it.each(["before", "after", "embedding before", "embedding after"])(
    "shows a CLI comparison only on its original key and model when switching %s completion",
    async (order) => {
      const user = userEvent.setup()
      const model = "claude-sonnet-4-6"
      mockFetchAccountTokens.mockResolvedValue([
        buildNewApiToken({ name: "Bravo" }),
        buildNewApiToken({ id: 2, name: "Alpha", key: "other-key" }),
      ])
      const retry = createDeferred<ApiVerificationProbeResult>()
      mockRunApiVerificationProbe
        .mockResolvedValueOnce({
          id: PROBE.TextGeneration,
          mode: MODE.Streaming,
          requestProfile: API_VERIFICATION_REQUEST_PROFILES.Claude,
          status: STATUS.Fail,
          latencyMs: 2,
          input: {
            apiType: API_TYPES.ANTHROPIC,
            modelId: model,
            prompt: "Reply OK",
          },
          summaryParams: { status: 400 },
          summary: "Only Codex CLI clients are supported",
        })
        .mockReturnValueOnce(retry.promise)
      render(
        <VerifyApiDialog
          isOpen
          onClose={vi.fn()}
          account={buildDisplaySiteData()}
          initialModelId={model}
          initialRequestProfile={API_VERIFICATION_REQUEST_PROFILES.Claude}
        />,
      )
      const key = await screen.findByRole("combobox", {
        name: /meta.runtimeKey$/,
      })
      const choose = async (name: string) => {
        await user.click(key)
        await user.click(await screen.findByRole("option", { name }))
      }
      await waitFor(() => expect(key).toHaveTextContent("Bravo"))
      const row = screen.getByTestId(`verify-probe-${PROBE.TextGeneration}`)
      await user.click(
        within(row).getByRole("button", { name: /actions.runOne/ }),
      )
      await user.click(
        within(row).getByRole("button", { name: /probes.text-generation/ }),
      )
      const action = await screen.findByRole("button", {
        name: /OpenAI Responses/,
      })
      await user.click(action)
      await waitFor(() =>
        expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2),
      )
      const changeModality = () => {
        const modelField = screen.getByRole("textbox", { name: /meta.model$/ })
        for (const value of ["text-embedding-3-small", "gpt-4o"]) {
          fireEvent.change(modelField, { target: { value } })
        }
      }
      if (order === "embedding before") changeModality()
      if (order === "before") {
        await choose("Alpha")
        expect(row).toHaveTextContent(/actions.running/)
        expect(row).not.toHaveTextContent(
          "Only Codex CLI clients are supported",
        )
        expect(row).toHaveTextContent("Reply OK")
      }
      await act(async () =>
        retry.resolve({
          id: PROBE.TextGeneration,
          status: STATUS.Pass,
          latencyMs: 3,
          summary: "Comparison succeeded",
        }),
      )
      if (order === "after") {
        expect(row).toHaveTextContent(/status.pass/)
        await choose("Alpha")
      }
      if (order === "embedding after") changeModality()
      const expectIdle = () => {
        const row = screen.getByTestId(`verify-probe-${PROBE.TextGeneration}`)
        expect(row).toHaveTextContent(/status.pending/)
        expect(row).not.toHaveTextContent(
          /status.pass|cliRetry|Only Codex|Reply OK/,
        )
      }
      expectIdle()
      if (order.startsWith("embedding")) {
        fireEvent.change(screen.getByRole("textbox", { name: /meta.model$/ }), {
          target: { value: model },
        })
        expect(
          screen.getByTestId(`verify-probe-${PROBE.TextGeneration}`),
        ).toHaveTextContent(/status.pass/)
        return
      }
      await choose("Bravo")
      expect(row).toHaveTextContent(/status.pass/)
      const field = screen.getByRole("textbox", { name: /meta.model$/ })
      fireEvent.change(field, { target: { value: "gpt-4o" } })
      expectIdle()
      fireEvent.change(field, { target: { value: model } })
      expect(row).toHaveTextContent(/status.pass/)
      expect(row).toHaveTextContent("Only Codex CLI clients are supported")
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2)
    },
  )

  it("restores the last resolved model if the input is empty when history arrives", async () => {
    const account = buildDisplaySiteData()
    const initialModelId = "gpt-test"
    const target = requireHistoryTarget(
      createAccountModelVerificationHistoryTarget(account.id, initialModelId),
    )
    const summary = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      preferredModelId: "gpt-restored",
      results: [
        {
          id: PROBE.TextGeneration,
          status: STATUS.Pass,
          latencyMs: 5,
          summary: "Stored history",
        },
      ],
    })
    const gate = createDeferred<void>()
    vi.spyOn(
      verificationResultHistoryStorage,
      "getLatestSummary",
    ).mockReturnValueOnce(gate.promise.then(() => summary))
    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: { isOpen: true, account, initialModelId },
    })
    act(() => result.current.setModelId(""))
    await act(async () => gate.resolve())
    expect(result.current.modelId).toBe("gpt-restored")
  })

  it("restores persisted history and clears it", async () => {
    mockProbeDefinitions.mockReturnValue([
      { id: "text-generation", requiresModelId: true },
    ])
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "secret",
        status: 1,
        name: "token-1",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])

    const target = requireHistoryTarget(
      createAccountModelVerificationHistoryTarget("a1", "gpt-test"),
    )

    const summary = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      preferredModelId: "gpt-test",
      results: [
        {
          id: "text-generation",
          mode: "non-streaming",
          status: "pass",
          latencyMs: 5,
          summary: "Stored history",
        },
      ],
    })

    if (!summary) {
      throw new Error("Expected history summary")
    }

    await verificationResultHistoryStorage.upsertLatestSummary(summary)

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        initialModelId="gpt-test"
      />,
    )

    expect(
      await screen.findByText(
        "aiApiVerification:verifyDialog.history.lastVerified",
      ),
    ).toBeInTheDocument()
    expect(await screen.findByText("Stored history")).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "aiApiVerification:verifyDialog.probes.text-generation",
      }),
    ).toHaveAccessibleDescription(
      /aiApiVerification:verifyDialog.modes.nonStreaming/,
    )
    expect(
      screen.getByRole("combobox", {
        name: "aiApiVerification:verifyDialog.meta.mode",
      }),
    ).toHaveTextContent("aiApiVerification:verifyDialog.modes.streaming")

    fireEvent.click(
      screen.getByRole("button", {
        name: "aiApiVerification:verifyDialog.history.clear",
      }),
    )

    await waitFor(() => {
      expect(
        screen.queryByText(
          "aiApiVerification:verifyDialog.history.lastVerified",
        ),
      ).not.toBeInTheDocument()
    })
  })

  it("completes run-all analytics as success when probes pass", async () => {
    mockProbeDefinitions.mockReturnValue([
      { id: "models", requiresModelId: false },
      { id: "text-generation", requiresModelId: true },
    ])
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "secret",
        status: 1,
        name: "token-1",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])
    mockRunApiVerificationProbe
      .mockResolvedValueOnce({
        id: "models",
        status: "pass",
        latencyMs: 8,
        summary: "Models listed",
      })
      .mockResolvedValueOnce({
        id: "text-generation",
        status: "pass",
        latencyMs: 12,
        summary: "Text generation succeeded",
      })

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        initialModelId="gpt-test"
      />,
    )

    const runAllButton = await screen.findByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runAll",
    })
    await waitFor(() => expect(runAllButton).toBeEnabled())
    fireEvent.click(runAllButton)

    await waitFor(() => {
      expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Success,
        {
          insights: {
            successCount: 2,
            failureCount: 0,
          },
        },
      )
    })
    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.VerifyModelApi,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListRowActions,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
  })

  it("stops a running verification suite and aborts the active probe", async () => {
    let receivedSignal: AbortSignal | undefined
    mockProbeDefinitions.mockReturnValue([
      { id: "models", requiresModelId: false },
      { id: "text-generation", requiresModelId: true },
    ])
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "secret",
        status: 1,
        name: "token-1",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])
    mockRunApiVerificationProbe.mockImplementationOnce(
      ({ abortSignal }: { abortSignal?: AbortSignal }) => {
        receivedSignal = abortSignal
        return new Promise((resolve) => {
          abortSignal?.addEventListener(
            "abort",
            () =>
              resolve({
                id: "models",
                status: "fail",
                latencyMs: 1,
                summary: "Stopped late",
              }),
            { once: true },
          )
        })
      },
    )

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        initialModelId="gpt-test"
      />,
    )

    const runAllButton = await screen.findByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runAll",
    })
    await waitFor(() => expect(runAllButton).toBeEnabled())
    fireEvent.click(runAllButton)

    const stopButton = await screen.findByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.stop",
    })
    expect(stopButton).toBeEnabled()
    expect(stopButton).toHaveAttribute("aria-busy", "true")
    fireEvent.click(stopButton)

    await waitFor(() => {
      expect(receivedSignal?.aborted).toBe(true)
    })
    await waitFor(() => {
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(1)
      expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Cancelled,
        {
          insights: {
            successCount: 0,
            failureCount: 0,
          },
        },
      )
    })
    expect(screen.queryByText(/modelCheck.failed/)).toBeNull()
  })

  it("stops while resolving the full token key before starting a probe", async () => {
    let receivedSignal: AbortSignal | undefined
    mockProbeDefinitions.mockReturnValue([
      { id: "models", requiresModelId: false },
      { id: "text-generation", requiresModelId: true },
    ])
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "masked-secret",
        status: 1,
        name: "token-1",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])
    mockResolveTokenKey.mockImplementationOnce(
      ({
        request,
        token,
      }: {
        request: { abortSignal?: AbortSignal }
        token: { key: string }
      }) => {
        receivedSignal = request.abortSignal
        if (!request.abortSignal) return Promise.resolve(token.key)

        return new Promise<string>((resolve) => {
          request.abortSignal?.addEventListener(
            "abort",
            () => resolve(token.key),
            { once: true },
          )
        })
      },
    )
    mockRunApiVerificationProbe.mockImplementationOnce(
      ({ abortSignal }: { abortSignal?: AbortSignal }) =>
        new Promise((resolve) => {
          abortSignal?.addEventListener(
            "abort",
            () =>
              resolve({
                id: "models",
                status: "fail",
                latencyMs: 1,
                summary: "Stopped late",
              }),
            { once: true },
          )
        }),
    )

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        initialModelId="gpt-test"
      />,
    )

    const runAllButton = await screen.findByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runAll",
    })
    await waitFor(() => expect(runAllButton).toBeEnabled())
    fireEvent.click(runAllButton)

    await waitFor(() => expect(mockResolveTokenKey).toHaveBeenCalledTimes(1))

    const stopButton = await screen.findByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.stop",
    })
    fireEvent.click(stopButton)

    await waitFor(() => {
      expect(receivedSignal?.aborted).toBe(true)
    })
    await waitFor(() => {
      expect(
        within(screen.getByTestId("verify-probe-models")).getByRole("button", {
          name: "common:actions.retry",
        }),
      ).toBeInTheDocument()
    })
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
  })

  it("marks a single probe stopped when its request rejects after cancellation", async () => {
    const user = userEvent.setup()
    let receivedSignal: AbortSignal | undefined
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "secret",
        status: 1,
        name: "token-1",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])
    mockRunApiVerificationProbe.mockImplementationOnce(
      ({ abortSignal }: { abortSignal?: AbortSignal }) => {
        receivedSignal = abortSignal
        return new Promise((_resolve, reject) => {
          abortSignal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true },
          )
        })
      },
    )

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        initialModelId="gpt-test"
      />,
    )

    const modeSelect = await screen.findByRole("combobox", {
      name: "aiApiVerification:verifyDialog.meta.mode",
    })
    await user.click(modeSelect)
    await user.click(
      await screen.findByRole("option", {
        name: "aiApiVerification:verifyDialog.modes.nonStreaming",
      }),
    )

    const probeCard = await screen.findByTestId("verify-probe-text-generation")
    const runButton = within(probeCard).getByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runOne",
    })
    await waitFor(() => expect(runButton).toBeEnabled())
    fireEvent.click(runButton)

    const stopButton = await within(probeCard).findByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.stopProbe",
    })
    fireEvent.click(stopButton)

    await waitFor(() => {
      expect(receivedSignal?.aborted).toBe(true)
    })
    expect(
      await within(getVerificationHeader(probeCard)).findByText(
        "aiApiVerification:verifyDialog.summaries.stopped",
      ),
    ).toBeInTheDocument()
    expect(
      within(probeCard).getByRole("button", {
        name: "common:actions.retry",
      }),
    ).toBeInTheDocument()
    expect(
      within(
        within(probeCard)
          .getByRole("button", {
            name: "aiApiVerification:verifyDialog.probes.text-generation",
          })
          .closest<HTMLElement>("[data-verification-summary]")!,
      ).getByText("aiApiVerification:verifyDialog.modes.nonStreaming"),
    ).toBeVisible()
  })

  it("completes run-all analytics as failure when any probe fails", async () => {
    mockProbeDefinitions.mockReturnValue([
      { id: "models", requiresModelId: false },
      { id: "text-generation", requiresModelId: true },
    ])
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "secret",
        status: 1,
        name: "token-1",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])
    mockRunApiVerificationProbe
      .mockResolvedValueOnce({
        id: "models",
        status: "pass",
        latencyMs: 8,
        summary: "Models listed",
      })
      .mockResolvedValueOnce({
        id: "text-generation",
        status: "fail",
        latencyMs: 12,
        summary: "Request failed",
      })

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        initialModelId="gpt-test"
      />,
    )

    const runAllButton = await screen.findByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runAll",
    })
    await waitFor(() => expect(runAllButton).toBeEnabled())
    fireEvent.click(runAllButton)

    await waitFor(() => {
      expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
          insights: {
            failureStage: PRODUCT_ANALYTICS_FAILURE_STAGES.Execute,
            successCount: 1,
            failureCount: 1,
          },
        },
      )
    })
  })

  it("maps structured thrown probe status to an auth analytics failure", async () => {
    const user = userEvent.setup()
    mockProbeDefinitions.mockReturnValue([
      { id: "models", requiresModelId: false },
      { id: "text-generation", requiresModelId: true },
    ])
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "secret",
        status: 1,
        name: "token-1",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])
    mockRunApiVerificationProbe
      .mockRejectedValueOnce({
        statusCode: 401,
        message: "Model catalog unavailable",
      })
      .mockRejectedValueOnce({
        statusCode: 401,
        message: "Unauthorized",
      })

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        initialModelId="gpt-test"
      />,
    )

    const modeSelect = await screen.findByRole("combobox", {
      name: "aiApiVerification:verifyDialog.meta.mode",
    })
    await user.click(modeSelect)
    await user.click(
      await screen.findByRole("option", {
        name: "aiApiVerification:verifyDialog.modes.nonStreaming",
      }),
    )

    const runAllButton = await screen.findByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runAll",
    })
    await waitFor(() => expect(runAllButton).toBeEnabled())
    fireEvent.click(runAllButton)

    await waitFor(() => {
      expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth,
          insights: {
            failureStage: PRODUCT_ANALYTICS_FAILURE_STAGES.Execute,
            successCount: 0,
            failureCount: 2,
          },
        },
      )
    })
    expect(
      within(
        screen
          .getByRole("button", {
            name: "aiApiVerification:verifyDialog.probes.text-generation",
          })
          .closest<HTMLElement>("[data-verification-summary]")!,
      ).getByText("aiApiVerification:verifyDialog.modes.nonStreaming"),
    ).toBeVisible()
    expect(
      within(screen.getByTestId("verify-probe-models")).queryByText(
        "aiApiVerification:verifyDialog.modes.nonStreaming",
      ),
    ).not.toBeInTheDocument()
    const historyTarget = requireHistoryTarget(
      createAccountModelVerificationHistoryTarget("a1", "gpt-test"),
    )
    const summary =
      await verificationResultHistoryStorage.getLatestSummary(historyTarget)
    expect(
      summary?.probes.find((probe) => probe.id === "text-generation"),
    ).toMatchObject({ status: "fail", mode: "non-streaming" })
    const modelsResult = summary?.probes.find((probe) => probe.id === "models")
    expect(modelsResult?.status).toBe("fail")
    expect(modelsResult?.mode).toBeUndefined()
  })

  it("completes run-all analytics as skipped when no probes execute", async () => {
    mockProbeDefinitions.mockReturnValue([
      { id: "text-generation", requiresModelId: true },
    ])
    mockFetchAccountTokens.mockResolvedValueOnce([
      {
        id: 1,
        user_id: 1,
        key: "secret",
        status: 1,
        name: "token-1",
        models: "",
        model_limits: "",
        created_time: 0,
        accessed_time: 0,
        expired_time: 0,
        remain_quota: 0,
        unlimited_quota: true,
        used_quota: 0,
      },
    ])

    render(
      <VerifyApiDialog
        isOpen={true}
        onClose={() => {}}
        account={{
          id: "a1",
          name: "Account",
          username: "u",
          balance: { USD: 0, CNY: 0 },
          todayConsumption: { USD: 0, CNY: 0 },
          todayIncome: { USD: 0, CNY: 0 },
          todayTokens: { upload: 0, download: 0 },
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
          health: { status: "healthy" as any },
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          token: "t",
          userId: "1",
          authType: "access_token" as any,
          checkIn: buildCheckInConfig(),
        }}
        initialModelId=""
      />,
    )

    const runAllButton = await screen.findByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runAll",
    })
    await waitFor(() => expect(runAllButton).toBeEnabled())
    fireEvent.click(runAllButton)

    await waitFor(() => {
      expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Skipped,
        {
          insights: {
            successCount: 0,
            failureCount: 0,
          },
        },
      )
    })
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
  })

  it("displays modality notices for image and video models", async () => {
    const account = buildDisplaySiteData({ id: "modality-notice-account" })
    const key = buildServiceCredentialRuntimeKey(account, {
      kind: "singleton_service_key",
      service: "codex",
      label: "Codex",
      key: "credential",
      isAuthenticated: true,
      baseUrl: account.baseUrl,
    })
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)

    const { rerender } = render(
      <VerifyApiDialog
        isOpen
        onClose={() => {}}
        initialModelId="flux-schnell"
        account={account}
      />,
    )
    expect(
      await screen.findByText(
        "aiApiVerification:verifyDialog.modalityNotice.image",
      ),
    ).toBeInTheDocument()

    rerender(
      <VerifyApiDialog
        isOpen
        onClose={() => {}}
        initialModelId="sora-1"
        account={account}
      />,
    )
    expect(
      await screen.findByText(
        "aiApiVerification:verifyDialog.modalityNotice.video",
      ),
    ).toBeInTheDocument()
  })

  it("stops unfinished probes and records failure when suite execution throws unexpectedly", async () => {
    const account = buildDisplaySiteData({ id: "suite-crash-account" })
    const key = buildServiceCredentialRuntimeKey(account, {
      kind: "singleton_service_key",
      service: "codex",
      label: "Codex",
      key: "credential",
      isAuthenticated: true,
      baseUrl: account.baseUrl,
    })
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
    mockRunApiVerificationProbe.mockResolvedValue({
      id: "models",
      status: "pass",
      latencyMs: 1,
      summary: "Models pass",
    })

    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: { isOpen: true, account, initialModelId: "gpt-4o" },
    })
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeTruthy())

    const historyModule =
      await import("~/services/verification/verificationResultHistory")
    vi.spyOn(
      historyModule,
      "createVerificationHistorySummary",
    ).mockImplementationOnce(() => {
      throw new Error("Simulated storage crash")
    })

    await act(async () => {
      await result.current.runAll()
    })

    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      expect.objectContaining({
        insights: expect.objectContaining({
          failureStage: PRODUCT_ANALYTICS_FAILURE_STAGES.Execute,
        }),
      }),
    )
  })

  it("runs probes alongside drawing and blocks closing until both finish", async () => {
    const account = buildDisplaySiteData({ id: "quality-run" })
    const key = buildServiceCredentialRuntimeKey(account, {
      kind: "singleton_service_key",
      service: "codex",
      label: "Codex",
      key: "credential",
      isAuthenticated: true,
      baseUrl: account.baseUrl,
    })
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)

    let finishPelican!: (
      value: import("~/services/verification/modelQuality/pelican").PelicanTestResult,
    ) => void
    mockRunPelicanTest.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishPelican = resolve
        }),
    )

    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: { isOpen: true, account, initialModelId: "gpt-4o" },
    })
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeTruthy())
    expect(result.current.tools.canRunPelican).toBe(true)

    act(() => result.current.tools.runPelican())

    await waitFor(() =>
      expect(mockRunPelicanTest).toHaveBeenCalledWith(
        expect.objectContaining({
          modelId: "gpt-4o",
          apiType: "openai-compatible",
          requestProfile: API_VERIFICATION_REQUEST_PROFILES.Default,
        }),
      ),
    )
    await waitFor(() => expect(result.current.tools.isRunning).toBe(true))
    expect(result.current.canClose).toBe(false)

    const probe = createDeferred<ApiVerificationProbeResult>()
    mockRunApiVerificationProbe.mockReturnValue(probe.promise)
    expect(result.current.canRunAll).toBe(true)
    act(() => {
      void result.current.runSingleProbe("text-generation")
    })
    await waitFor(() => expect(mockRunApiVerificationProbe).toHaveBeenCalled())
    await act(async () => {
      probe.resolve({
        id: "text-generation",
        status: "pass",
        summary: "Concurrent",
        latencyMs: 1,
      })
    })
    await waitFor(() =>
      expect(
        result.current.probes.find((p) => p.definition.id === "text-generation")
          ?.result?.summary,
      ).toBe("Concurrent"),
    )
    expect(result.current.tools.isRunning).toBe(true)

    await act(async () => {
      finishPelican({
        runAt: 0,
        latencyMs: 1,
        text: "<svg/>",
        svg: "<svg/>",
        analysis: {
          hasSvg: true,
          viewBox: null,
          byteSize: 6,
          counts: {
            path: 0,
            circle: 0,
            ellipse: 0,
            rect: 0,
            polygon: 0,
            polyline: 0,
            line: 0,
            text: 0,
            group: 0,
          },
          shapeCount: 0,
          wheelClues: 0,
        },
      })
    })

    await waitFor(() => expect(result.current.tools.isRunning).toBe(false))
    expect(result.current.canClose).toBe(true)
  })

  it("keeps other test buttons available during an account probe", async () => {
    const user = userEvent.setup()
    const account = buildDisplaySiteData({ id: "concurrent-buttons" })
    const key = buildServiceCredentialRuntimeKey(account, {
      kind: "singleton_service_key",
      service: "codex",
      label: "Codex",
      key: "credential",
      isAuthenticated: true,
      baseUrl: account.baseUrl,
    })
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
    mockRunApiVerificationProbe.mockReturnValue(new Promise(() => {}))
    mockRunPelicanTest.mockReturnValue(new Promise(() => {}))
    render(
      <VerifyApiDialog
        isOpen
        onClose={() => {}}
        account={account}
        initialModelId="gpt-4o"
      />,
    )
    const text = within(
      await screen.findByTestId("verify-probe-text-generation"),
    )
    const runText = text.getByRole("button", {
      name: "aiApiVerification:verifyDialog.actions.runOne",
    })
    await waitFor(() => expect(runText).toBeEnabled())
    await user.click(runText)
    const drawing = screen.getByRole("button", {
      name: "aiApiVerification:verifyDialog.tools.pelican.run",
    })
    expect(drawing).toBeEnabled()
    await user.click(drawing)
    expect(
      within(screen.getByTestId("verify-probe-models")).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      }),
    ).toBeEnabled()
    expect(text.getByRole("button", { name: /stopProbe/ })).toBeEnabled()
  })

  it("does not offer the drawing test for non-text models", async () => {
    const account = buildDisplaySiteData({ id: "quality-embedding" })
    const key = buildServiceCredentialRuntimeKey(account, {
      kind: "singleton_service_key",
      service: "codex",
      label: "Codex",
      key: "credential",
      isAuthenticated: true,
      baseUrl: account.baseUrl,
    })
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)

    const { result } = renderHook(useVerifyApiDialogViewModel, {
      initialProps: {
        isOpen: true,
        account,
        initialModelId: "text-embedding-3-small",
      },
    })
    await waitFor(() => expect(result.current.selectedRuntimeKey).toBeTruthy())

    expect(result.current.modelModality).toBe("embedding")
    expect(result.current.tools.canRunPelican).toBe(false)
  })

  it("renders the shared verification tools in the dialog", async () => {
    const account = buildDisplaySiteData({ id: "quality-panel" })
    const key = buildServiceCredentialRuntimeKey(account, {
      kind: "singleton_service_key",
      service: "codex",
      label: "Codex",
      key: "credential",
      isAuthenticated: true,
      baseUrl: account.baseUrl,
    })
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)

    render(
      <VerifyApiDialog
        isOpen
        onClose={() => {}}
        initialModelId="gpt-4o"
        account={account}
      />,
    )

    expect(
      await screen.findByRole("region", {
        name: "aiApiVerification:verifyDialog.tools.pelican.title",
      }),
    ).toBeInTheDocument()
  })

  it("allows selecting a model directly inside the AI conversation prompt composer", async () => {
    const user = userEvent.setup()
    const account = buildDisplaySiteData()
    const runtimeKey = {
      ...buildNewApiRuntimeKey(account, buildNewApiToken()),
      modelAccess: {
        groups: null,
        allowedModelIds: null,
        suggestedModelIds: ["gpt-4o", "gpt-4o-mini"],
      },
    }
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([runtimeKey])

    render(
      <VerifyApiDialog
        isOpen
        onClose={() => {}}
        initialModelId="gpt-4o"
        account={account}
      />,
    )

    // Select text generation probe to open its conversation composer
    const textGenRow = await screen.findByTestId("verify-probe-text-generation")
    const textGenButton = within(textGenRow).getByRole("button", {
      name: "aiApiVerification:verifyDialog.probes.text-generation",
    })
    await user.click(textGenButton)

    const modelSelectorTrigger = await screen.findByRole("button", {
      name: "aiApiVerification:verifyDialog.meta.model",
    })
    expect(modelSelectorTrigger).toHaveTextContent("gpt-4o")

    await user.click(modelSelectorTrigger)

    const miniOption = await screen.findByText("gpt-4o-mini")
    await user.click(miniOption)

    expect(modelSelectorTrigger).toHaveTextContent("gpt-4o-mini")

    const sidebarInput = screen.getByRole("textbox", {
      name: "aiApiVerification:verifyDialog.meta.model",
    })
    expect(sidebarInput).toHaveValue("gpt-4o-mini")
  })
  it.each(["resolve", "reject"] as const)(
    "ignores a stale runtime-key inventory %s while the current account is loading",
    async (outcome) => {
      const account = buildDisplaySiteData({ id: "current-inventory" })
      const previous = createDeferred<AccountRuntimeKey[]>()
      const current = createDeferred<AccountRuntimeKey[]>()
      mockFetchDisplayAccountRuntimeKeys.mockReset()
      mockFetchDisplayAccountRuntimeKeys
        .mockReturnValueOnce(previous.promise)
        .mockReturnValueOnce(current.promise)
      let generation = 0
      const captureContext = () => {
        const captured = generation
        return () => captured === generation
      }
      const { result } = renderHook(() =>
        useAccountVerificationRuntimeKeys({
          account,
          requestedModelId: "",
          modelEnableGroups: undefined,
          captureContext,
        }),
      )
      let previousLoad: Promise<void>
      act(() => {
        previousLoad = result.current.loadRuntimeKeys()
      })
      generation++
      let currentLoad: Promise<void>
      act(() => {
        currentLoad = result.current.loadRuntimeKeys()
      })
      await act(async () => {
        if (outcome === "resolve")
          previous.resolve([
            buildNewApiRuntimeKey(
              account,
              buildNewApiToken({ id: 1, name: "Previous account" }),
            ),
          ])
        else previous.reject(new Error("Old account no longer exists"))
        await previousLoad
      })
      expect(result.current.accountRuntimeKeys).toEqual([])
      expect(result.current.runtimeKeysLoadFailed).toBe(false)
      expect(result.current.isLoadingRuntimeKeys).toBe(true)
      const currentKey = buildNewApiRuntimeKey(
        account,
        buildNewApiToken({ id: 2, name: "Current account" }),
      )
      await act(async () => {
        current.resolve([currentKey])
        await currentLoad
      })
      expect(result.current.accountRuntimeKeys).toEqual([currentKey])
      expect(result.current.selectedRuntimeKeyId).toBe(currentKey.id)
      expect(result.current.isLoadingRuntimeKeys).toBe(false)
    },
  )
})
