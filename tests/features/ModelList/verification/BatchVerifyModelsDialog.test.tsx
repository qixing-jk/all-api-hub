import { act, renderHook } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type React from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  createAccountSource,
  createProfileSource,
  MODEL_MANAGEMENT_SOURCE_KINDS,
} from "~/features/ModelList/catalog/modelManagementSources"
import { ModelActions } from "~/features/ModelList/filtering/ModelActions"
import { ModelSelection } from "~/features/ModelList/filtering/ModelSelection"
import {
  getBatchVerifyModelCheckboxTestId,
  getBatchVerifyRowTestId,
} from "~/features/ModelList/testIds"
import {
  MODEL_LIST_BATCH_VERIFY_CONCURRENCY,
  MODEL_LIST_BATCH_VERIFY_PERSIST_FLUSH_SIZE,
  type BatchVerifyModelItem,
} from "~/features/ModelList/verification/batchVerification"
import {
  deriveBatchVerifyRowStatus,
  getBatchVerifyFailureLogIds,
  getDefaultSelectedProbeIds,
} from "~/features/ModelList/verification/batchVerificationState"
import { BatchVerifyModelsDialog } from "~/features/ModelList/verification/BatchVerifyModelsDialog"
import { useBatchVerifyModels } from "~/features/ModelList/verification/useBatchVerifyModels"
import enModelList from "~/locales/en/modelList.json"
import zhCNModelList from "~/locales/zh-CN/modelList.json"
import {
  buildAccountKeyResourceRuntimeKey,
  buildAccountRuntimeKeyAccount,
  buildServiceCredentialRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { AccountRuntimeKeySecretUnavailableError } from "~/services/accounts/utils/apiServiceRequest"
import { toVersionedProtocolMount } from "~/services/aiApi/protocolAddress"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import {
  API_TYPES,
  API_VERIFICATION_PROBE_IDS,
  API_VERIFICATION_PROBE_STATUSES,
} from "~/services/verification/aiApiVerification"
import { AuthTypeEnum } from "~/types"
import {
  buildApioneRuntimeKey,
  buildNewApiRuntimeKey,
} from "~~/tests/test-utils/accountKeyFixtures"
import { createDeferred } from "~~/tests/test-utils/deferred"
import {
  buildApiCredentialProfile,
  buildNewApiToken,
} from "~~/tests/test-utils/factories"
import { testI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"

const {
  mockFetchDisplayAccountRuntimeKeys,
  mockNewApiInventory,
  mockProbeDefinitions,
  mockResolveDisplayAccountRuntimeKeySecret,
  mockNewApiSecret,
  mockRunApiVerificationProbe,
  mockStartProductAnalyticsAction,
  mockCompleteStartProductAnalyticsAction,
  mockCompleteTrackedProductAnalyticsAction,
  mockTotalListHeightChanged,
  mockTrackProductAnalyticsActionStarted,
  mockUpsertLatestSummaries,
  mockUpsertLatestSummary,
} = vi.hoisted(() => ({
  mockFetchDisplayAccountRuntimeKeys: vi.fn(),
  mockNewApiInventory: vi.fn(),
  mockProbeDefinitions: vi.fn(),
  mockResolveDisplayAccountRuntimeKeySecret: vi.fn(),
  mockNewApiSecret: vi.fn(),
  mockRunApiVerificationProbe: vi.fn(),
  mockStartProductAnalyticsAction: vi.fn(),
  mockCompleteStartProductAnalyticsAction: vi.fn(),
  mockCompleteTrackedProductAnalyticsAction: vi.fn(),
  mockTotalListHeightChanged: {
    current: undefined as undefined | ((height: number) => void),
  },
  mockTrackProductAnalyticsActionStarted: vi.fn(),
  mockUpsertLatestSummaries: vi.fn(),
  mockUpsertLatestSummary: vi.fn(),
}))

vi.mock(
  "~/services/accounts/utils/apiServiceRequest",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/accounts/utils/apiServiceRequest")
      >()
    const { buildNewApiRuntimeKey } =
      await import("~~/tests/test-utils/accountKeyFixtures")

    return {
      ...actual,
      fetchDisplayAccountRuntimeKeys: async (...args: any[]) => {
        const [account] = args
        const runtimeKeys = await mockFetchDisplayAccountRuntimeKeys(...args)
        if (runtimeKeys !== undefined) {
          return runtimeKeys.map((runtimeKey: any) =>
            runtimeKey?.source && runtimeKey?.accountId
              ? runtimeKey
              : buildNewApiRuntimeKey(account, runtimeKey),
          )
        }

        const tokens = await mockNewApiInventory(...args)
        return tokens.map((token: any) => buildNewApiRuntimeKey(account, token))
      },
      resolveDisplayAccountRuntimeKeySecret: async (...args: any[]) => {
        const [account, runtimeKey, options] = args
        const resolvedRuntimeKey =
          await mockResolveDisplayAccountRuntimeKeySecret(...args)
        if (resolvedRuntimeKey !== undefined) return resolvedRuntimeKey

        if (runtimeKey?.source === "account_key_resource") {
          const resolvedToken = await mockNewApiSecret(
            account,
            { id: runtimeKey.legacyTokenId, key: runtimeKey.secret },
            options,
          )
          return {
            ...runtimeKey,
            secret: resolvedToken.key,
          }
        }

        return runtimeKey
      },
    }
  },
)

vi.mock("react-virtuoso", () => {
  return {
    Virtuoso: ({
      data,
      itemContent,
      computeItemKey,
      components,
      totalListHeightChanged,
    }: {
      data: any[]
      itemContent: (index: number, item: any) => React.ReactNode
      computeItemKey?: (index: number, item: any) => React.Key
      totalListHeightChanged?: (height: number) => void
      components?: {
        Item?: React.ComponentType<any>
        List?: React.ComponentType<any>
      }
    }) => {
      const Item = components?.Item ?? ((props: any) => <div {...props} />)
      const List = components?.List ?? ((props: any) => <div {...props} />)
      mockTotalListHeightChanged.current = totalListHeightChanged

      return (
        <div data-testid="batch-verify-virtual-list">
          <List>
            {data.map((item, index) => (
              <Item key={computeItemKey?.(index, item) ?? index}>
                {itemContent(index, item)}
              </Item>
            ))}
          </List>
        </div>
      )
    },
  }
})

vi.mock("~/services/verification/aiApiVerification", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/services/verification/aiApiVerification")
    >()
  return {
    ...actual,
    getProbesForModality: (
      modality: Parameters<typeof actual.getProbesForModality>[0],
      apiType: Parameters<typeof actual.getProbesForModality>[1],
    ) =>
      (modality === undefined || modality === actual.MODEL_TEST_MODALITIES.Text
        ? mockProbeDefinitions(apiType)
        : undefined) ?? actual.getProbesForModality(modality, apiType),
  }
})

vi.mock(
  "~/services/verification/aiApiVerification/apiVerificationService",
  () => ({
    runApiVerificationProbe: (...args: unknown[]) =>
      mockRunApiVerificationProbe(...args),
  }),
)

vi.mock("~/services/productAnalytics/actions", () => ({
  resolveProductAnalyticsErrorCategoryFromError: (error: unknown) =>
    error &&
    typeof error === "object" &&
    (error as { statusCode?: unknown }).statusCode === 401
      ? PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth
      : PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
  startProductAnalyticsAction: (...args: any[]) =>
    mockStartProductAnalyticsAction(...args),
  trackProductAnalyticsActionStarted: (...args: any[]) =>
    mockTrackProductAnalyticsActionStarted(...args),
}))

vi.mock(
  "~/services/verification/verificationResultHistory",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/verification/verificationResultHistory")
      >()
    return {
      ...actual,
      verificationResultHistoryStorage: {
        ...actual.verificationResultHistoryStorage,
        // Records one entry per persisted summary so assertions describe what
        // was stored, and exposes the batch call itself so the flush cadence can
        // be asserted separately.
        upsertLatestSummaries: async (summaries: any[]) => {
          mockUpsertLatestSummaries(summaries)
          const stored = []
          for (const summary of summaries) {
            stored.push(await mockUpsertLatestSummary(summary))
          }
          return stored
        },
      },
    }
  },
)

const account = {
  id: "acc-1",
  name: "Account One",
  baseUrl: "https://api.example.com",
  siteType: SITE_TYPES.NEW_API,
  token: "account-token",
  cookieAuthSessionCookie: "",
  authType: "access_token",
  userId: "1",
} as any

async function renderDialog(items: any[]) {
  const result = render(
    <BatchVerifyModelsDialog isOpen={true} onClose={() => {}} items={items} />,
  )
  fireEvent.click(
    await screen.findByRole("button", {
      name: /modelList:batchVerify.probes.label/,
    }),
  )
  return result
}

describe("BatchVerifyModelsDialog", () => {
  it("reports favorite outcomes after the first run and a targeted retry", async () => {
    const user = userEvent.setup()
    const onComplete = vi.fn()
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([
      buildNewApiRuntimeKey(
        account,
        buildNewApiToken({
          id: 7,
          name: "Favorite key",
          key: "favorite-secret",
        }),
      ),
    ])
    mockResolveDisplayAccountRuntimeKeySecret.mockImplementation(
      async (_target, key) => key,
    )
    mockRunApiVerificationProbe
      .mockResolvedValueOnce({
        id: "text-generation",
        status: "fail",
        latencyMs: 1,
        summary: "Failed",
      })
      .mockResolvedValue({
        id: "text-generation",
        status: "pass",
        latencyMs: 1,
        summary: "Passed",
      })
    const items: BatchVerifyModelItem[] = [
      {
        key: "favorite",
        modelId: "gpt-favorite",
        enableGroups: null,
        source: createAccountSource(account),
        favorite: { offerId: "saved-offer" },
      },
    ]
    render(
      <BatchVerifyModelsDialog
        isOpen={true}
        onClose={() => {}}
        items={items}
        onComplete={onComplete}
      />,
    )
    const start = await screen.findByRole("button", {
      name: "modelList:batchVerify.actions.start",
    })
    await waitFor(() => expect(start).toBeEnabled())
    await user.click(start)
    await waitFor(() =>
      expect(onComplete).toHaveBeenNthCalledWith(1, [
        { modelId: "gpt-favorite", status: "fail" },
      ]),
    )
    await user.click(
      screen.getByRole("button", {
        name: "modelList:tools.retry gpt-favorite",
      }),
    )
    await waitFor(() =>
      expect(onComplete).toHaveBeenNthCalledWith(2, [
        { modelId: "gpt-favorite", status: "pass" },
      ]),
    )
    expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2)
  })

  it("keeps the chosen favorite account and exact key when retrying one failed row", async () => {
    const south = {
      ...account,
      id: "south",
      name: "South",
      baseUrl: "https://south.example.com",
    }
    const northSource = createAccountSource(account)
    const southSource = createAccountSource(south)
    mockFetchDisplayAccountRuntimeKeys.mockImplementation(async (target) => [
      buildNewApiRuntimeKey(
        target,
        buildNewApiToken({ id: 7, name: "First", key: "first-secret" }),
      ),
      buildNewApiRuntimeKey(
        target,
        buildNewApiToken({ id: 8, name: "Chosen", key: "chosen-secret" }),
      ),
    ])
    mockRunApiVerificationProbe.mockResolvedValue({
      id: "text-generation",
      status: "pass",
      latencyMs: 1,
      summary: "Passed",
    })
    mockResolveDisplayAccountRuntimeKeySecret.mockImplementation(
      async (_target, key) => key,
    )
    const items: BatchVerifyModelItem[] = [
      {
        key: "favorite",
        modelId: "gpt-favorite",
        enableGroups: null,
        source: northSource,
        favorite: { offerId: "shared", chooseFrom: [northSource, southSource] },
      },
      {
        key: "other",
        modelId: "gpt-other",
        enableGroups: null,
        source: createProfileSource(buildApiCredentialProfile()),
      },
    ]
    const { result } = renderHook(() =>
      useBatchVerifyModels({ isOpen: true, items }),
    )
    await waitFor(() =>
      expect(
        result.current.favoriteKeys.selection(items[0]!).inventory?.options,
      ).toHaveLength(4),
    )
    const choice = result.current.favoriteKeys
      .selection(items[0]!)
      .inventory!.options.find(
        (option) =>
          option.source.account.id === "south" &&
          option.label.includes("Chosen"),
      )!
    act(() => result.current.chooseFavoriteKey("favorite", choice.value))
    expect(result.current.preflight.get("favorite")).toEqual({
      status: "ready",
      key: { id: choice.keyId, baseUrl: "https://south.example.com" },
    })
    let outcomes: unknown
    await act(async () => {
      outcomes = await result.current.runBatch(new Set(["favorite"]), 1)
    })
    expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(1)
    expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
      expect.objectContaining({
        modelId: "gpt-favorite",
        baseUrl: "https://south.example.com",
        apiKey: "chosen-secret",
      }),
    )
    expect(outcomes).toEqual([{ modelId: "gpt-favorite", status: "pass" }])
    expect(
      result.current.rows.find((row) => row.item.key === "other")?.status,
    ).toBe("pending")
  })

  it("ignores retry targets outside the run while preserving the selected profile", async () => {
    const items = [
      {
        key: "selected",
        modelId: "gpt-4o",
        enableGroups: [],
        source: createProfileSource(buildApiCredentialProfile()),
      },
    ]
    const { result } = renderHook(() =>
      useBatchVerifyModels({ isOpen: true, items }),
    )
    expect(result.current.canStart).toBe(true)
    await act(async () => result.current.runBatch(new Set(["previous-run"])))
    expect(result.current.isRunning).toBe(false)
    expect(result.current.hasStarted).toBe(false)
    expect(result.current.selectedModelKeys).toEqual(["selected"])
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    expect(mockStartProductAnalyticsAction).not.toHaveBeenCalled()
  })

  it("preserves narrow settings, filters and progress through both resume entry points", async () => {
    const previousMatchMedia = window.matchMedia
    window.matchMedia = (query) => ({
      matches: query === "(max-width: 639px)",
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => true,
    })
    const probe = createDeferred<{
      id: string
      status: string
      latencyMs: number
      summary: string
    }>()
    const profile = buildApiCredentialProfile({ apiType: API_TYPES.OPENAI })
    const items = ["gpt-pass", "gpt-fail"].map((modelId) => ({
      key: modelId,
      modelId,
      enableGroups: [],
      source: createProfileSource(profile),
    }))
    mockRunApiVerificationProbe
      .mockReturnValueOnce(probe.promise)
      .mockResolvedValueOnce({
        id: "text-generation",
        status: "fail",
        latencyMs: 1,
        summary: "Failed in the fixture",
      })
    const list = (batchOpen: boolean) => (
      <ModelSelection
        models={[]}
        displayedBatchCount={items.length}
        supported
        openBatch={() => {}}
        batchOpen={batchOpen}
      >
        <ModelActions models={[]} mobile />
        <BatchVerifyModelsDialog
          isOpen={batchOpen}
          items={items}
          outside={1}
          onClose={() => {}}
        />
      </ModelSelection>
    )
    const view = render(list(true))
    try {
      expect(await screen.findByText(/modelList:tools.outside/)).toBeVisible()
      fireEvent.click(
        screen.getByRole("button", { name: "common:labels.settings" }),
      )
      expect(screen.queryByRole("searchbox")).not.toBeInTheDocument()
      const limit = "modelList:tools.concurrent"
      fireEvent.click(screen.getByRole("button", { name: `${limit} 2` }))
      const slider = screen.getByRole("slider", { name: limit })
      const editor = screen.getByRole("textbox", { name: limit })
      fireEvent.change(slider, { target: { value: "4" } })
      expect(editor).toHaveValue("4")
      fireEvent.click(
        screen.getByRole("button", { name: "modelList:tools.increase" }),
      )
      expect(editor).toHaveValue("5")
      fireEvent.click(screen.getByRole("button", { name: `${limit} 5` }))
      fireEvent.click(
        screen.getByRole("button", {
          name: "modelList:batchVerify.modelSelection.label",
        }),
      )
      expect(screen.getByRole("searchbox")).toBeVisible()
      fireEvent.click(
        screen.getByRole("button", {
          name: "modelList:batchVerify.actions.start",
        }),
      )
      await waitFor(() =>
        expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2),
      )
      const minimize = () =>
        fireEvent.click(
          screen.getByRole("button", { name: "modelList:tools.minimize" }),
        )
      minimize()
      expect(screen.queryByRole("searchbox")).not.toBeInTheDocument()
      fireEvent.click(
        screen.getByRole("button", { name: /^modelList:tools.resume ·/ }),
      )
      expect(screen.getByRole("searchbox")).toBeVisible()
      minimize()
      fireEvent.click(
        screen.getByRole("button", { name: "modelList:tools.resume" }),
      )
      expect(screen.getByRole("searchbox")).toBeVisible()
      await act(async () =>
        probe.resolve({
          id: "text-generation",
          status: "pass",
          latencyMs: 1,
          summary: "Passed in the fixture",
        }),
      )
      const failures = screen.getByRole("button", {
        name: /modelList:batchVerify.counts.fail/,
      })
      fireEvent.click(failures)
      expect(failures).toHaveAttribute("aria-pressed", "true")
      expect(
        screen.queryByTestId(getBatchVerifyRowTestId("gpt-pass")),
      ).not.toBeInTheDocument()
      expect(
        screen.getByTestId(getBatchVerifyRowTestId("gpt-fail")),
      ).toBeVisible()
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2)
      view.rerender(list(false))
      expect(
        screen.queryByRole("button", { name: /modelList:tools.resume/ }),
      ).not.toBeInTheDocument()
    } finally {
      view.unmount()
      window.matchMedia = previousMatchMedia
    }
  })

  it("renders the real Simplified Chinese footer from readiness through completion", async () => {
    const probe = createDeferred<{
      id: string
      status: string
      latencyMs: number
      summary: string
    }>()
    const profile = buildApiCredentialProfile({
      apiType: API_TYPES.OPENAI_COMPATIBLE,
    })
    mockRunApiVerificationProbe.mockReturnValueOnce(probe.promise)
    testI18n.addResourceBundle("zh-CN", "modelList", zhCNModelList)
    await testI18n.changeLanguage("zh-CN")

    try {
      render(
        <BatchVerifyModelsDialog
          isOpen
          onClose={() => {}}
          items={[
            {
              key: "gpt-4o",
              modelId: "gpt-4o",
              enableGroups: [],
              source: createProfileSource(profile),
            },
          ]}
        />,
      )
      expect(await screen.findByText("1 个模型可以测试")).toBeVisible()
      fireEvent.click(screen.getByRole("button", { name: "开始批量测试" }))
      expect(screen.getByRole("status")).toHaveTextContent(
        "已完成 0 / 1 个模型",
      )
      await act(async () => {
        probe.resolve({
          id: "text-generation",
          status: "pass",
          latencyMs: 1,
          summary: "OK",
        })
      })
      expect(
        await screen.findByText("测试完成 · 1 个通过 · 0 个失败 · 0 个跳过"),
      ).toBeVisible()
    } finally {
      await act(async () => {
        await testI18n.changeLanguage("en")
      })
      testI18n.removeResourceBundle("zh-CN", "modelList")
    }
  })

  it.each(["before", "after"] as const)(
    "keeps unfinished models visible when the final history write settles %s the stopped status is observed",
    async (writeOrder) => {
      const profile = buildApiCredentialProfile({
        apiType: API_TYPES.OPENAI_COMPATIBLE,
      })
      const failed = {
        id: "text-generation",
        status: "fail",
        latencyMs: 1,
        summary: "Temporary failure",
      }
      const pass = { ...failed, status: "pass", summary: "OK" }
      const interruptedProbe = createDeferred<typeof pass>()
      const historyWrite = createDeferred<void>()
      mockRunApiVerificationProbe.mockImplementation(({ modelId }) =>
        modelId === "needs-retry" ? failed : interruptedProbe.promise,
      )
      mockUpsertLatestSummary.mockReturnValueOnce(historyWrite.promise)
      testI18n.addResourceBundle("en", "modelList", {
        batchVerify: { footer: enModelList.batchVerify.footer },
      })
      try {
        await renderDialog(
          ["needs-retry", "interrupted", "queued"].map((modelId) => ({
            key: modelId,
            modelId,
            enableGroups: [],
            source: createProfileSource(profile),
          })),
        )
        fireEvent.click(
          await screen.findByRole("button", {
            name: "modelList:batchVerify.actions.start",
          }),
        )
        expect(await screen.findByText("Completed 1 / 3 models")).toBeVisible()
        fireEvent.click(
          screen.getByRole("button", {
            name: "modelList:batchVerify.actions.stop",
          }),
        )
        await act(async () => {
          if (writeOrder === "before") historyWrite.resolve()
          interruptedProbe.resolve(pass)
        })
        if (writeOrder === "after") {
          await waitFor(() =>
            expect(mockUpsertLatestSummary).toHaveBeenCalled(),
          )
          expect(screen.getByRole("status")).toHaveTextContent(
            "Test stopped · 2 models unfinished",
          )
          expect(
            screen.getByRole("button", {
              name: "modelList:batchVerify.actions.stop",
            }),
          ).toBeVisible()
          await act(async () => historyWrite.resolve())
        }

        await screen.findByRole("button", {
          name: "modelList:batchVerify.actions.rerun",
        })
        expect(screen.getByRole("status")).toHaveTextContent(
          "Test stopped · 2 models unfinished",
        )

        const retry = createDeferred<typeof pass>()
        mockRunApiVerificationProbe.mockReturnValueOnce(retry.promise)
        fireEvent.click(
          screen.getByRole("button", {
            name: "modelList:tools.retry needs-retry",
          }),
        )
        expect(await screen.findByText("Completed 0 / 1 model")).toBeVisible()
        await act(async () => retry.resolve(pass))
        expect(
          await screen.findByRole("button", {
            name: "modelList:batchVerify.actions.rerun",
          }),
        ).toBeVisible()
        expect(screen.getByRole("status")).toHaveTextContent(
          "Test stopped · 2 models unfinished",
        )
        expect(
          screen.getAllByText("modelList:batchVerify.messages.stopped"),
        ).toHaveLength(2)
        expect(
          screen.getByText("modelList:batchVerify.status.pass"),
        ).toBeVisible()
      } finally {
        await act(async () => {
          interruptedProbe.resolve(pass)
          historyWrite.resolve()
        })
        testI18n.removeResourceBundle("en", "modelList")
      }
    },
  )

  it.each(["immediate", "held"] as const)(
    "confirms a stopped 429 retry when the final history write is %s",
    async (writeTiming) => {
      const profile = buildApiCredentialProfile({
        apiType: API_TYPES.OPENAI_COMPATIBLE,
      })
      const pass = {
        id: "text-generation",
        status: "pass",
        latencyMs: 1,
        summary: "OK",
      }
      const limited = {
        ...pass,
        status: "fail",
        output: { inferredHttpStatus: 429 },
      }
      const interruptedRetry = createDeferred<typeof pass>()
      const historyWrite = createDeferred<void>()
      mockRunApiVerificationProbe
        .mockResolvedValueOnce(limited)
        .mockResolvedValueOnce(limited)
        .mockResolvedValueOnce(pass)
        .mockResolvedValueOnce(pass)
        .mockReturnValueOnce(interruptedRetry.promise)
      testI18n.addResourceBundle("en", "modelList", {
        batchVerify: { footer: enModelList.batchVerify.footer },
      })
      try {
        await renderDialog(
          ["first-retry", "second-retry", "already-passed"].map((modelId) => ({
            key: modelId,
            modelId,
            enableGroups: [],
            source: createProfileSource(profile),
          })),
        )
        fireEvent.click(
          await screen.findByRole("button", {
            name: "modelList:batchVerify.actions.start",
          }),
        )
        const rerun = () =>
          screen.findByRole("button", {
            name: "modelList:batchVerify.actions.rerun",
          })
        await rerun()
        mockUpsertLatestSummaries.mockClear()
        if (writeTiming === "held")
          mockUpsertLatestSummary.mockReturnValueOnce(historyWrite.promise)

        fireEvent.click(
          screen.getByRole("button", { name: /modelList:tools.rate/ }),
        )
        await waitFor(() =>
          expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(5),
        )
        expect(screen.getByRole("status")).toHaveTextContent(
          "The site limited the test speed. Retrying one at a time per site. Your setting of 2 is unchanged.",
        )
        expect(mockUpsertLatestSummaries).not.toHaveBeenCalled()
        const stop = screen.getByRole("button", {
          name: "modelList:batchVerify.actions.stop",
        })
        fireEvent.click(stop)
        await act(async () => interruptedRetry.resolve(pass))
        await waitFor(() =>
          expect(mockUpsertLatestSummaries).toHaveBeenCalledTimes(1),
        )
        if (writeTiming === "held") {
          expect(stop).toBeVisible()
          expect(screen.getByRole("status")).toHaveTextContent(
            "Test stopped · 1 model unfinished",
          )
          await act(async () => historyWrite.resolve())
        }
        await rerun()
        expect(screen.getByRole("status")).toHaveTextContent(
          "Test stopped · 1 model unfinished",
        )
        expect(
          screen.getAllByText("modelList:batchVerify.status.pass"),
        ).toHaveLength(2)
        expect(
          screen.getByText("modelList:batchVerify.messages.stopped"),
        ).toBeVisible()
      } finally {
        await act(async () => {
          interruptedRetry.resolve(pass)
          historyWrite.resolve()
        })
        testI18n.removeResourceBundle("en", "modelList")
      }
    },
  )

  it("shows a readiness sentence and groups search with the status filters", async () => {
    mockNewApiInventory.mockResolvedValue([
      buildNewApiToken({ id: 1, group: "default", status: 1 }),
    ])
    await renderDialog(
      ["alpha", "beta"].map((modelId) => ({
        key: modelId,
        modelId,
        enableGroups: ["default"],
        source: createAccountSource(account),
      })),
    )
    expect(
      await screen.findByText("modelList:batchVerify.footer.ready"),
    ).toBeVisible()
    const filters = screen.getByRole("group", {
      name: "modelList:batchVerify.filters",
    })
    expect(filters).toContainElement(screen.getByRole("searchbox"))
    expect(filters).toContainElement(
      screen.getByRole("button", {
        name: "modelList:batchVerify.counts.total",
      }),
    )
    expect(screen.getByText("modelList:tools.requests")).not.toBeVisible()
    fireEvent.click(screen.getByText("modelList:batchVerify.details"))
    expect(screen.getByText("modelList:tools.requests")).toBeVisible()
  })
  it("keeps concurrency in a compact top strip and opens its controls on demand", async () => {
    render(
      <BatchVerifyModelsDialog
        isOpen
        onClose={() => {}}
        items={[
          {
            key: "chip",
            modelId: "gpt-4o",
            enableGroups: ["default"],
            source: createAccountSource(account),
          },
        ]}
      />,
    )

    const chip = await screen.findByRole("button", {
      name: "modelList:tools.concurrent 2",
    })
    expect(chip).toBeVisible()
    expect(
      screen.getByRole("checkbox", {
        name: "aiApiVerification:verifyDialog.probes.text-generation",
        hidden: true,
      }),
    ).not.toBeVisible()
    expect(screen.getByText("modelList:tools.requests")).not.toBeVisible()
    fireEvent.click(
      screen.getByRole("button", {
        name: /modelList:batchVerify.probes.label/,
      }),
    )
    expect(
      screen.getByRole("checkbox", {
        name: "aiApiVerification:verifyDialog.probes.text-generation",
      }),
    ).toBeVisible()
    fireEvent.click(
      screen.getByRole("button", {
        name: /modelList:batchVerify.probes.label/,
      }),
    )
    expect(screen.getByText("modelList:tools.requests")).not.toBeVisible()
    expect(
      screen.queryByRole("textbox", { name: "modelList:tools.concurrent" }),
    ).not.toBeInTheDocument()
    fireEvent.click(chip)
    expect(
      screen.getByRole("textbox", { name: "modelList:tools.concurrent" }),
    ).toBeVisible()
    expect(
      screen.getAllByRole("slider", { name: "modelList:tools.concurrent" }),
    ).toHaveLength(1)
  })

  it.each([
    { barWidth: 640, right: "280px", top: "52px" },
    { barWidth: 280, right: "0px", top: "100%" },
  ])(
    "keeps the concurrency panel inside a $barWidth px bar",
    async ({ barWidth, right, top }) => {
      await renderDialog([
        {
          key: "geometry-profile",
          modelId: "gpt-4o",
          enableGroups: [],
          source: createProfileSource(buildApiCredentialProfile()),
        },
      ])
      const limit = "modelList:tools.concurrent"
      const trigger = screen.getByRole("button", { name: `${limit} 2` })
      const anchor = trigger.parentElement!
      const bar = anchor.parentElement!
      Object.defineProperties(anchor, {
        offsetLeft: { value: 120 },
        offsetTop: { value: 20 },
        offsetHeight: { value: 32 },
      })
      Object.defineProperty(bar, "clientWidth", { value: barWidth })
      const width = vi
        .spyOn(HTMLElement.prototype, "offsetWidth", "get")
        .mockReturnValue(240)
      try {
        fireEvent.click(trigger)
        const panel = screen.getByRole("dialog", { name: limit })
        expect(panel.style.getPropertyValue("--concurrency-right")).toBe(right)
        expect(panel.style.getPropertyValue("--concurrency-top")).toBe(top)
      } finally {
        width.mockRestore()
      }
    },
  )
  it("dismisses concurrency outside without losing an invalid draft or stealing focus", async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(
      <BatchVerifyModelsDialog
        isOpen
        onClose={onClose}
        items={[
          {
            key: "profile-outside",
            modelId: "gpt-4o",
            enableGroups: [],
            source: createProfileSource(
              buildApiCredentialProfile({
                id: "profile-outside",
                name: "Profile",
                baseUrl: "https://example.invalid",
                apiKey: "synthetic",
                apiType: API_TYPES.OPENAI_COMPATIBLE,
              }),
            ),
          },
        ]}
      />,
    )
    const chip = await screen.findByRole("button", {
      name: "modelList:tools.concurrent 2",
    })
    await user.click(chip)
    const input = screen.getByRole("textbox", {
      name: "modelList:tools.concurrent",
    })
    await user.clear(input)
    await user.type(input, "17")
    await user.click(
      screen.getByRole("heading", { name: "modelList:batchVerify.title" }),
    )
    expect(input).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    expect(
      screen.getByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    ).toBeDisabled()
    await user.click(chip)
    expect(
      screen.getByRole("textbox", { name: "modelList:tools.concurrent" }),
    ).toHaveValue("17")
    await user.click(screen.getByRole("button", { name: "4" }))
    const search = screen.getByRole("searchbox")
    await user.click(search)
    expect(search).toHaveFocus()
    expect(
      screen.queryByRole("textbox", { name: "modelList:tools.concurrent" }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    ).toBeEnabled()
  })

  it("dismisses concurrency with Escape and returns focus before closing the batch", async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<BatchVerifyModelsDialog isOpen items={[]} onClose={onClose} />)
    const chip = await screen.findByRole("button", {
      name: "modelList:tools.concurrent 2",
    })
    await user.click(chip)
    const input = screen.getByRole("textbox", {
      name: "modelList:tools.concurrent",
    })
    await user.clear(input)
    await user.type(input, "4{Escape}")
    expect(onClose).not.toHaveBeenCalled()
    expect(input).not.toBeInTheDocument()
    expect(chip).toHaveFocus()
    expect(chip).toHaveAccessibleName("modelList:tools.concurrent 4")
    await user.keyboard("{Enter}{Escape}")
    expect(onClose).not.toHaveBeenCalled()
    expect(chip).toHaveAttribute("aria-expanded", "false")
    await user.keyboard("{Escape}")
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  beforeEach(() => {
    mockFetchDisplayAccountRuntimeKeys.mockReset()
    mockNewApiInventory.mockReset()
    mockProbeDefinitions.mockReset()
    mockResolveDisplayAccountRuntimeKeySecret.mockReset()
    mockNewApiSecret.mockReset()
    mockRunApiVerificationProbe.mockReset()
    mockStartProductAnalyticsAction.mockReset()
    mockCompleteStartProductAnalyticsAction.mockReset()
    mockCompleteTrackedProductAnalyticsAction.mockReset()
    mockStartProductAnalyticsAction.mockReturnValue({
      complete: mockCompleteStartProductAnalyticsAction,
    })
    mockTotalListHeightChanged.current = undefined
    mockTrackProductAnalyticsActionStarted.mockReset()
    mockTrackProductAnalyticsActionStarted.mockReturnValue({
      complete: mockCompleteTrackedProductAnalyticsAction,
    })
    mockUpsertLatestSummary.mockReset()
    mockUpsertLatestSummary.mockImplementation(async (summary) => summary)
    mockUpsertLatestSummaries.mockReset()
  })

  it("applies the selected mode to every model and labels the batch results", async () => {
    const user = userEvent.setup()
    const profile = {
      id: "profile-mode",
      requestHeaders: { "x-client": "batch-profile" },
      name: "Profile",
      baseUrl: "https://example.invalid",
      apiKey: "sk-synthetic",
      apiType: API_TYPES.OPENAI,
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 1,
    }
    mockRunApiVerificationProbe.mockResolvedValue({
      id: "text-generation",
      status: "pass",
      latencyMs: 1,
      summary: "Text generation succeeded",
      mode: "non-streaming",
    })
    await renderDialog(
      ["gpt-a", "gpt-b"].map((modelId) => ({
        key: "profile:profile-mode:model:" + modelId,
        modelId,
        enableGroups: [],
        source: { kind: "profile", profile },
      })),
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
    await user.click(
      screen.getByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() =>
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2),
    )
    await user.click(screen.getByText("modelList:batchVerify.details"))
    for (const modelId of ["gpt-a", "gpt-b"]) {
      expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
        expect.objectContaining({
          modelId,
          mode: "non-streaming",
          requestHeaders: { "x-client": "batch-profile" },
        }),
      )
      const modelDetails = screen.getByText(modelId, {
        selector: "p",
      }).parentElement
      expect(modelDetails).not.toBeNull()
      expect(
        within(modelDetails!).getByText(
          /aiApiVerification:verifyDialog\.probes\.text-generation/,
        ),
      ).toHaveTextContent("aiApiVerification:verifyDialog.modes.nonStreaming")
    }
  })

  it("runs matching probes for mixed modalities and displays generated media", async () => {
    const user = userEvent.setup()
    const profile = {
      id: "profile-modalities",
      name: "Profile",
      baseUrl: "https://example.invalid",
      apiKey: "synthetic",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 1,
    }
    mockRunApiVerificationProbe.mockImplementation(async ({ probeId }) => ({
      id: probeId,
      status: "pass",
      latencyMs: 1,
      summary: "Verified",
      ...(probeId === "image-generation"
        ? {
            media: {
              type: "image",
              url: "https://example.invalid/generated.png",
            },
          }
        : {}),
    }))
    await renderDialog(
      ["gpt-4o", "custom-vector", "gpt-image-1"].map((modelId) => ({
        key: modelId,
        modelId,
        enableGroups: [],
        supportedEndpointTypes:
          modelId === "custom-vector" ? ["/v1/embeddings"] : undefined,
        source: { kind: "profile", profile },
      })),
    )
    await user.click(
      await screen.findByText(
        "aiApiVerification:verifyDialog.probes.image-generation",
      ),
    )
    await user.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() =>
      expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
        expect.objectContaining({
          modelId: "custom-vector",
          probeId: "embedding",
        }),
      ),
    )
    expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
      expect.objectContaining({
        modelId: "gpt-4o",
        probeId: "text-generation",
      }),
    )
    expect(await screen.findByRole("img")).toHaveAttribute(
      "src",
      "https://example.invalid/generated.png",
    )
    expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(3)
  })

  it("defaults to two workers and keeps paid media opt-in", () => {
    expect(
      getDefaultSelectedProbeIds(
        ["gpt-4o", "gpt-image-1", "sora-2"].map(
          (modelId) => ({ modelId }) as BatchVerifyModelItem,
        ),
      ),
    ).toEqual(["text-generation"])
    expect(MODEL_LIST_BATCH_VERIFY_CONCURRENCY).toBe(2)
  })
  it("blocks invalid origin limits and repairs the draft even with the last valid preset", async () => {
    await renderDialog([
      {
        key: "first",
        modelId: "gpt-4o",
        enableGroups: [],
        source: { kind: "account", account },
      },
    ])
    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:tools.concurrent 2",
      }),
    )
    const input = await screen.findByRole("textbox", {
      name: "modelList:tools.concurrent",
    })
    const start = screen.getByRole("button", {
      name: "modelList:batchVerify.actions.start",
    })
    expect(input).toHaveValue("2")
    for (const value of ["", "0", "1.5", "-1", "abc", "17"]) {
      fireEvent.change(input, { target: { value } })
      expect(input).toHaveAttribute("aria-invalid", "true")
      expect(start).toBeDisabled()
    }
    fireEvent.click(screen.getByRole("button", { name: "2" }))
    expect(input).toHaveValue("2")
    fireEvent.change(input, { target: { value: "16" } })
    expect(screen.getByText("modelList:tools.concurrencyWarning")).toBeVisible()
    expect(start).toBeEnabled()
    fireEvent.click(
      screen.getByRole("button", { name: "modelList:tools.decrease" }),
    )
    expect(input).toHaveValue("15")
  })

  it("runs separate origins concurrently while limiting each origin independently", async () => {
    let active = 0
    let peak = 0
    const perOrigin = new Map<string, number>()
    const originPeaks = new Map<string, number>()
    mockRunApiVerificationProbe.mockImplementation(
      async ({ baseUrl }: { baseUrl: string }) => {
        const origin = new URL(baseUrl).origin
        const next = (perOrigin.get(origin) ?? 0) + 1
        perOrigin.set(origin, next)
        originPeaks.set(origin, Math.max(originPeaks.get(origin) ?? 0, next))
        peak = Math.max(peak, ++active)
        await new Promise((resolve) => setTimeout(resolve, 20))
        active -= 1
        perOrigin.set(origin, perOrigin.get(origin)! - 1)
        return {
          id: "text-generation",
          status: "pass",
          latencyMs: 1,
          summary: "OK",
        }
      },
    )
    const profile = (origin: string, id: string) => ({
      id: `profile-${id}`,
      requestHeaders: {},
      name: origin,
      baseUrl: `https://${origin}.example.invalid`,
      apiKey: "synthetic",
      apiType: API_TYPES.OPENAI,
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 1,
    })
    await renderDialog(
      ["a1", "a2", "a3", "b1", "b2", "b3"].map((modelId) => ({
        key: modelId,
        modelId,
        enableGroups: [],
        source: {
          kind: "profile",
          profile: { ...profile(modelId[0]!, modelId), id: modelId },
        },
      })),
    )
    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "modelList:batchVerify.actions.rerun",
        }),
      ).toBeVisible(),
    )
    expect(peak).toBe(4)
    expect(originPeaks).toEqual(
      new Map([
        ["https://a.example.invalid", 2],
        ["https://b.example.invalid", 2],
      ]),
    )
  })

  it.each(
    (
      [
        ["ab", "xx", false],
        ["aa", "xy", false],
        ["ab", "xy", false],
        ["aa", "xx", false],
        ["ab", "xx", true],
        ["ab", "xx", false, true],
      ] as const
    ).flatMap(([accounts, gateways, retry, schemeLess = false]) =>
      [0, 1].map((first) => ({
        accounts,
        gateways,
        retry,
        first,
        schemeLess,
      })),
    ),
  )(
    "limits actual probe origins $accounts → $gateways (429 retry $retry, first $first, scheme-less $schemeLess)",
    async ({ accounts, gateways, retry, first, schemeLess }) => {
      const events: string[] = []
      const releaseKey: Array<() => void> = []
      let finish!: () => void
      const blocked = new Promise<void>((resolve) => {
        finish = resolve
      })
      let measuring = !retry
      const keys = [0, 1].map(
        (i) =>
          new Promise<void>((resolve) => {
            releaseKey[i] = resolve
          }),
      )
      mockNewApiInventory.mockResolvedValue([
        buildNewApiToken({ id: 1, group: "default", key: "demo", status: 1 }),
      ])
      mockResolveDisplayAccountRuntimeKeySecret.mockImplementation(
        async ({ id }, key) => {
          const i = Number(id)
          if (measuring) {
            await keys[i]
            events.push("key" + i)
          }
          return {
            ...key,
            baseUrl:
              (schemeLess && i === 0 ? "" : "https://") +
              gateways[i] +
              ".example.invalid/v" +
              i,
          }
        },
      )
      mockRunApiVerificationProbe.mockImplementation(
        async ({ baseUrl, modelId }) => {
          if (!measuring)
            return {
              id: "text-generation",
              status: "fail",
              output: { inferredHttpStatus: 429 },
              latencyMs: 1,
              summary: "Limited",
            }
          const origin = new URL(
            toVersionedProtocolMount(API_TYPES.OPENAI, baseUrl)!,
          ).origin
          const target = modelId + "@" + origin
          events.push("+" + target)
          await blocked
          events.push("-" + target)
          return {
            id: "text-generation",
            status: "pass",
            latencyMs: 1,
            summary: "OK",
          }
        },
      )
      await renderDialog(
        [0, 1].map((i) => ({
          key: String(i),
          modelId: "gpt-4o-" + i,
          enableGroups: ["default"],
          source: {
            kind: "account",
            account: {
              ...account,
              id: String(i),
              baseUrl: "https://" + accounts[i] + ".example.invalid",
            },
          },
        })),
      )
      if (!retry) {
        fireEvent.click(
          await screen.findByRole("button", {
            name: "modelList:tools.concurrent 2",
          }),
        )
        fireEvent.change(
          await screen.findByRole("textbox", {
            name: "modelList:tools.concurrent",
          }),
          { target: { value: "1" } },
        )
      }
      fireEvent.click(
        await screen.findByRole("button", {
          name: "modelList:batchVerify.actions.start",
        }),
      )
      if (retry) {
        const retryButton = await screen.findByRole("button", {
          name: /modelList:tools.rate/,
        })
        expect(
          screen.getAllByText("modelList:batchVerify.status.fail"),
        ).toHaveLength(2)
        measuring = true
        fireEvent.click(retryButton)
      }
      const second = 1 - first
      await act(async () => releaseKey[first]!())
      await act(async () => releaseKey[second]!())
      await act(async () => finish())
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.rerun",
      })
      const target = (i: number) =>
        "gpt-4o-" + i + "@https://" + gateways[i] + ".example.invalid"
      const a = target(first)
      const b = target(second)
      expect(events).toEqual([
        "key" + first,
        "+" + a,
        "key" + second,
        ...(gateways === "xx" ? ["-" + a, "+" + b] : ["+" + b, "-" + a]),
        "-" + b,
      ])
      expect(
        screen.getAllByText("modelList:batchVerify.status.pass"),
      ).toHaveLength(2)
      expect(
        screen.getByRole("button", {
          name: `modelList:tools.concurrent ${retry ? "2" : "1"}`,
        }),
      ).toBeVisible()
    },
  )

  it("keeps row retry inactive until the failed model is checked again", async () => {
    const user = userEvent.setup()
    const profile = buildApiCredentialProfile({
      apiType: API_TYPES.OPENAI_COMPATIBLE,
    })
    const pass = {
      id: "text-generation",
      status: "pass",
      latencyMs: 1,
      summary: "OK",
    }
    mockRunApiVerificationProbe
      .mockResolvedValueOnce({ ...pass, status: "fail", summary: "Error" })
      .mockResolvedValue(pass)
    await renderDialog(
      ["gpt-4o", "gpt-4.1"].map((modelId) => ({
        key: modelId,
        modelId,
        enableGroups: [],
        source: createProfileSource(profile),
      })),
    )
    await user.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )
    const retry = await screen.findByRole("button", {
      name: "modelList:tools.retry gpt-4o",
    })
    const search = screen.getByRole("searchbox")
    await user.type(search, "4o")
    const checkbox = screen.getByTestId(
      getBatchVerifyModelCheckboxTestId("gpt-4o"),
    )
    await user.click(checkbox)
    expect(retry).toBeDisabled()
    await user.click(retry)
    expect(search).toHaveValue("4o")
    expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2)
    await user.click(checkbox)
    expect(retry).toBeEnabled()
    await user.click(retry)
    await waitFor(() =>
      expect(
        screen.getAllByText("modelList:batchVerify.status.pass"),
      ).toHaveLength(2),
    )
    expect(
      mockRunApiVerificationProbe.mock.calls.map(([args]) => args.modelId),
    ).toEqual(["gpt-4o", "gpt-4.1", "gpt-4o"])
  })

  it.each([1, 2])(
    "announces and preserves the configured speed of %i while retrying only selected 429 failures",
    async (configured) => {
      const profile = {
        id: "test",
        name: "Profile",
        baseUrl: "https://example.invalid",
        apiKey: "synthetic",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        tagIds: [],
        notes: "",
        createdAt: 1,
        updatedAt: 1,
      }
      const pass = {
        id: "text-generation",
        status: "pass",
        latencyMs: 1,
        summary: "OK",
      }
      let resolveRetry!: (result: typeof pass) => void
      const retry = new Promise<typeof pass>((resolve) => {
        resolveRetry = resolve
      })
      mockRunApiVerificationProbe
        .mockResolvedValueOnce({
          ...pass,
          status: "fail",
          output: { inferredHttpStatus: 429 },
        })
        .mockResolvedValueOnce(pass)
        .mockReturnValueOnce(retry)
      await renderDialog(
        ["gpt-4o", "gpt-4.1"].map((modelId) => ({
          key: modelId,
          modelId,
          enableGroups: [],
          source: { kind: "profile", profile },
        })),
      )
      if (configured === 1) {
        fireEvent.click(
          screen.getByRole("button", { name: "modelList:tools.concurrent 2" }),
        )
        fireEvent.click(screen.getByRole("button", { name: "1" }))
      }
      fireEvent.click(
        await screen.findByRole("button", {
          name: "modelList:batchVerify.actions.start",
        }),
      )
      fireEvent.click(
        await screen.findByRole("button", { name: /modelList:tools.rate/ }),
      )
      const temporaryChip = await screen.findByRole("button", {
        name: "modelList:tools.concurrent 1",
      })
      const explanation = "modelList:batchVerify.footer.rateLimited"
      try {
        expect(temporaryChip).toBeDisabled()
        expect(temporaryChip).toHaveAttribute("title", explanation)
        const announcement = await screen.findByText(explanation, {
          exact: true,
        })
        expect(announcement).toBeVisible()
        expect(announcement).toHaveAttribute("role", "status")
      } finally {
        resolveRetry(pass)
      }
      await waitFor(() =>
        expect(
          screen.getAllByText("modelList:batchVerify.status.pass").length,
        ).toBe(2),
      )
      expect(
        mockRunApiVerificationProbe.mock.calls.map(([args]) => args.modelId),
      ).toEqual(["gpt-4o", "gpt-4.1", "gpt-4o"])
      expect(
        screen.queryByText(explanation, { exact: true }),
      ).not.toBeInTheDocument()
      fireEvent.click(
        screen.getByRole("button", {
          name: `modelList:tools.concurrent ${configured}`,
        }),
      )
      expect(
        screen.getByRole("button", { name: String(configured) }),
      ).toHaveAttribute("aria-pressed", "true")
      expect(
        screen.getByRole("button", { name: String(3 - configured) }),
      ).toHaveAttribute("aria-pressed", "false")
    },
  )

  it("counts only the models in a partial retry while it is running", async () => {
    testI18n.addResourceBundle("en", "modelList", {
      batchVerify: {
        footer: {
          running_one: "Completed {{completed}} / {{count}} model",
          running_other: "Completed {{completed}} / {{count}} models",
        },
      },
    })
    const profile = {
      id: "retry-count",
      name: "Profile",
      baseUrl: "https://example.invalid",
      apiKey: "synthetic",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 1,
    }
    let releaseRetry!: (result: any) => void
    mockRunApiVerificationProbe
      .mockResolvedValueOnce({
        id: "text-generation",
        status: "fail",
        latencyMs: 1,
        summary: "Temporary failure",
      })
      .mockResolvedValueOnce({
        id: "text-generation",
        status: "pass",
        latencyMs: 1,
        summary: "OK",
      })
      .mockReturnValueOnce(
        new Promise((resolve) => {
          releaseRetry = resolve
        }),
      )
    await renderDialog(
      ["failed", "already-passed"].map((modelId) => ({
        key: modelId,
        modelId,
        enableGroups: [],
        source: { kind: "profile", profile },
      })),
    )
    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )
    await screen.findByRole("button", {
      name: "modelList:batchVerify.actions.rerun",
    })
    fireEvent.click(
      screen.getByRole("button", { name: "modelList:tools.retry failed" }),
    )
    await screen.findByRole("button", {
      name: "modelList:batchVerify.actions.stop",
    })
    expect(screen.getByRole("status")).toHaveTextContent("0 / 1")
    releaseRetry({
      id: "text-generation",
      status: "pass",
      latencyMs: 1,
      summary: "Recovered",
    })
    testI18n.removeResourceBundle("en", "modelList")
  })
  it("derives skipped status for empty probe results", () => {
    expect(deriveBatchVerifyRowStatus([])).toBe("skipped")
  })

  it("extracts account and profile ids for failure logs", () => {
    expect(
      getBatchVerifyFailureLogIds({
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      } as any),
    ).toEqual({ accountId: "acc-1", profileId: undefined })

    expect(
      getBatchVerifyFailureLogIds({
        key: "profile:profile-1:model:claude-3-5-sonnet",
        modelId: "claude-3-5-sonnet",
        enableGroups: [],
        source: {
          kind: "profile",
          profile: {
            id: "profile-1",
            name: "Profile One",
            baseUrl: "https://anthropic.example.com",
            apiKey: "profile-secret",
            apiType: API_TYPES.ANTHROPIC,
          },
        },
      } as any),
    ).toEqual({ accountId: undefined, profileId: "profile-1" })
  })

  it("uses the virtual row list for every batch size", async () => {
    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    expect(
      await screen.findByTestId("batch-verify-virtual-list"),
    ).toBeInTheDocument()
    expect(
      await screen.findByTestId(
        getBatchVerifyRowTestId("account:acc-1:model:gpt-4o"),
      ),
    ).toBeInTheDocument()
  })

  it("shows each row source account and site host before running", async () => {
    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    const row = await screen.findByTestId(
      getBatchVerifyRowTestId("account:acc-1:model:gpt-4o"),
    )

    expect(row).toHaveTextContent("Account One · api.example.com")
    expect(
      row.querySelector('[title="https://api.example.com"]'),
    ).toHaveTextContent("Account One · api.example.com")
  })

  it("shows the saved quote group and reports when no compatible key exists", async () => {
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([
      buildNewApiRuntimeKey(
        account,
        buildNewApiToken({ id: 7, name: "Key Seven", key: "secret-7" }),
      ),
    ])
    const source = { kind: "account", account } as const
    renderDialog([
      {
        key: "favorite:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: [],
        source,
        favorite: {
          offerId: "account:acc-1:",
          group: "vip",
          quotedAt: 1_700_000_000_000,
          chooseFrom: [source],
        },
      },
    ])

    const row = await screen.findByTestId(
      getBatchVerifyRowTestId("favorite:gpt-4o"),
    )
    expect(row).toHaveTextContent("vip")
    await screen.findByText(
      "modelList:batchVerify.messages.noCompatibleRuntimeKey",
    )
  })

  it.each([true, false])(
    "previews a compatible favorite key with account selection=%s",
    async (chooseFrom) => {
      const user = userEvent.setup()
      mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([
        buildNewApiRuntimeKey(
          account,
          buildNewApiToken({ id: 7, name: "Key Seven", key: "secret-7" }),
        ),
        buildNewApiRuntimeKey(
          account,
          buildNewApiToken({ id: 8, name: "Key Eight", key: "secret-8" }),
        ),
      ])
      const source = { kind: "account", account } as const
      const key = "favorite:compatible"
      renderDialog([
        {
          key,
          modelId: "gpt-4o",
          enableGroups: null,
          source,
          favorite: {
            offerId: "account:acc-1:",
            ...(chooseFrom ? { chooseFrom: [source] } : {}),
          },
        },
      ])
      if (chooseFrom) {
        const picker = await screen.findByRole("combobox", {
          name: "modelList:favorites.chooseAccountKey",
        })
        expect(
          screen.getByTestId(getBatchVerifyModelCheckboxTestId(key)),
        ).not.toBeChecked()
        await user.click(picker)
        await user.click(
          screen.getByRole("option", { name: "Account One · Key Seven" }),
        )
        expect(
          screen.getByTestId(getBatchVerifyModelCheckboxTestId(key)),
        ).toBeChecked()
        await user.click(picker)
        await user.click(
          screen.getByRole("option", { name: "Account One · Key Eight" }),
        )
        expect(picker).toHaveTextContent("Key Eight")
      } else {
        expect(
          await screen.findByText("modelList:batchVerify.runtimeKeyUsed"),
        ).toBeVisible()
        expect(
          screen.getByTestId(getBatchVerifyModelCheckboxTestId(key)),
        ).toBeChecked()
      }
      expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    },
  )

  it("reports an unavailable favorite key inventory", async () => {
    mockFetchDisplayAccountRuntimeKeys.mockRejectedValue(new Error("offline"))
    const source = { kind: "account", account } as const
    renderDialog([
      {
        key: "favorite:offline",
        modelId: "offline",
        enableGroups: [],
        source,
        favorite: { offerId: "account:acc-1:", chooseFrom: [source] },
      },
    ])

    await screen.findByText("modelList:status.fallback.loadKeysFailedFallback")
  })

  it("shrinks the virtual row container to the measured content height", async () => {
    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    const virtualList = await screen.findByTestId("batch-verify-virtual-list")
    const listContainer = virtualList.parentElement

    act(() => {
      mockTotalListHeightChanged.current?.(48)
    })

    expect(listContainer).toHaveStyle({ height: "48px" })
  })

  it("uses a user command to reveal a Qulink Cookie key for batch verification", async () => {
    const points = {
      ...account,
      siteType: SITE_TYPES.QULINK,
      baseUrl: "https://qulink.cyou",
      authType: AuthTypeEnum.Cookie,
    }
    mockNewApiInventory.mockResolvedValueOnce([
      { id: 1, name: "Studio", key: "", status: 1, group: "default" },
    ])
    mockNewApiSecret.mockResolvedValueOnce({ key: "sk-fixture" })
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "pass",
      latencyMs: 1,
      summary: "OK",
    })
    await renderDialog([
      {
        key: "points",
        modelId: "gpt-5.6",
        enableGroups: null,
        source: { kind: "account", account: points },
      },
    ])
    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )
    await waitFor(() =>
      expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
        expect.objectContaining({ apiKey: "sk-fixture", modelId: "gpt-5.6" }),
      ),
    )
    expect(mockResolveDisplayAccountRuntimeKeySecret).toHaveBeenCalledWith(
      points,
      expect.anything(),
      expect.objectContaining({
        protectionBypassExecution: expect.objectContaining({
          kind: "user_command",
          command: "manage_api_keys",
        }),
      }),
    )
  })

  it.each([1, 2, 4])(
    "runs overlapping offers once per resolved key at concurrency %i",
    async (concurrency) => {
      mockFetchDisplayAccountRuntimeKeys.mockResolvedValue(
        ["default", "vip"].map((group, i) =>
          buildNewApiRuntimeKey(
            account,
            buildNewApiToken({
              id: i + 1,
              key: "synthetic-" + group,
              group,
              status: 1,
            }),
          ),
        ),
      )
      mockResolveDisplayAccountRuntimeKeySecret.mockImplementation(
        async (_account, key) => key,
      )
      mockRunApiVerificationProbe.mockResolvedValue({
        id: "text-generation",
        status: "pass",
        latencyMs: 1,
        summary: "Pass",
      })
      await renderDialog(
        [["default", "vip"], ["default"], ["vip"]].map((enableGroups) => ({
          key: enableGroups.join(","),
          comparisonGroup: enableGroups.join(","),
          modelId: "gpt-4o",
          enableGroups,
          source: { kind: "account", account },
        })),
      )
      await screen.findByText("modelList:tools.duplicate")
      const toggle = screen.getByTestId(
        getBatchVerifyModelCheckboxTestId("default,vip"),
      )
      fireEvent.click(toggle)
      expect(
        screen.queryByText("modelList:tools.duplicate"),
      ).not.toBeInTheDocument()
      fireEvent.click(toggle)
      fireEvent.click(
        await screen.findByRole("button", {
          name: "modelList:tools.concurrent 2",
        }),
      )
      fireEvent.click(
        await screen.findByRole("button", { name: String(concurrency) }),
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "modelList:batchVerify.actions.start",
        }),
      )
      await waitFor(() =>
        expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalledTimes(
          1,
        ),
      )
      expect(
        mockRunApiVerificationProbe.mock.calls
          .map(([args]) => args.apiKey)
          .sort(),
      ).toEqual(["synthetic-default", "synthetic-vip"])
      expect(mockUpsertLatestSummary).toHaveBeenCalledTimes(2)
      expect(screen.getByText("modelList:tools.duplicate")).toBeVisible()
    },
  )

  it("counts only applicable, distinct and potentially runnable requests in preflight", async () => {
    testI18n.addResourceBundle("en", "modelList", {
      tools: { requests: "Planned {{value}}" },
      batchVerify: {
        workbench: {
          results: "Models & results · {{value}}",
          ready: "Ready",
          missing: "Missing",
          merged: "Merged",
          deferred: "Deferred",
          unknown: "Unconfirmed",
        },
      },
    })
    try {
      mockFetchDisplayAccountRuntimeKeys.mockImplementation(async ({ id }) => {
        if (id === "unknown") throw new Error("inventory failed")
        return id === "missing"
          ? []
          : [
              buildNewApiToken({
                id: 1,
                group: "default",
                key: "demo",
                status: 1,
              }),
            ]
      })
      await renderDialog(
        ["ready", "ready", "missing", "deferred", "unknown"].map((id, i) => ({
          key: String(i),
          modelId: "gpt-4o",
          enableGroups: ["default"],
          source: {
            kind: "account",
            account: {
              ...account,
              id,
              siteType:
                id === "deferred" ? SITE_TYPES.SHAREDCHAT : SITE_TYPES.NEW_API,
            },
          },
        })),
      )
      await screen.findByText("modelList:tools.duplicate")
      await screen.findByText("modelList:tools.unknown")
      fireEvent.click(screen.getByText("modelList:batchVerify.details"))
      await waitFor(() => expect(screen.getByText(/Planned 3/)).toBeVisible())
      // Accessible names collapse whitespace, hiding a missing interpolation.
      expect(screen.getByText("Planned 3")).toBeVisible()
      for (const label of [
        "Ready",
        "Missing",
        "Merged",
        "Deferred",
        "Unconfirmed",
      ]) {
        expect(screen.getByText(label).parentElement).toHaveTextContent("1")
      }
      expect(screen.queryByText("-")).not.toBeInTheDocument()
      for (const id of ["0", "1", "3", "4"])
        fireEvent.click(
          screen.getByTestId(getBatchVerifyModelCheckboxTestId(id)),
        )
      expect(screen.getByText(/Planned 0/)).toBeVisible()
      expect(
        screen.getByRole("button", {
          name: "modelList:batchVerify.actions.start",
        }),
      ).toBeEnabled()
    } finally {
      testI18n.removeResourceBundle("en", "modelList")
    }
  })

  it("reports the started probe count when Start beats key preflight", async () => {
    testI18n.addResourceBundle("en", "modelList", {
      tools: {
        requests: "Planned calls {{value}}",
        lastRunProbeCalls: "Last run started {{value}} probes",
      },
    })
    try {
      const key = buildNewApiRuntimeKey(
        account,
        buildNewApiToken({ id: 1, group: "default", key: "demo", status: 1 }),
      )
      let release!: () => void
      mockFetchDisplayAccountRuntimeKeys.mockReturnValueOnce(
        new Promise((resolve) => {
          release = () => resolve([key])
        }),
      )
      mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
      mockRunApiVerificationProbe.mockResolvedValue({
        id: "text-generation",
        status: "pass",
        latencyMs: 1,
        summary: "Pass",
      })
      await renderDialog(
        [["default", "vip"], ["default"]].map((enableGroups) => ({
          source: { kind: "account", account },
          enableGroups,
          key: enableGroups.join(","),
          modelId: "gpt-4o",
        })),
      )
      fireEvent.click(screen.getByText("modelList:batchVerify.details"))
      expect(await screen.findByText("Planned calls 2")).toBeVisible()
      fireEvent.click(
        screen.getByRole("button", {
          name: "modelList:batchVerify.actions.start",
        }),
      )
      release()
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.rerun",
      })
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(1)
      expect(screen.getByText("Last run started 1 probes")).toBeVisible()
    } finally {
      testI18n.removeResourceBundle("en", "modelList")
    }
  })

  it.each([
    ["default", "default", 1, 1, 1],
    ["default", "default", 2, 1, 1],
    ["default", "vip", 2, 1, 2],
    ["vip", "default", 2, 2, 1],
  ] as const)(
    "shows an upper bound before rerunning with inventory first key %s → %s and %i rows",
    async (first, next, rows, firstCalls, rerunCalls) => {
      testI18n.addResourceBundle("en", "modelList", {
        tools: {
          rerunRequestLimit_one: "Up to {{count}} probe next run",
          rerunRequestLimit_other: "Up to {{count}} probes next run",
          lastRunProbeCalls: "Last run started {{value}} probes",
        },
      })
      try {
        const keys = ["default", "vip"].map((group, i) =>
          buildNewApiRuntimeKey(
            account,
            buildNewApiToken({ id: i + 1, key: group, group, status: 1 }),
          ),
        )
        mockFetchDisplayAccountRuntimeKeys
          .mockResolvedValueOnce(
            first === "default" ? keys : [...keys].reverse(),
          )
          .mockResolvedValueOnce(
            next === "default" ? keys : [...keys].reverse(),
          )
        mockResolveDisplayAccountRuntimeKeySecret.mockImplementation(
          async (_account, key) => key,
        )
        mockRunApiVerificationProbe.mockResolvedValue({
          id: "text-generation",
          status: "pass",
          latencyMs: 1,
          summary: "Pass",
        })
        const groups = [["default", "vip"], ["default"]].slice(0, rows)
        await renderDialog(
          groups.map((enableGroups) => ({
            source: { kind: "account", account },
            enableGroups,
            key: enableGroups.join(","),
            modelId: "gpt-4o",
          })),
        )
        await waitFor(() =>
          expect(
            screen.getAllByText(/modelList:tools.(ready|duplicate)/),
          ).toHaveLength(rows),
        )
        fireEvent.click(
          screen.getByRole("button", {
            name: "modelList:batchVerify.actions.start",
          }),
        )
        const rerun = () =>
          screen.findByRole("button", {
            name: "modelList:batchVerify.actions.rerun",
          })
        await rerun()
        expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(firstCalls)
        expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledTimes(1)
        const limit =
          rows === 1 ? "Up to 1 probe next run" : "Up to 2 probes next run"
        if (
          !screen.getByText("modelList:batchVerify.details").closest("details")
            ?.open
        ) {
          fireEvent.click(screen.getByText("modelList:batchVerify.details"))
        }
        expect(screen.getByText(limit)).toBeVisible()
        expect(
          screen.getByText(`Last run started ${firstCalls} probes`),
        ).toBeVisible()

        fireEvent.click(await rerun())
        await rerun()
        expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledTimes(2)
        expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(
          firstCalls + rerunCalls,
        )
        if (
          !screen.getByText("modelList:batchVerify.details").closest("details")
            ?.open
        )
          fireEvent.click(screen.getByText("modelList:batchVerify.details"))
        expect(screen.getByText(limit)).toBeVisible()
        expect(
          screen.getByText(`Last run started ${rerunCalls} probes`),
        ).toBeVisible()
      } finally {
        testI18n.removeResourceBundle("en", "modelList")
      }
    },
  )

  it("keeps different protocols and source bindings independent on the same key", async () => {
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([
      buildNewApiRuntimeKey(
        account,
        buildNewApiToken({ id: 1, key: "demo", group: "default", status: 1 }),
      ),
    ])
    mockResolveDisplayAccountRuntimeKeySecret.mockImplementation(
      async (_account, key) => key,
    )
    mockRunApiVerificationProbe.mockResolvedValue({
      id: "text-generation",
      status: "pass",
      latencyMs: 1,
      summary: "Pass",
    })
    await renderDialog(
      ["chat", "responses", "chat"].map((endpoint, i) => ({
        key: String(i),
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
        sourceIdentity:
          i === 2
            ? { kind: "account-token", tokenId: 1, id: "acc-1:token:1" }
            : undefined,
        supportedEndpointTypes: [endpoint],
      })),
    )
    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )
    await waitFor(() =>
      expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalledTimes(1),
    )
    expect(
      mockRunApiVerificationProbe.mock.calls
        .map(([args]) => args.apiType)
        .sort(),
    ).toEqual(
      [
        API_TYPES.OPENAI,
        API_TYPES.OPENAI_COMPATIBLE,
        API_TYPES.OPENAI_COMPATIBLE,
      ].sort(),
    )
  })

  it("uses the first compatible account token and runs text-generation for the model", async () => {
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValueOnce({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "pass",
      latencyMs: 12,
      summary: "Text generation succeeded",
    })

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByRole("combobox", {
        name: "modelList:batchVerify.apiType.label",
      }),
    )
    fireEvent.click(
      await screen.findByRole("option", {
        name: "aiApiVerification:verifyDialog.apiTypes.openai",
      }),
    )
    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
        expect.objectContaining({
          baseUrl: "https://api.example.com",
          apiKey: "sk-real",
          apiType: API_TYPES.OPENAI,
          modelId: "gpt-4o",
          probeId: "text-generation",
          abortSignal: expect.any(AbortSignal),
        }),
      )
    })
    expect(
      await screen.findByText("modelList:batchVerify.messages.probeSummary"),
    ).toBeInTheDocument()
    expect(
      screen.getAllByText(
        "aiApiVerification:verifyDialog.probes.text-generation",
      ).length,
    ).toBeGreaterThan(0)
    expect(
      await screen.findByText("modelList:batchVerify.runtimeKeyUsed"),
    ).toBeInTheDocument()
    expect(mockUpsertLatestSummary).toHaveBeenCalledTimes(1)
  })

  it("never probes when the last compatible GPT-GOD key has no usable link", async () => {
    const site = {
      ...account,
      siteType: SITE_TYPES.GPTGOD,
      baseUrl: "https://gptgod.online",
    }
    const keys = [1, 2].map((id) =>
      buildNewApiRuntimeKey(
        site,
        buildNewApiToken({ id, key: "sk-***masked", group: "vip" }),
      ),
    )
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce(keys)
    mockResolveDisplayAccountRuntimeKeySecret.mockRejectedValue(
      new AccountRuntimeKeySecretUnavailableError("unavailable"),
    )
    await renderDialog([
      {
        key: "gptgod:gpt-4o:vip",
        modelId: "gpt-4o",
        enableGroups: ["vip"],
        source: { kind: "account", account: site },
        sourceIdentity: {
          kind: "provider-catalog",
          id: "provider-catalog:gptgod",
          provider: SITE_TYPES.GPTGOD,
          providerName: "GPT-GOD",
          hasSelectedAccount: true,
        },
      },
    ])
    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )
    expect(
      await screen.findByText("modelList:keyDialog.secretUnavailable"),
    ).toBeVisible()
    expect(mockResolveDisplayAccountRuntimeKeySecret).toHaveBeenCalledTimes(2)
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
  })

  it("finds a linked compatible key when the selected public catalog has an unlinked masked key", async () => {
    const gptGod = {
      ...account,
      siteType: SITE_TYPES.GPTGOD,
      baseUrl: "https://gptgod.online",
    }
    const first = buildNewApiRuntimeKey(
      gptGod,
      buildNewApiToken({ id: 1, key: "sk-***first", group: "vip" }),
    )
    const otherGroup = buildNewApiRuntimeKey(
      gptGod,
      buildNewApiToken({ id: 2, group: "default" }),
    )
    const linked = buildNewApiRuntimeKey(
      gptGod,
      buildNewApiToken({ id: 3, key: "sk-***linked", group: "vip" }),
    )
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([
      first,
      otherGroup,
      linked,
    ])
    mockResolveDisplayAccountRuntimeKeySecret
      .mockRejectedValueOnce(
        new AccountRuntimeKeySecretUnavailableError("unavailable"),
      )
      .mockResolvedValueOnce({
        ...linked,
        secret: "sk-linked",
        baseUrl: "https://api.gptgod.online/v1",
      })
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "pass",
      latencyMs: 12,
      summary: "Succeeded",
    })

    await renderDialog([
      {
        key: "gptgod:gpt-4o:vip",
        modelId: "gpt-4o",
        enableGroups: ["vip"],
        source: { kind: "account", account: gptGod },
        sourceIdentity: {
          kind: "provider-catalog",
          id: "provider-catalog:gptgod",
          provider: SITE_TYPES.GPTGOD,
          providerName: "GPT-GOD",
          hasSelectedAccount: true,
        },
      },
    ])
    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() =>
      expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
        expect.objectContaining({
          baseUrl: "https://api.gptgod.online/v1",
          apiKey: "sk-linked",
          modelId: "gpt-4o",
        }),
      ),
    )
    expect(
      mockResolveDisplayAccountRuntimeKeySecret.mock.calls.map(
        (args) => args[1],
      ),
    ).toEqual([first, linked])
  })

  it("uses the account-token runtime key identified by the row source identity", async () => {
    const firstRuntimeKey = {
      ...buildNewApiRuntimeKey(
        account,
        buildNewApiToken({
          id: 1,
          name: "First runtime key",
          key: "sk-***first",
          status: 1,
          group: "default",
          model_limits_enabled: false,
          model_limits: "",
          models: "",
        }),
      ),
      baseUrl: "https://first.example.invalid",
    }
    const secondRuntimeKey = {
      ...firstRuntimeKey,
      id: "account_token:acc-1:2",
      label: "Second runtime key",
      secret: "masked-second",
      baseUrl: "https://second.example.invalid",
      legacyTokenId: 2,
      resourceRef: { ...firstRuntimeKey.resourceRef, resourceId: "2" },
    }
    const resolvedSecondRuntimeKey = {
      ...secondRuntimeKey,
      secret: "sk-second-real",
    }
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([
      firstRuntimeKey,
      secondRuntimeKey,
    ])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValueOnce(
      resolvedSecondRuntimeKey,
    )
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "pass",
      latencyMs: 12,
      summary: "Text generation succeeded",
    })

    await renderDialog([
      {
        key: "account:acc-1:runtime-key:2:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
        sourceIdentity: {
          kind: "account-runtime-key",
          id: "acc-1:runtime-key:account_token:acc-1:2",
          runtimeKeyId: "account_token:acc-1:2",
          runtimeKeyName: "Second runtime key",
        },
      },
    ])

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
        expect.objectContaining({
          baseUrl: "https://second.example.invalid",
          apiKey: "sk-second-real",
          modelId: "gpt-4o",
        }),
      )
    })
    expect(mockNewApiInventory).not.toHaveBeenCalled()
    expect(mockNewApiSecret).not.toHaveBeenCalled()
    expect(mockResolveDisplayAccountRuntimeKeySecret).toHaveBeenCalledWith(
      account,
      secondRuntimeKey,
      { abortSignal: expect.any(AbortSignal) },
    )
  })

  it("uses service-credential runtime keys without fake numeric token ids", async () => {
    const runtimeKey = buildServiceCredentialRuntimeKey(
      buildAccountRuntimeKeyAccount(account),
      {
        kind: "singleton_service_key",
        service: "codex",
        label: "Codex",
        key: "sk-service",
        isAuthenticated: true,
        baseUrl: "https://service.example.invalid",
      },
    )
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([runtimeKey])
    mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValueOnce({
      ...runtimeKey,
      secret: "sk-service-real",
      credential: {
        ...runtimeKey.credential,
        key: "sk-service-real",
      },
    })
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "pass",
      latencyMs: 12,
      summary: "Text generation succeeded",
    })

    await renderDialog([
      {
        key: "account:acc-1:runtime-key:codex:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
        sourceIdentity: {
          kind: "account-runtime-key",
          id: "acc-1:runtime-key:service_credential:acc-1:codex",
          runtimeKeyId: "service_credential:acc-1:codex",
          runtimeKeyName: "Codex",
        },
      },
    ])

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
        expect.objectContaining({
          baseUrl: "https://service.example.invalid",
          apiKey: "sk-service-real",
          modelId: "gpt-4o",
        }),
      )
    })
    expect(mockNewApiInventory).not.toHaveBeenCalled()
    expect(mockNewApiSecret).not.toHaveBeenCalled()
    expect(mockResolveDisplayAccountRuntimeKeySecret).toHaveBeenCalledWith(
      account,
      runtimeKey,
      { abortSignal: expect.any(AbortSignal) },
    )
  })

  it.each([
    { generate: false, listFails: false },
    { generate: false, listFails: true },
    { generate: true, listFails: true },
    { generate: true, listFails: false },
    { generate: false, listFails: true, keyLoadFails: true },
    { generate: true, listFails: true, listThrows: true },
  ])(
    "keeps APIONE inventory out of batch verdicts and history %o",
    async ({ generate, listFails, keyLoadFails, listThrows }) => {
      const owner = { ...account, siteType: SITE_TYPES.APIONE }
      const key = buildApioneRuntimeKey(owner)
      mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
      mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
      if (keyLoadFails)
        mockFetchDisplayAccountRuntimeKeys.mockRejectedValue(
          new Error("Key load failed"),
        )
      mockRunApiVerificationProbe.mockImplementation(async ({ probeId }) => {
        if (listThrows && probeId === API_VERIFICATION_PROBE_IDS.Models)
          throw new Error("Inventory unavailable")
        return {
          id: probeId,
          status:
            listFails && probeId === API_VERIFICATION_PROBE_IDS.Models
              ? API_VERIFICATION_PROBE_STATUSES.Fail
              : API_VERIFICATION_PROBE_STATUSES.Pass,
          latencyMs: 1,
          summary: probeId,
        }
      })
      await renderDialog([
        {
          key: SITE_TYPES.APIONE,
          modelId: "deepseek-v4-flash",
          enableGroups: null,
          source: {
            kind: MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
            account: owner,
          },
        },
      ])
      if (!generate)
        fireEvent.click(
          await screen.findByText(
            "aiApiVerification:verifyDialog.probes.text-generation",
          ),
        )
      fireEvent.click(
        await screen.findByText("aiApiVerification:verifyDialog.probes.models"),
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "modelList:batchVerify.actions.start",
        }),
      )
      await waitFor(() =>
        expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalled(),
      )
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(
        keyLoadFails ? 0 : generate ? 2 : 1,
      )
      const row = screen.getByTestId(getBatchVerifyRowTestId(SITE_TYPES.APIONE))
      expect(row).toHaveTextContent(
        generate
          ? "modelList:batchVerify.status.pass"
          : "aiApiVerification:verifyDialog.status.unverified",
      )
      if (generate) {
        expect(row).not.toHaveTextContent(
          "aiApiVerification:verifyDialog.probes.models",
        )
      } else {
        expect(row).toHaveTextContent(
          "aiApiVerification:verifyDialog.status.unverified",
        )
      }
      if (generate)
        expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalledWith(
          PRODUCT_ANALYTICS_RESULTS.Success,
          { insights: { itemCount: 1, successCount: 1, failureCount: 0 } },
        )
      else
        expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalledWith(
          PRODUCT_ANALYTICS_RESULTS.Skipped,
        )
      if (generate)
        expect(mockUpsertLatestSummary).toHaveBeenCalledWith(
          expect.objectContaining({
            probes: [
              expect.objectContaining({
                id: API_VERIFICATION_PROBE_IDS.TextGeneration,
              }),
            ],
          }),
        )
      else expect(mockUpsertLatestSummary).not.toHaveBeenCalled()
    },
  )

  it.each([
    [SITE_TYPES.APIONE, 429, 400, false],
    [SITE_TYPES.APIONE, 400, 429, true],
    [SITE_TYPES.APIONE, 429, 200, false],
    [SITE_TYPES.NEW_API, 429, 400, true],
    [MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE, 429, 400, true],
  ] as const)(
    "offers 429 retry for model failures on %s (catalog %i, generation %i, retry %s)",
    async (source, catalog, generation, retry) => {
      const isProfile = source === MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE
      const owner = { ...account, siteType: source }
      if (!isProfile) {
        const key =
          source === SITE_TYPES.APIONE
            ? buildApioneRuntimeKey(owner)
            : buildNewApiRuntimeKey(owner, buildNewApiToken())
        mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([key])
        mockResolveDisplayAccountRuntimeKeySecret.mockResolvedValue(key)
      }
      mockRunApiVerificationProbe.mockImplementation(async ({ probeId }) => {
        const code =
          probeId === API_VERIFICATION_PROBE_IDS.Models ? catalog : generation
        return {
          id: probeId,
          status: code === 200 ? "pass" : "fail",
          latencyMs: 1,
          summary: `${probeId} HTTP ${code}`,
          output: { inferredHttpStatus: code },
        }
      })
      await renderDialog([
        {
          key: source,
          modelId: "deepseek-v4-flash",
          enableGroups: null,
          source: isProfile
            ? createProfileSource(buildApiCredentialProfile())
            : createAccountSource(owner),
        },
      ])
      fireEvent.click(
        await screen.findByText("aiApiVerification:verifyDialog.probes.models"),
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "modelList:batchVerify.actions.start",
        }),
      )
      await waitFor(() =>
        expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalled(),
      )
      if (
        !screen.getByText("modelList:batchVerify.details").closest("details")
          ?.open
      )
        fireEvent.click(screen.getByText("modelList:batchVerify.details"))
      expect(await screen.findByText(`models HTTP ${catalog}`)).toBeVisible()
      const rate = screen.queryByRole("button", {
        name: /modelList:tools.rate/,
      })
      const failed = screen.queryByRole("button", {
        name: "modelList:tools.retry deepseek-v4-flash",
      })
      if (retry) expect(rate).toBeEnabled()
      else expect(rate).not.toBeInTheDocument()
      if (generation === 200) {
        expect(failed).not.toBeInTheDocument()
        expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2)
        return
      }
      expect(failed).toBeEnabled()
      fireEvent.click(
        screen.getByRole("button", {
          name: retry
            ? /modelList:tools.rate/
            : "modelList:tools.retry deepseek-v4-flash",
        }),
      )
      await waitFor(() =>
        expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalledTimes(
          2,
        ),
      )
      expect(
        mockRunApiVerificationProbe.mock.calls.map(([args]) => args.probeId),
      ).toEqual(["models", "text-generation", "models", "text-generation"])
    },
  )

  it.each(["inventory", "generation"])(
    "reports APIONE setup failure against generation with %s selected first",
    async (first) => {
      mockFetchDisplayAccountRuntimeKeys.mockRejectedValue(
        new Error("Key load failed"),
      )
      await renderDialog([
        {
          key: SITE_TYPES.APIONE,
          modelId: "deepseek-v4-flash",
          enableGroups: null,
          source: {
            kind: MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
            account: { ...account, siteType: SITE_TYPES.APIONE },
          },
        },
      ])
      const generation = await screen.findByText(
        "aiApiVerification:verifyDialog.probes.text-generation",
      )
      if (first === "inventory") fireEvent.click(generation)
      fireEvent.click(
        screen.getByText("aiApiVerification:verifyDialog.probes.models"),
      )
      if (first === "inventory") fireEvent.click(generation)
      fireEvent.click(
        screen.getByRole("button", {
          name: "modelList:batchVerify.actions.start",
        }),
      )
      await waitFor(() =>
        expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalled(),
      )
      expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
      const row = screen.getByTestId(getBatchVerifyRowTestId(SITE_TYPES.APIONE))
      expect(row).toHaveTextContent("Key load failed")
      expect(row).toHaveTextContent("modelList:batchVerify.status.fail")
      expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        expect.objectContaining({
          insights: { itemCount: 1, successCount: 0, failureCount: 1 },
        }),
      )
      expect(mockUpsertLatestSummary).toHaveBeenCalledWith(
        expect.objectContaining({
          probes: [
            expect.objectContaining({
              id: API_VERIFICATION_PROBE_IDS.TextGeneration,
              status: API_VERIFICATION_PROBE_STATUSES.Fail,
            }),
          ],
        }),
      )
    },
  )

  it("runs the selected probe set for each model and persists combined results", async () => {
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValueOnce({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })
    mockRunApiVerificationProbe
      .mockResolvedValueOnce({
        id: "text-generation",
        status: "pass",
        latencyMs: 12,
        summary: "Text generation succeeded",
      })
      .mockResolvedValueOnce({
        id: "tool-calling",
        status: "pass",
        latencyMs: 18,
        summary: "Tool calling succeeded",
      })

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByText(
        "aiApiVerification:verifyDialog.probes.tool-calling",
      ),
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2)
    })
    expect(mockRunApiVerificationProbe).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ probeId: "text-generation" }),
    )
    expect(mockRunApiVerificationProbe).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ probeId: "tool-calling" }),
    )
    expect(mockUpsertLatestSummary).toHaveBeenCalledTimes(1)
    expect(atIndex(mockUpsertLatestSummary.mock.calls, 0)[0].probes).toEqual([
      expect.objectContaining({ id: "text-generation", status: "pass" }),
      expect.objectContaining({ id: "tool-calling", status: "pass" }),
    ])
  })

  it("writes one storage batch per flush window instead of once per model", async () => {
    const modelCount = MODEL_LIST_BATCH_VERIFY_PERSIST_FLUSH_SIZE + 1
    mockNewApiInventory.mockResolvedValue([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValue({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })
    mockRunApiVerificationProbe.mockResolvedValue({
      id: "models",
      status: "pass",
      latencyMs: 5,
      summary: "Available",
    })

    await renderDialog(
      Array.from({ length: modelCount }, (_, index) => ({
        key: `account:acc-1:model:bulk-${index}`,
        modelId: `bulk-${index}`,
        enableGroups: ["default"],
        source: { kind: "account", account },
      })),
    )

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockUpsertLatestSummary).toHaveBeenCalledTimes(modelCount)
    })

    // One write per full flush window plus the trailing partial batch, instead of
    // one whole-store rewrite per model.
    expect(
      mockUpsertLatestSummaries.mock.calls.map(([batch]) => batch.length),
    ).toEqual([MODEL_LIST_BATCH_VERIFY_PERSIST_FLUSH_SIZE, 1])
  })

  it("stops before the next probe and skips persisting partial model results", async () => {
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValueOnce({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })

    let resolveProbe: (result: any) => void = () => {}
    mockRunApiVerificationProbe.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveProbe = resolve
      }),
    )

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByText(
        "aiApiVerification:verifyDialog.probes.tool-calling",
      ),
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    const stopButton = await screen.findByRole("button", {
      name: "modelList:batchVerify.actions.stop",
    })
    await waitFor(() => {
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(1)
    })

    fireEvent.click(stopButton)
    resolveProbe({
      id: "text-generation",
      status: "pass",
      latencyMs: 10,
      summary: "Finished before stop",
    })

    expect(
      await screen.findByText("modelList:batchVerify.messages.stopped"),
    ).toBeInTheDocument()
    expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(1)
    expect(mockUpsertLatestSummary).not.toHaveBeenCalled()
    testI18n.addResourceBundle(
      "zh-CN",
      "modelList",
      (await import("~/locales/zh-CN/modelList.json")).default,
    )
    try {
      await act(async () => {
        await testI18n.changeLanguage("zh-CN")
      })
      expect(
        screen.getByText(testI18n.t("modelList:batchVerify.messages.stopped")),
      ).toBeVisible()
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(1)
      expect(mockUpsertLatestSummary).not.toHaveBeenCalled()
    } finally {
      await act(async () => {
        await testI18n.changeLanguage("en")
      })
      testI18n.removeResourceBundle("zh-CN", "modelList")
    }
  })

  it.each([0, 1])(
    "reports cancellation on unmount after %i completed rows",
    async (completed) => {
      const source = {
        kind: "profile",
        profile: {
          id: "sample",
          name: "Sample",
          apiType: API_TYPES.OPENAI,
          baseUrl: "https://example.invalid",
          apiKey: "synthetic",
        },
      }
      const items = ["first", "second"].map((modelId) => ({
        source,
        modelId,
        key: modelId,
        enableGroups: null,
      }))
      if (completed)
        mockRunApiVerificationProbe.mockResolvedValueOnce({
          id: "text-generation",
          status: "pass",
          latencyMs: 1,
          summary: "Pass",
        })
      mockRunApiVerificationProbe.mockImplementation(
        ({ abortSignal }) =>
          new Promise((_, reject) => {
            abortSignal.addEventListener(
              "abort",
              () => reject(abortSignal.reason),
              { once: true },
            )
          }),
      )
      const { unmount } = await renderDialog(items)
      fireEvent.click(
        await screen.findByRole("button", {
          name: "modelList:batchVerify.actions.start",
        }),
      )
      await waitFor(() =>
        expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(2),
      )
      if (completed)
        await screen.findByText("modelList:batchVerify.status.pass")
      unmount()
      await waitFor(() =>
        expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalledWith(
          PRODUCT_ANALYTICS_RESULTS.Cancelled,
        ),
      )
      expect(mockUpsertLatestSummary).toHaveBeenCalledTimes(completed)
    },
  )

  it("aborts the running probe request when the batch is stopped", async () => {
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValueOnce({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })

    let receivedSignal: AbortSignal | undefined
    mockRunApiVerificationProbe.mockImplementationOnce(
      ({ abortSignal }: { abortSignal?: AbortSignal }) => {
        receivedSignal = abortSignal
        return new Promise((_, reject) => {
          abortSignal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true },
          )
        })
      },
    )

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.StartBatchModelVerify,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListBatchVerifyDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    const stopButton = await screen.findByRole("button", {
      name: "modelList:batchVerify.actions.stop",
    })
    await waitFor(() => {
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(1)
    })

    fireEvent.click(stopButton)
    expect(mockTrackProductAnalyticsActionStarted).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.StopBatchModelVerify,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListBatchVerifyDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })

    await waitFor(() => {
      expect(receivedSignal?.aborted).toBe(true)
    })
    await waitFor(() => {
      expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Cancelled,
      )
    })
    expect(
      await screen.findByText("modelList:batchVerify.messages.stopped"),
    ).toBeInTheDocument()
    expect(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.rerun",
      }),
    ).toBeEnabled()
    expect(mockUpsertLatestSummary).not.toHaveBeenCalled()
  })

  it("aborts token secret resolution when the batch is stopped before probes start", async () => {
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])

    let receivedSignal: AbortSignal | undefined
    mockNewApiSecret.mockImplementationOnce(
      (_account, _token, options?: { abortSignal?: AbortSignal }) => {
        receivedSignal = options?.abortSignal
        if (!receivedSignal) {
          return Promise.reject(new Error("missing abort signal"))
        }

        return new Promise((_resolve, reject) => {
          receivedSignal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true },
          )
        })
      },
    )

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockNewApiSecret).toHaveBeenCalledTimes(1)
    })

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.stop",
      }),
    )

    await waitFor(() => {
      expect(receivedSignal?.aborted).toBe(true)
    })
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    expect(mockUpsertLatestSummary).not.toHaveBeenCalled()
  })

  it("completes batch verification analytics as success when selected probes pass", async () => {
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValueOnce({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "pass",
      latencyMs: 12,
      summary: "Text generation succeeded",
    })

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Success,
        {
          insights: {
            itemCount: 1,
            successCount: 1,
            failureCount: 0,
          },
        },
      )
    })
  })

  it("completes batch verification analytics as failure when a probe fails", async () => {
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValueOnce({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "fail",
      latencyMs: 12,
      summary: "Request failed",
      output: { inferredHttpStatus: 401 },
    })

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth,
          insights: {
            itemCount: 1,
            successCount: 0,
            failureCount: 1,
          },
        },
      )
    })
  })

  it("uses the first known failed probe category for batch analytics", async () => {
    mockProbeDefinitions.mockReturnValue([
      { id: "models", requiresModelId: false },
      { id: "text-generation", requiresModelId: false },
    ])
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValueOnce({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })
    mockRunApiVerificationProbe
      .mockResolvedValueOnce({
        id: "models",
        status: "fail",
        latencyMs: 12,
        summary: "Unknown failure",
      })
      .mockResolvedValueOnce({
        id: "text-generation",
        status: "fail",
        latencyMs: 13,
        summary: "Unauthorized",
        output: { inferredHttpStatus: 401 },
      })

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByLabelText(
        "aiApiVerification:verifyDialog.probes.models",
      ),
    )
    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth,
          insights: {
            itemCount: 1,
            successCount: 0,
            failureCount: 1,
          },
        },
      )
    })
  })

  it("maps structured thrown probe status to an auth batch analytics failure", async () => {
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValueOnce({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })
    mockRunApiVerificationProbe.mockRejectedValueOnce({
      statusCode: 401,
      message: "Unauthorized",
    })

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth,
          insights: {
            itemCount: 1,
            successCount: 0,
            failureCount: 1,
          },
        },
      )
    })
  })

  it("reports an unavailable secret without probing with a masked key", async () => {
    const key = buildNewApiRuntimeKey(
      account,
      buildNewApiToken({ status: 1, key: "", group: "default" }),
    )
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([
      { ...key, capabilities: { ...key.capabilities, verify: false } },
    ])
    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])
    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )
    expect(
      await screen.findByText("modelList:keyDialog.secretUnavailable"),
    ).toBeVisible()
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    expect(mockUpsertLatestSummary).not.toHaveBeenCalled()
  })

  it("completes batch verification analytics as skipped when no compatible runtime key exists", async () => {
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "vip-token",
        key: "masked",
        status: 1,
        group: "vip",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockCompleteStartProductAnalyticsAction).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Skipped,
      )
    })
  })

  it("records probe errors and continues when history persistence fails", async () => {
    const user = userEvent.setup()
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValueOnce({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })
    mockRunApiVerificationProbe.mockRejectedValue(new Error("probe failed"))
    mockUpsertLatestSummary.mockRejectedValueOnce(new Error("storage failed"))

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    const modeSelect = await screen.findByRole("combobox", {
      name: "aiApiVerification:verifyDialog.meta.mode",
    })
    await user.click(modeSelect)
    await user.click(
      await screen.findByRole("option", {
        name: "aiApiVerification:verifyDialog.modes.nonStreaming",
      }),
    )

    await user.click(
      screen.getByLabelText("aiApiVerification:verifyDialog.probes.models"),
    )
    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockUpsertLatestSummary).toHaveBeenCalledWith(
        expect.objectContaining({
          probes: [
            expect.objectContaining({ id: "models", status: "fail" }),
            expect.objectContaining({
              id: "text-generation",
              status: "fail",
              mode: "non-streaming",
            }),
          ],
        }),
      )
    })
    expect(
      atIndex(mockUpsertLatestSummary.mock.calls, 0)[0].probes[0].mode,
    ).toBeUndefined()
    fireEvent.click(screen.getByText("modelList:batchVerify.details"))
    expect(
      await screen.findByText(
        "aiApiVerification:verifyDialog.modes.nonStreaming",
      ),
    ).toBeVisible()
    expect(
      await screen.findByText("modelList:batchVerify.messages.probeSummary"),
    ).toBeInTheDocument()
  })

  it("keeps the failed probe response in the expandable test details", async () => {
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValueOnce({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "fail",
      latencyMs: 22,
      summary: "model not available to token group",
    })

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    const row = await screen.findByTestId(
      getBatchVerifyRowTestId("account:acc-1:model:gpt-4o"),
    )
    await waitFor(() => {
      expect(row).toHaveTextContent("modelList:batchVerify.status.fail")
    })
    expect(row).not.toHaveTextContent("model not available to token group")
    expect(
      screen.getByText("model not available to token group"),
    ).not.toBeVisible()
    fireEvent.click(screen.getByText("modelList:batchVerify.details"))
    expect(screen.getByText("model not available to token group")).toBeVisible()
  })

  it.each([
    ["probe", undefined],
    ["setup", undefined],
    ["probe", 401],
  ] as const)(
    "preserves a translatable persisted fallback after an empty %s error (HTTP %s)",
    async (phase, statusCode) => {
      testI18n.addResourceBundle(
        "en",
        "aiApiVerification",
        (await import("~/locales/en/aiApiVerification.json")).default,
      )
      testI18n.addResourceBundle(
        "zh-CN",
        "aiApiVerification",
        (await import("~/locales/zh-CN/aiApiVerification.json")).default,
      )
      mockNewApiInventory.mockResolvedValue([
        buildNewApiToken({
          key: "masked",
          group: "default",
          model_limits_enabled: false,
        }),
      ])
      mockNewApiSecret.mockResolvedValue(
        buildNewApiToken({
          key: "sk-real",
          group: "default",
          model_limits_enabled: false,
        }),
      )
      const error = Object.assign(new Error(""), { statusCode })
      if (phase === "setup") {
        mockNewApiInventory.mockRejectedValue(error)
      } else {
        mockRunApiVerificationProbe.mockRejectedValue(error)
      }

      try {
        const itemKey = "account:acc-1:model:gpt-4o"
        await renderDialog([
          {
            key: itemKey,
            modelId: "gpt-4o",
            enableGroups: ["default"],
            source: { kind: "account", account },
          },
        ])
        fireEvent.click(
          await screen.findByRole("button", {
            name: "modelList:batchVerify.actions.start",
          }),
        )
        await waitFor(() =>
          expect(mockUpsertLatestSummary).toHaveBeenCalledTimes(1),
        )
        const summaryKey =
          statusCode === 401
            ? "verifyDialog.summaries.unauthorized"
            : "verifyDialog.errors.unexpected"
        expect(mockUpsertLatestSummary).toHaveBeenCalledWith(
          expect.objectContaining({
            probes: [
              expect.objectContaining({
                status: "fail",
                summary: "Unexpected error",
                summaryKey,
              }),
            ],
          }),
        )
        fireEvent.click(screen.getByText("modelList:batchVerify.details"))
        expect(
          screen.getByText(testI18n.t(`aiApiVerification:${summaryKey}`)),
        ).toBeVisible()
        await act(async () => {
          await testI18n.changeLanguage("zh-CN")
        })
        expect(
          screen.getByText(testI18n.t(`aiApiVerification:${summaryKey}`)),
        ).toBeVisible()
        expect(mockNewApiInventory).toHaveBeenCalledTimes(
          phase === "setup" ? 2 : 1,
        )
        expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(
          phase === "probe" ? 1 : 0,
        )
        expect(mockUpsertLatestSummary).toHaveBeenCalledTimes(1)
      } finally {
        await act(async () => {
          await testI18n.changeLanguage("en")
        })
        testI18n.removeResourceBundle("en", "aiApiVerification")
        testI18n.removeResourceBundle("zh-CN", "aiApiVerification")
      }
    },
  )

  it("renders localized failed probe summaries with a local fallback", async () => {
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValueOnce({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "fail",
      latencyMs: 22,
      summary: "",
      summaryKey: "verifyDialog.noCompatibleRuntimeKeyHint",
    })

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    fireEvent.click(screen.getByText("modelList:batchVerify.details"))
    expect(
      await screen.findByText(
        "aiApiVerification:verifyDialog.noCompatibleRuntimeKeyHint",
      ),
    ).toBeVisible()
    expect(
      screen.queryByText("modelList:batchVerify.messages.unexpected"),
    ).not.toBeInTheDocument()
  })

  it("requires at least one selected probe before starting", async () => {
    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByText(
        "aiApiVerification:verifyDialog.probes.text-generation",
      ),
    )

    expect(
      screen.getByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    ).toBeDisabled()
    expect(
      screen.getByText("modelList:batchVerify.probes.noneSelected"),
    ).toBeInTheDocument()
    expect(
      screen.getAllByText("modelList:batchVerify.probes.noneSelected"),
    ).toHaveLength(1)
  })

  it("defaults to all models selected and only runs checked models", async () => {
    mockNewApiInventory.mockResolvedValue([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValue({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "pass",
      latencyMs: 12,
      summary: "Selected model ok",
    })

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
      {
        key: "account:acc-1:model:gpt-4o-mini",
        modelId: "gpt-4o-mini",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    expect(
      await screen.findByTestId(
        getBatchVerifyModelCheckboxTestId("account:acc-1:model:gpt-4o"),
      ),
    ).toBeChecked()
    expect(
      screen.getByTestId(
        getBatchVerifyModelCheckboxTestId("account:acc-1:model:gpt-4o-mini"),
      ),
    ).toBeChecked()

    fireEvent.click(
      screen.getByTestId(
        getBatchVerifyModelCheckboxTestId("account:acc-1:model:gpt-4o"),
      ),
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(1)
    })
    expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
      expect.objectContaining({
        modelId: "gpt-4o-mini",
        probeId: "text-generation",
      }),
    )
    expect(
      await screen.findByText("modelList:batchVerify.messages.notSelected"),
    ).toBeInTheDocument()
    testI18n.addResourceBundle(
      "zh-CN",
      "modelList",
      (await import("~/locales/zh-CN/modelList.json")).default,
    )
    try {
      await act(async () => {
        await testI18n.changeLanguage("zh-CN")
      })
      expect(
        screen.getByText(
          testI18n.t("modelList:batchVerify.messages.notSelected"),
        ),
      ).toBeVisible()
      expect(
        screen.getByText(
          testI18n.t("modelList:batchVerify.messages.probeSummary", {
            count: 1,
            pass: 1,
            fail: 0,
            unsupported: 0,
          }),
        ),
      ).toBeVisible()
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(1)
      expect(mockUpsertLatestSummary).toHaveBeenCalledTimes(1)
    } finally {
      await act(async () => {
        await testI18n.changeLanguage("en")
      })
      testI18n.removeResourceBundle("zh-CN", "modelList")
    }
  })

  it("requires at least one selected model before starting", async () => {
    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.modelSelection.clearAll",
      }),
    )

    expect(mockTrackProductAnalyticsActionStarted).toHaveBeenNthCalledWith(1, {
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.ToggleBatchModelSelection,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListBatchVerifyDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(
      screen.getByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    ).toBeDisabled()
    expect(
      screen.getByText("modelList:batchVerify.modelSelection.noneSelected"),
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "modelList:batchVerify.modelSelection.selectAll",
      }),
    )
    expect(mockTrackProductAnalyticsActionStarted).toHaveBeenNthCalledWith(2, {
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.ToggleBatchModelSelection,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListBatchVerifyDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(mockTrackProductAnalyticsActionStarted).toHaveBeenCalledTimes(2)
    expect(
      screen.getByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    ).toBeEnabled()
  })

  it("marks unsupported-only probe results as skipped", async () => {
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValueOnce({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "unsupported",
      latencyMs: 0,
      summary: "Not supported",
    })

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockUpsertLatestSummary).toHaveBeenCalledWith(
        expect.objectContaining({
          probes: [
            expect.objectContaining({
              id: "text-generation",
              status: "unsupported",
            }),
          ],
        }),
      )
    })
    expect(
      await screen.findByText("modelList:batchVerify.status.skipped"),
    ).toBeInTheDocument()
  })

  it("explains an exact unreadable match without sending a probe or using a different key", async () => {
    const site = { ...account, siteType: SITE_TYPES.QULINK }
    const [first, second] = ["free:1", "free:2"].map((resourceId) =>
      buildAccountKeyResourceRuntimeKey(site, {
        ref: {
          accountId: site.id,
          siteType: site.siteType,
          scopeKey: "account",
          resourceId,
        },
        status: "active",
        secret: "",
        label: resourceId,
        secretAvailable: resourceId === "free:2",
      }),
    )
    mockFetchDisplayAccountRuntimeKeys.mockResolvedValueOnce([first, second])
    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account: site },
        sourceIdentity: {
          kind: "account-runtime-key",
          id: first!.id,
          runtimeKeyId: first!.id,
          runtimeKeyName: first!.label,
        },
      },
    ])
    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )
    expect(
      await screen.findByText("modelList:keyDialog.secretUnavailable"),
    ).toBeVisible()
    expect(mockResolveDisplayAccountRuntimeKeySecret).not.toHaveBeenCalled()
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
  })

  it("skips an account model when no compatible runtime key exists", async () => {
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "vip-token",
        key: "masked",
        status: 1,
        group: "vip",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    expect(
      await screen.findByText(
        "modelList:batchVerify.messages.noCompatibleRuntimeKey",
      ),
    ).toBeInTheDocument()
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    expect(mockUpsertLatestSummary).not.toHaveBeenCalled()
  })

  it("skips a model when selected probes do not apply", async () => {
    mockProbeDefinitions.mockReturnValue([
      { id: "models", requiresModelId: false },
    ])
    mockNewApiInventory.mockResolvedValueOnce([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValueOnce({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    expect(
      await screen.findByText(
        "modelList:batchVerify.messages.noApplicableProbes",
      ),
    ).toBeInTheDocument()
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    expect(mockUpsertLatestSummary).not.toHaveBeenCalled()
  })

  it("persists setup failures with a probe id from the resolved API definitions", async () => {
    mockProbeDefinitions.mockReturnValue([
      { id: "models", requiresModelId: false },
    ])
    mockNewApiInventory.mockRejectedValue(new Error("temporary token failure"))
    mockUpsertLatestSummary.mockRejectedValueOnce(new Error("storage failed"))

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByRole("combobox", {
        name: "modelList:batchVerify.apiType.label",
      }),
    )
    fireEvent.click(
      await screen.findByRole("option", {
        name: "aiApiVerification:verifyDialog.apiTypes.openai",
      }),
    )
    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockUpsertLatestSummary).toHaveBeenCalledWith(
        expect.objectContaining({
          probes: [expect.objectContaining({ id: "models", status: "fail" })],
        }),
      )
    })
    expect(
      atIndex(mockUpsertLatestSummary.mock.calls, 0)[0].probes[0].mode,
    ).toBeUndefined()
  })

  it("uses text generation for setup failures when no probe definition is available", async () => {
    mockProbeDefinitions.mockReturnValue([])
    mockNewApiInventory.mockRejectedValue(new Error("temporary token failure"))

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockUpsertLatestSummary).toHaveBeenCalledWith(
        expect.objectContaining({
          probes: [
            expect.objectContaining({
              id: "text-generation",
              status: "fail",
              mode: "streaming",
            }),
          ],
        }),
      )
    })
  })

  it.each([
    ["before", 1],
    ["after", 1],
    ["before", 2],
    ["after", 2],
  ] as const)(
    "bounds inventory reads when preflight fails %s start at concurrency %i",
    async (order, concurrency) => {
      let reject!: (reason: Error) => void
      mockNewApiInventory
        .mockReturnValueOnce(
          new Promise((_, fail) => {
            reject = fail
          }),
        )
        .mockRejectedValue(new Error("offline"))
      await renderDialog(
        Array.from({ length: 10 }, (_, i) => ({
          key: String(i),
          modelId: "gpt-" + i,
          enableGroups: ["default"],
          source: { kind: "account", account },
        })),
      )
      await waitFor(() => expect(mockNewApiInventory).toHaveBeenCalledTimes(1))
      if (order === "before") {
        reject(new Error("offline"))
        await screen.findAllByText("modelList:tools.unknown")
      }
      fireEvent.click(
        screen.getByRole("button", { name: "modelList:tools.concurrent 2" }),
      )
      fireEvent.click(screen.getByRole("button", { name: String(concurrency) }))
      fireEvent.click(
        screen.getByRole("button", {
          name: "modelList:batchVerify.actions.start",
        }),
      )
      if (order === "after") reject(new Error("offline"))
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.rerun",
      })
      expect(mockNewApiInventory).toHaveBeenCalledTimes(2)
      expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    },
  )

  it.each(["cancel", "unchecked", "start"])(
    "defers service credentials until selected execution: %s",
    async (action) => {
      mockFetchDisplayAccountRuntimeKeys.mockResolvedValue([])
      const { unmount } = await renderDialog(
        [SITE_TYPES.SHAREDCHAT, SITE_TYPES.NEW_API].map((siteType, i) => ({
          key: String(i),
          modelId: "gpt-" + i,
          enableGroups: null,
          source: {
            kind: "account",
            account: { ...account, id: String(i), siteType },
          },
        })),
      )
      await waitFor(() =>
        expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledWith(
          expect.objectContaining({ id: "1" }),
        ),
      )
      const serviceReads = () =>
        mockFetchDisplayAccountRuntimeKeys.mock.calls.filter(
          ([a]) => a.id === "0",
        ).length
      expect(serviceReads()).toBe(0)
      if (action === "cancel") {
        unmount()
        expect(serviceReads()).toBe(0)
        return
      }
      if (action === "unchecked")
        fireEvent.click(
          screen.getByTestId(getBatchVerifyModelCheckboxTestId("0")),
        )
      fireEvent.click(
        screen.getByRole("button", {
          name: "modelList:batchVerify.actions.start",
        }),
      )
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.rerun",
      })
      expect(serviceReads()).toBe(action === "start" ? 1 : 0)
      expect(mockFetchDisplayAccountRuntimeKeys).toHaveBeenCalledTimes(
        action === "start" ? 2 : 1,
      )
    },
  )

  it("offers key recovery only for rows with a card action", async () => {
    mockNewApiInventory.mockResolvedValue([])
    const manage = vi.fn()
    const rows = ["disabled", "enabled"].map((key) => ({
      key,
      modelId: key,
      enableGroups: null,
      source: createAccountSource(account),
      keyRecovery:
        key === "enabled"
          ? { groups: { supportedGroups: ["vip"] } }
          : undefined,
    }))
    render(
      <BatchVerifyModelsDialog
        isOpen
        onClose={vi.fn()}
        onManageKey={manage}
        items={rows}
      />,
    )
    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:actions.openSelectedAccountKeys",
      }),
    )
    expect(manage).toHaveBeenCalledWith(rows[1])
  })

  it("shows both offer groups and counts checked rows hidden by search", async () => {
    mockNewApiInventory.mockResolvedValue([])
    await renderDialog(
      ["vip", "default"].map((group) => ({
        key: group,
        modelId: "shared",
        comparisonGroup: group,
        enableGroups: [group],
        source: { kind: "account", account },
      })),
    )
    expect(await screen.findByText("modelList:tools.scope")).toBeVisible()
    expect(screen.getByText("vip")).toBeVisible()
    expect(screen.getByText("default")).toBeVisible()
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "zzz" },
    })
    expect(screen.getByText("modelList:tools.hidden")).toBeVisible()
  })

  it.each(["before", "after"] as const)(
    "recovers or stops consistently when rejection comes %s start",
    async (order) => {
      for (const result of ["pass", "empty", "stop"]) {
        mockNewApiInventory.mockReset()
        mockRunApiVerificationProbe.mockReset()
        let reject!: (error: Error) => void
        let release!: () => void
        const pending = new Promise<void>((resolve) => {
          release = resolve
        })
        const key = buildNewApiToken({ id: 1, group: "default", status: 1 })
        mockNewApiInventory
          .mockReturnValueOnce(
            new Promise((_, fail) => {
              reject = fail
            }),
          )
          .mockImplementation(async () => {
            await pending
            return result === "empty" ? [] : [key]
          })
        mockNewApiSecret.mockResolvedValue(key)
        mockRunApiVerificationProbe.mockResolvedValue({
          id: "text-generation",
          status: "pass",
          latencyMs: 5,
          summary: "OK",
        })
        const { unmount } = await renderDialog([
          {
            key: "target",
            modelId: "gpt-4o",
            enableGroups: ["default"],
            source: { kind: "account", account },
          },
        ])
        await waitFor(() =>
          expect(mockNewApiInventory).toHaveBeenCalledTimes(1),
        )
        if (order === "before") {
          reject(new Error("offline"))
          await screen.findByText("modelList:tools.unknown")
        }
        fireEvent.click(
          await screen.findByRole("button", {
            name: "modelList:batchVerify.actions.start",
          }),
        )
        if (result === "stop")
          fireEvent.click(
            await screen.findByRole("button", {
              name: "modelList:batchVerify.actions.stop",
            }),
          )
        if (order === "after") reject(new Error("offline"))
        release()
        await screen.findByRole("button", {
          name: "modelList:batchVerify.actions.rerun",
        })
        expect(mockNewApiInventory).toHaveBeenCalledTimes(
          result === "stop" && order === "after" ? 1 : 2,
        )
        expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(
          result === "pass" ? 1 : 0,
        )
        expect(
          screen.getByTestId(getBatchVerifyRowTestId("target")),
        ).toHaveTextContent(
          result === "stop"
            ? "modelList:tools.stopped"
            : "modelList:batchVerify.status." +
                (result === "pass" ? "pass" : "skipped"),
        )
        unmount()
      }
    },
  )

  it("refetches runtime keys after a failed run when rerunning the batch", async () => {
    mockNewApiInventory
      .mockRejectedValueOnce(new Error("preflight failed"))
      .mockRejectedValueOnce(new Error("temporary token failure"))
      .mockResolvedValueOnce([
        {
          id: 1,
          name: "default-token",
          key: "masked",
          status: 1,
          group: "default",
          model_limits_enabled: false,
          model_limits: "",
          models: "",
        },
      ])
    mockNewApiSecret.mockResolvedValueOnce({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: "text-generation",
      status: "pass",
      latencyMs: 10,
      summary: "Recovered",
    })

    await renderDialog([
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ])

    expect(await screen.findByText("modelList:tools.unknown")).toBeVisible()
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockNewApiInventory).toHaveBeenCalledTimes(2)
    })

    const rerunButton = await screen.findByRole("button", {
      name: "modelList:batchVerify.actions.rerun",
    })
    await waitFor(() => {
      expect(rerunButton).toBeEnabled()
    })
    fireEvent.click(rerunButton)

    await waitFor(() => {
      expect(mockNewApiInventory).toHaveBeenCalledTimes(3)
    })
    await waitFor(() => {
      expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
        expect.objectContaining({
          apiKey: "sk-real",
          modelId: "gpt-4o",
          probeId: "text-generation",
        }),
      )
    })
  })

  it("does not reset an active batch when the item snapshot changes", async () => {
    mockNewApiInventory.mockResolvedValue([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValue({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })

    let resolveProbe: (result: any) => void = () => {}
    mockRunApiVerificationProbe.mockReturnValue(
      new Promise((resolve) => {
        resolveProbe = resolve
      }),
    )

    const initialItems: any[] = [
      {
        key: "account:acc-1:model:gpt-4o",
        modelId: "gpt-4o",
        enableGroups: ["default"],
        source: { kind: "account", account },
      },
    ]
    const { rerender } = render(
      <BatchVerifyModelsDialog
        isOpen={true}
        onClose={() => {}}
        items={initialItems}
      />,
    )

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    await screen.findByRole("button", {
      name: "modelList:batchVerify.actions.stop",
    })
    rerender(
      <BatchVerifyModelsDialog
        isOpen={true}
        onClose={() => {}}
        items={[
          ...initialItems,
          {
            key: "account:acc-1:model:gpt-4o-mini",
            modelId: "gpt-4o-mini",
            enableGroups: ["default"],
            source: { kind: "account", account },
          },
        ]}
      />,
    )

    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: "modelList:batchVerify.actions.stop",
        }),
      ).toBeInTheDocument()
    })

    resolveProbe({
      id: "text-generation",
      status: "pass",
      latencyMs: 10,
      summary: "Finished before stop",
    })

    expect(
      await screen.findByTestId(
        getBatchVerifyModelCheckboxTestId("account:acc-1:model:gpt-4o-mini"),
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    ).toBeEnabled()
  })

  it("marks queued models as stopped when the running batch is stopped", async () => {
    mockNewApiInventory.mockResolvedValue([
      {
        id: 1,
        name: "default-token",
        key: "masked",
        status: 1,
        group: "default",
        model_limits_enabled: false,
        model_limits: "",
        models: "",
      },
    ])
    mockNewApiSecret.mockResolvedValue({
      id: 1,
      name: "default-token",
      key: "sk-real",
      status: 1,
      group: "default",
      model_limits_enabled: false,
      model_limits: "",
      models: "",
    })

    let resolveProbe: (result: any) => void = () => {}
    const blockedProbe = new Promise((resolve) => {
      resolveProbe = resolve
    })
    mockRunApiVerificationProbe.mockReturnValue(blockedProbe)

    await renderDialog(
      Array.from(
        { length: MODEL_LIST_BATCH_VERIFY_CONCURRENCY + 1 },
        (_, index) => ({
          key: `account:acc-1:model:gpt-4o-${index}`,
          modelId: `gpt-4o-${index}`,
          enableGroups: ["default"],
          source: { kind: "account", account },
        }),
      ),
    )

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.start",
      }),
    )

    const stopButton = await screen.findByRole("button", {
      name: "modelList:batchVerify.actions.stop",
    })
    await waitFor(() => {
      expect(mockRunApiVerificationProbe).toHaveBeenCalledTimes(
        MODEL_LIST_BATCH_VERIFY_CONCURRENCY,
      )
    })

    fireEvent.click(stopButton)
    resolveProbe({
      id: "text-generation",
      status: "pass",
      latencyMs: 10,
      summary: "Finished before stop",
    })

    expect(
      (await screen.findAllByText("modelList:batchVerify.messages.stopped"))
        .length,
    ).toBeGreaterThan(0)
  })

  it.each(["none", "probe", "setup"])(
    "keeps the profile protocol independent of the row's resolved vendor and redacts thrown header values (failure=%s)",
    async (failure) => {
      if (failure === "probe")
        mockRunApiVerificationProbe.mockRejectedValueOnce(
          new Error("Upstream rejected header-sensitive-value"),
        )
      else
        mockRunApiVerificationProbe.mockResolvedValueOnce({
          id: "text-generation",
          status: "pass",
          latencyMs: 8,
          summary: "Profile model ok",
        })

      await renderDialog([
        {
          key: "profile:profile-1:model:gpt-4o",
          modelId: "gpt-4o",
          enableGroups: [],
          resolvedVendor: {
            state: "resolved",
            kind: "known",
            key: "known:openai",
            knownId: "openai",
            label: "OpenAI",
            source: "curated-rule",
          },
          source: {
            kind: "profile",
            profile: {
              id: "profile-1",
              name: "Profile One",
              baseUrl: "https://anthropic.example.com",
              apiKey: "profile-secret",
              apiType: API_TYPES.ANTHROPIC,
              requestHeaders: { "x-client": "header-sensitive-value" },
            },
          },
        },
      ])

      const row = await screen.findByTestId(
        getBatchVerifyRowTestId("profile:profile-1:model:gpt-4o"),
      )
      const sourceLabel = row.querySelector(
        '[title="https://anthropic.example.com"]',
      )
      expect(sourceLabel).toHaveTextContent(
        "modelList:sourceLabels.profileBadge",
      )
      expect(sourceLabel).toHaveAttribute(
        "title",
        "https://anthropic.example.com",
      )

      if (failure === "setup") {
        mockProbeDefinitions.mockImplementationOnce(() => {
          throw new Error("Setup rejected header-sensitive-value")
        })
      }
      fireEvent.click(
        await screen.findByRole("button", {
          name: "modelList:batchVerify.actions.start",
        }),
      )

      if (failure !== "setup") {
        await waitFor(() => {
          expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
            expect.objectContaining({
              baseUrl: "https://anthropic.example.com",
              apiKey: "profile-secret",
              apiType: API_TYPES.ANTHROPIC,
              requestHeaders: { "x-client": "header-sensitive-value" },
              modelId: "gpt-4o",
              probeId: "text-generation",
              abortSignal: expect.any(AbortSignal),
            }),
          )
        })
      } else expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
      expect(mockNewApiInventory).not.toHaveBeenCalled()
      await waitFor(() => {
        expect(mockUpsertLatestSummary).toHaveBeenCalledWith(
          expect.objectContaining({
            target: {
              kind: "profile-model",
              profileId: "profile-1",
              modelId: "gpt-4o",
            },
          }),
        )
      })
      if (failure !== "none") {
        const summary = mockUpsertLatestSummary.mock.calls[0]![0]
        expect(JSON.stringify(summary)).not.toContain("header-sensitive-value")
        expect(JSON.stringify(summary)).toContain("[REDACTED]")
      }
    },
  )

  it("renders a provider-catalog source label from the source identity", async () => {
    const itemKey = "account:acc-1:provider-catalog:model:example-model"
    await renderDialog([
      {
        key: itemKey,
        modelId: "example-model",
        enableGroups: [],
        source: { kind: "account", account },
        sourceIdentity: {
          kind: "provider-catalog",
          id: "provider-catalog:example-public",
          provider: SITE_TYPES.OPENROUTER,
          providerName: "Example Provider",
        },
      },
    ])

    expect(
      await screen.findByTestId(getBatchVerifyRowTestId(itemKey)),
    ).toHaveTextContent("modelList:sourceLabels.providerCatalogBadge")
  })

  it("renders a personalized-catalog source label from the saved account", async () => {
    const itemKey = "account:acc-1:personalized-catalog:model:example-model"
    await renderDialog([
      {
        key: itemKey,
        modelId: "example-model",
        enableGroups: [],
        source: { kind: "account", account },
        sourceIdentity: {
          kind: "personalized-catalog",
          id: "personalized-catalog:acc-1",
          accountId: "acc-1",
        },
      },
    ])

    expect(
      await screen.findByTestId(getBatchVerifyRowTestId(itemKey)),
    ).toHaveTextContent("modelList:sourceLabels.personalizedCatalogBadge")
  })
})
