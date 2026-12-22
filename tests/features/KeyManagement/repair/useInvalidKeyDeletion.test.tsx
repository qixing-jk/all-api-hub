import { act, renderHook, waitFor } from "@testing-library/react"
import type { TFunction } from "i18next"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getInvalidResourceKey } from "~/features/KeyManagement/repair/repairMissingKeysDialogHelpers"
import { useInvalidKeyDeletion } from "~/features/KeyManagement/repair/useInvalidKeyDeletion"
import toast from "~/lib/notify"
import enKeyManagement from "~/locales/en/keyManagement.json"
import zhKeyManagement from "~/locales/zh-CN/keyManagement.json"
import {
  AccountKeyRepairMessageTypes,
  sendAccountKeyRepairMessage,
} from "~/services/accounts/accountKeyAutoProvisioning/messaging"
import type {
  AccountKeyRepairInvalidResource,
  AccountKeyRepairProgress,
} from "~/types/accountKeyAutoProvisioning"
import {
  ACCOUNT_KEY_REPAIR_JOB_STATES,
  ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES,
  ACCOUNT_KEY_REPAIR_OUTCOMES,
  ACCOUNT_KEY_REPAIR_PROGRESS_SCHEMA_VERSION,
} from "~/types/accountKeyAutoProvisioning"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { createResourceTestI18n, testI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

vi.mock("~/lib/notify", () => ({
  default: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}))

vi.mock("~/services/accounts/accountKeyAutoProvisioning/messaging", () => ({
  AccountKeyRepairMessageTypes: {
    Start: "accountKeyRepair:start",
    GetProgress: "accountKeyRepair:getProgress",
    DeleteInvalidResources: "accountKeyRepair:deleteInvalidResources",
  },
  sendAccountKeyRepairMessage: vi.fn(),
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  trackProductAnalyticsActionCompleted: vi.fn(),
  trackProductAnalyticsActionStarted: vi.fn(),
}))

const sendAccountKeyRepairMessageMock = vi.mocked(sendAccountKeyRepairMessage)

function createInvalidResource(
  resourceId: string,
  overrides: Partial<AccountKeyRepairInvalidResource> = {},
): AccountKeyRepairInvalidResource {
  return {
    accountId: "account-1",
    accountName: "Account 1",
    siteType: SITE_TYPES.NEW_API,
    siteUrlOrigin: "https://one.example.invalid",
    ref: {
      accountId: "account-1",
      siteType: SITE_TYPES.NEW_API,
      scopeKey: "account",
      resourceId,
    },
    displayLabel: `Key ${resourceId}`,
    reason: "orphaned-placement",
    ...overrides,
  }
}

function createProgress(
  invalidResources: AccountKeyRepairInvalidResource[],
): AccountKeyRepairProgress {
  return {
    schemaVersion: ACCOUNT_KEY_REPAIR_PROGRESS_SCHEMA_VERSION,
    jobId: "job-1",
    state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    totals: {
      enabledAccounts: 1,
      eligibleAccounts: 1,
      processedAccounts: 1,
    },
    summary: {
      complete: 1,
      partial: 0,
      blocked: 0,
      skipped: 0,
      failed: 0,
      requirements: 0,
      coveredRequirements: 0,
      createdRequirements: 0,
      blockedRequirements: 0,
      rejectedRequirements: 0,
      uncertainRequirements: 0,
      invalidResources: invalidResources.length,
      renameApplied: 0,
      renameRejected: 0,
      renameUncertain: 0,
      deleteApplied: 0,
      deleteRejected: 0,
      deleteUncertain: 0,
    },
    results: [
      {
        accountId: "account-1",
        accountName: "Account 1",
        siteType: SITE_TYPES.NEW_API,
        siteUrlOrigin: "https://one.example.invalid",
        outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Covered,
        requirementResults: [],
        createdRefs: [],
        invalidResources,
        renameResults: [],
        finishedAt: 1,
      },
    ],
  }
}

const languageI18n = await createResourceTestI18n({
  en: { keyManagement: enKeyManagement },
  "zh-CN": { keyManagement: zhKeyManagement },
})

describe("useInvalidKeyDeletion", () => {
  const appliedResource = createInvalidResource("applied")
  const rejectedResource = createInvalidResource("rejected")
  const uncertainResource = createInvalidResource("uncertain")

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("retranslates uncertain deletion counts without replaying deletion or dropping selection", async () => {
    sendAccountKeyRepairMessageMock.mockResolvedValue({
      success: true,
      data: {
        results: [
          {
            resource: uncertainResource,
            outcome: ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Uncertain,
            failure: { code: "mutation_state_uncertain" },
            finishedAt: 1,
          },
        ],
      },
    })
    const options = {
      jobId: "job-1",
      invalidResources: [uncertainResource],
      setProgress: vi.fn(),
    }
    const { result, rerender } = renderHook(
      ({ t }: { t: TFunction }) => useInvalidKeyDeletion({ ...options, t }),
      { initialProps: { t: languageI18n.getFixedT("en") } },
    )
    act(() =>
      result.current.setSelectedInvalidResourceKeys(
        new Set([getInvalidResourceKey(uncertainResource)]),
      ),
    )
    await act(async () => result.current.handleDeleteInvalidResources())
    rerender({ t: languageI18n.getFixedT("zh-CN") })
    expect(result.current.deleteResultMessage).toBe(
      languageI18n.getFixedT("zh-CN")(
        "keyManagement:repairMissingKeys.invalidKeys.deleteNeedsAttention",
        { applied: 0, rejected: 0, uncertain: 1 },
      ),
    )
    expect(result.current.selectedInvalidResources).toEqual([uncertainResource])
    expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledTimes(1)
  })

  it("removes only applied rows without replaying authoritative counters", async () => {
    sendAccountKeyRepairMessageMock.mockResolvedValue({
      success: true,
      data: {
        results: [
          {
            resource: appliedResource,
            outcome: ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Applied,
            finishedAt: 1,
          },
          {
            resource: rejectedResource,
            outcome: ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Rejected,
            failure: { code: "unexpected", message: "Delete rejected" },
            finishedAt: 1,
          },
          {
            resource: uncertainResource,
            outcome: ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Uncertain,
            failure: { code: "mutation_state_uncertain" },
            finishedAt: 1,
          },
        ],
      },
    })
    let progress = createProgress([
      appliedResource,
      rejectedResource,
      uncertainResource,
    ])
    const setProgress = vi.fn((updater) => {
      progress = typeof updater === "function" ? updater(progress) : updater
    })

    const { result } = renderHook(() =>
      useInvalidKeyDeletion({
        jobId: "job-1",
        invalidResources: [
          appliedResource,
          rejectedResource,
          uncertainResource,
        ],
        setProgress,
        t: testI18n.t,
      }),
    )

    act(() => {
      result.current.setSelectedInvalidResourceKeys(
        new Set(
          [appliedResource, rejectedResource, uncertainResource].map(
            getInvalidResourceKey,
          ),
        ),
      )
    })

    await act(async () => {
      await result.current.handleDeleteInvalidResources()
    })

    expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledWith(
      AccountKeyRepairMessageTypes.DeleteInvalidResources,
      {
        jobId: "job-1",
        resources: [appliedResource, rejectedResource, uncertainResource],
      },
    )
    expect(atIndex(progress.results, 0).invalidResources).toEqual([
      rejectedResource,
      uncertainResource,
    ])
    expect(progress.summary).toMatchObject({
      invalidResources: 2,
      deleteApplied: 0,
      deleteRejected: 0,
      deleteUncertain: 0,
    })
    expect(result.current.selectedInvalidResources).toEqual([
      rejectedResource,
      uncertainResource,
    ])
    expect(result.current.deleteResultMessage).not.toBe("")
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it("skips deletion when no invalid resources are selected", async () => {
    const setProgress = vi.fn()
    const { result } = renderHook(() =>
      useInvalidKeyDeletion({
        jobId: "job-1",
        invalidResources: [appliedResource],
        setProgress,
        t: testI18n.t,
      }),
    )

    await act(async () => {
      await result.current.handleDeleteInvalidResources()
    })

    expect(sendAccountKeyRepairMessageMock).not.toHaveBeenCalled()
    expect(setProgress).not.toHaveBeenCalled()
    expect(result.current.isDeletingInvalidResources).toBe(false)
  })

  it.each(["applied", "uncertain", "failed", "rejected"] as const)(
    "reports the previous job's late %s deletion separately without editing the new result",
    async (mode) => {
      const gate = createDeferred<void>()
      sendAccountKeyRepairMessageMock.mockReturnValueOnce(
        (async () => {
          await gate.promise
          if (mode === "rejected") throw new Error("failed")
          if (mode === "failed")
            return { success: false as const, error: "failed" }
          return {
            success: true as const,
            data: {
              results: [
                {
                  resource: appliedResource,
                  ...(mode === "uncertain"
                    ? {
                        outcome: ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Uncertain,
                        failure: { code: "mutation_state_uncertain" },
                      }
                    : {
                        outcome: ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Applied,
                      }),
                  finishedAt: 1,
                },
              ],
            },
          }
        })() as ReturnType<typeof sendAccountKeyRepairMessage>,
      )
      let progress = createProgress([appliedResource])
      const setProgress = vi.fn((updater) => {
        progress = typeof updater === "function" ? updater(progress) : updater
      })
      const { result, rerender } = renderHook(
        ({ jobId }) =>
          useInvalidKeyDeletion({
            jobId,
            invalidResources: [appliedResource],
            setProgress,
            t: languageI18n.getFixedT(jobId === "successor" ? "zh-CN" : "en"),
          }),
        { initialProps: { jobId: progress.jobId } },
      )
      const select = () =>
        result.current.setSelectedInvalidResourceKeys(
          new Set([getInvalidResourceKey(appliedResource)]),
        )
      act(select)
      act(() => result.current.setCleanupLinkedChannels(true))
      let completion!: Promise<void>
      act(() => {
        completion = result.current.handleDeleteInvalidResources()
      })
      expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledWith(
        AccountKeyRepairMessageTypes.DeleteInvalidResources,
        {
          jobId: progress.jobId,
          resources: [appliedResource],
          cleanupLinkedChannels: true,
        },
      )
      progress = { ...progress, jobId: "successor" }
      rerender({ jobId: progress.jobId })
      expect(result.current.selectedInvalidResources).toEqual([])
      act(select)
      await act(async () => {
        gate.resolve()
        await completion
      })
      expect(result.current.selectedInvalidResources).toEqual([appliedResource])
      expect(result.current.deleteResultMessage).toBe("")
      const t = languageI18n.getFixedT("zh-CN")
      if (mode === "applied")
        expect(toast.success).toHaveBeenCalledWith(
          t("keyManagement:repairMissingKeys.invalidKeys.deleteSuccess", {
            count: 1,
          }),
        )
      else if (mode === "uncertain")
        expect(toast.warning).toHaveBeenCalledWith(
          t(
            "keyManagement:repairMissingKeys.invalidKeys.deleteNeedsAttention",
            { applied: 0, rejected: 0, uncertain: 1 },
          ),
          {
            title: t("keyManagement:repairMissingKeys.views.invalidKeys"),
            duration: Infinity,
          },
        )
      else
        expect(toast.error).toHaveBeenCalledWith(
          t("keyManagement:repairMissingKeys.invalidKeys.deleteFailed"),
        )
      expect(progress.summary.invalidResources).toBe(1)
      expect(result.current.isDeletingInvalidResources).toBe(false)
    },
  )

  it("ignores repeated delete submissions while a request is in flight", async () => {
    let resolveDelete:
      | ((
          value: Awaited<ReturnType<typeof sendAccountKeyRepairMessage>>,
        ) => void)
      | undefined
    sendAccountKeyRepairMessageMock.mockReturnValue(
      new Promise((resolve) => {
        resolveDelete = resolve
      }) as ReturnType<typeof sendAccountKeyRepairMessage>,
    )
    const setProgress = vi.fn()
    const { result } = renderHook(() =>
      useInvalidKeyDeletion({
        jobId: "job-1",
        invalidResources: [appliedResource],
        setProgress,
        t: testI18n.t,
      }),
    )

    act(() => {
      result.current.setSelectedInvalidResourceKeys(
        new Set([getInvalidResourceKey(appliedResource)]),
      )
    })

    void act(() => {
      void result.current.handleDeleteInvalidResources()
    })
    await waitFor(() => {
      expect(result.current.isDeletingInvalidResources).toBe(true)
    })
    await act(async () => {
      await result.current.handleDeleteInvalidResources()
    })

    expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveDelete?.({
        success: true,
        data: {
          results: [
            {
              resource: appliedResource,
              outcome: ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Applied,
              finishedAt: 1,
            },
          ],
        },
      })
    })
  })
})
