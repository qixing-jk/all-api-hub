import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { RuntimeMessageTypes } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { getRepairRetryTargets } from "~/services/accounts/accountKeyAutoProvisioning/repairRecovery"
import { assertInvalidResourceDeleteRequest } from "~/services/accounts/accountKeyAutoProvisioning/repairRequestValidation"
import { accountRequestIdentityFingerprint } from "~/services/accounts/identity/accountIdentity"
import {
  ACCOUNT_KEY_RECONCILIATION_INVENTORY_STATUSES,
  ACCOUNT_KEY_RECONCILIATION_OUTCOMES,
} from "~/services/accounts/keys/accountKeyInventoryReconciliation"
import { createAccountKeyResourceCreatedRuntimeSecret } from "~/services/accounts/keys/createdRuntimeSecret"
import {
  ACCOUNT_KEY_PROVISIONING_COVERAGE,
  ACCOUNT_KEY_PROVISIONING_PLACEMENT_KINDS,
  ACCOUNT_KEY_REQUIREMENT_PROVISIONING_KINDS,
  AccountKeyResourceError,
  type AccountKeyProvisioningSession,
  type AccountKeyResourceRef,
  type AccountKeyResourceSession,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  NATIVE_RESOURCE_MUTATION_CERTAINTIES,
  RESOURCE_FAILURE_CODES,
} from "~/services/apiAdapters/contracts/resourceNative"
import {
  ACCOUNT_KEY_AUTO_PROVISIONING_STORAGE_KEYS,
  USER_PREFERENCES_STORAGE_KEYS,
} from "~/services/core/storageKeys"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { AuthTypeEnum, type SiteAccount } from "~/types"
import {
  ACCOUNT_KEY_REPAIR_JOB_STATES,
  ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES,
  ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES,
  ACCOUNT_KEY_REPAIR_OUTCOMES,
  ACCOUNT_KEY_REPAIR_PROGRESS_SCHEMA_VERSION,
  ACCOUNT_KEY_REPAIR_SKIP_REASONS,
  ADD_JOB_ACTIONS as Action,
  ACCOUNT_KEY_AUTO_PROVISION_MODES as Modes,
  ADD_JOB_STATUSES as Status,
  type AccountKeyRepairProgress,
} from "~/types/accountKeyAutoProvisioning"
import { buildAccountKeyAddJob } from "~~/tests/test-utils/accountKeyAddJob"
import { createDeferred } from "~~/tests/test-utils/deferred"
import {
  buildDisplaySiteData,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const mocks = vi.hoisted(() => {
  const storageMap = new Map<string, unknown>()
  const pendingStorageSets: Array<() => void> = []
  const sessionsByAccountId = new Map<string, unknown>()
  let shouldBlockNextStorageSet = false
  let shouldRejectNextStorageSet = false

  class StorageMock {
    async get(key: string) {
      return storageMap.get(key)
    }

    async set(key: string, value: unknown) {
      if (shouldBlockNextStorageSet) {
        shouldBlockNextStorageSet = false
        await new Promise<void>((resolve) => {
          pendingStorageSets.push(resolve)
        })
      }
      if (shouldRejectNextStorageSet) {
        shouldRejectNextStorageSet = false
        throw new Error("storage write failed")
      }
      storageMap.set(key, value)
    }
  }

  return {
    storageMap,
    pendingStorageSets,
    sessionsByAccountId,
    StorageMock,
    getAccountById: vi.fn(),
    getAllAccounts: vi.fn(),
    prepareCleanup: vi.fn(),
    finishCleanup: vi.fn(),
    convertToDisplayData: vi.fn(),
    getSiteTypeCapabilities: vi.fn(),
    openKeyResources: vi.fn(),
    sendRuntimeMessage: vi.fn(),
    resetRepairCreatedRuntimeSecrets: vi.fn(async () => true),
    captureRepairCreatedRuntimeSecrets: vi.fn(async () => true),
    discardRepairCreatedRuntimeSecrets: vi.fn(async () => true),
    safeRandomUUID: vi.fn(() => "job-123"),
    blockNextStorageSet: () => {
      shouldBlockNextStorageSet = true
    },
    rejectNextStorageSet: () => {
      shouldRejectNextStorageSet = true
    },
    resolveNextStorageSet: () => {
      pendingStorageSets.shift()?.()
    },
  }
})

vi.mock("~/services/managedSites/linkedChannelCleanup", () => ({
  deleteWithLinkedChannelCleanup: async (
    input: unknown,
    deleteSource: () => Promise<void>,
  ) => {
    const task = input ? await mocks.prepareCleanup(input) : null
    await deleteSource()
    await mocks.finishCleanup(task)
  },
  prepareLinkedChannelCleanup: mocks.prepareCleanup,
  finishLinkedChannelCleanup: mocks.finishCleanup,
}))

vi.mock("@plasmohq/storage", () => ({
  Storage: mocks.StorageMock,
}))

vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: {
    getAllAccounts: () => mocks.getAllAccounts().catch(() => []),
    getAllAccountsOrThrow: mocks.getAllAccounts,
    getAccountById: mocks.getAccountById,
  },
}))
vi.mock("~/services/accounts/accountStorage/accountPresentation", () => ({
  accountPresentation: { convertToDisplayData: mocks.convertToDisplayData },
}))

vi.mock("~/services/apiAdapters/registry", () => ({
  getSiteTypeCapabilities: mocks.getSiteTypeCapabilities,
}))

vi.mock("~/utils/browser/runtimeMessages", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/runtimeMessages")>()
  return { ...actual, sendRuntimeMessage: mocks.sendRuntimeMessage }
})

vi.mock("~/utils/core/identifier", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/core/identifier")>()
  return {
    ...actual,
    safeRandomUUID: mocks.safeRandomUUID,
  }
})

vi.mock(
  "~/services/accounts/accountKeyAutoProvisioning/repairCreatedRuntimeSecrets",
  () => ({
    resetRepairCreatedRuntimeSecrets: mocks.resetRepairCreatedRuntimeSecrets,
    captureRepairCreatedRuntimeSecrets:
      mocks.captureRepairCreatedRuntimeSecrets,
    discardRepairCreatedRuntimeSecrets:
      mocks.discardRepairCreatedRuntimeSecrets,
  }),
)

const REPAIR_PROGRESS_STORAGE_KEY = "accountKeyRepair_progress"

const createEmptySummary = (): AccountKeyRepairProgress["summary"] => ({
  complete: 0,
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
  invalidResources: 0,
  renameApplied: 0,
  renameRejected: 0,
  renameUncertain: 0,
  deleteApplied: 0,
  deleteRejected: 0,
  deleteUncertain: 0,
})

const createProgress = (
  overrides: Partial<AccountKeyRepairProgress> = {},
): AccountKeyRepairProgress => ({
  schemaVersion: ACCOUNT_KEY_REPAIR_PROGRESS_SCHEMA_VERSION,
  jobId: "stored-job",
  state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
  totals: {
    enabledAccounts: 0,
    eligibleAccounts: 0,
    processedAccounts: 0,
  },
  summary: createEmptySummary(),
  results: [],
  ...overrides,
})

const buildRepairAccount = (
  id: string,
  siteType: SiteAccount["site_type"],
  overrides: Partial<SiteAccount> = {},
): SiteAccount =>
  buildSiteAccount({
    id,
    site_name: `Account ${id}`,
    site_url: `https://${id}.example.invalid`,
    site_type: siteType,
    ...overrides,
  })

const createRef = (
  accountId: string,
  resourceId: string,
  siteType: AccountKeyResourceRef["siteType"] = SITE_TYPES.NEW_API,
): AccountKeyResourceRef => ({
  accountId,
  siteType,
  scopeKey: "default",
  resourceId,
})

const createSession = (
  provisioning?: AccountKeyProvisioningSession,
): AccountKeyResourceSession => ({
  provisioning,
  resolveDefaultScope: vi.fn(),
  listScopes: vi.fn(),
  openCollection: vi.fn(),
  openCreateEditor: vi.fn(),
})

const automaticRequirement = (requirementKey: string, displayName: string) => ({
  requirementKey,
  displayName,
  provisioning: {
    kind: ACCOUNT_KEY_REQUIREMENT_PROVISIONING_KINDS.Automatic,
  } as const,
})

const renameSession = (
  accountId: string,
  rename: NonNullable<AccountKeyProvisioningSession["rename"]>,
) =>
  createSession({
    inspect: async () => ({
      requirements: [automaticRequirement("basic", "Basic")],
      items: [
        {
          ref: createRef(accountId, "existing"),
          placement: {
            kind: ACCOUNT_KEY_PROVISIONING_PLACEMENT_KINDS.Requirement,
            requirementKeys: ["basic"],
          },
          coverage: ACCOUNT_KEY_PROVISIONING_COVERAGE.Usable,
          renameSuggestion: { targetDisplayName: "Basic key" },
        },
      ],
    }),
    provision: vi.fn(),
    rename,
  })

// Load a fresh runner after each vi.resetModules().
const loadRepair = () =>
  import("~/services/accounts/accountKeyAutoProvisioning/repair")

// Cancellation returns before background cleanup. Join the active run before
// asserting that its late results were discarded.
const getRunCompletion = (
  runner: Awaited<ReturnType<typeof loadRepair>>["accountKeyRepairRunner"],
) => {
  const run: unknown = Reflect.get(runner, "currentRun")
  if (!(run instanceof Promise))
    throw new Error("Expected an active repair run")
  return run
}

const waitForStoredState = async (state: AccountKeyRepairProgress["state"]) => {
  await vi.waitFor(() => {
    expect(
      (
        mocks.storageMap.get(REPAIR_PROGRESS_STORAGE_KEY) as
          AccountKeyRepairProgress | undefined
      )?.state,
    ).toBe(state)
  })
  return mocks.storageMap.get(
    REPAIR_PROGRESS_STORAGE_KEY,
  ) as AccountKeyRepairProgress
}

describe("accountKeyRepair", () => {
  afterEach(() => vi.restoreAllMocks())

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.storageMap.clear()
    mocks.pendingStorageSets.splice(0)
    mocks.sessionsByAccountId.clear()
    mocks.safeRandomUUID.mockReturnValue("job-123")
    mocks.getAccountById.mockImplementation(
      async (id: string) =>
        (await mocks.getAllAccounts()).find(
          (value: SiteAccount) => value.id === id,
        ) ?? null,
    )
    mocks.getAllAccounts.mockResolvedValue([])
    mocks.getSiteTypeCapabilities.mockImplementation((siteType: string) => ({
      siteType,
      account:
        siteType === "unknown"
          ? undefined
          : {
              keyResourceManagement: {
                inventorySecretAvailability:
                  siteType === SITE_TYPES.AIHUBMIX
                    ? "create-response-only"
                    : "recoverable",
                open: mocks.openKeyResources,
              },
            },
    }))
    mocks.convertToDisplayData.mockImplementation((accounts: SiteAccount[]) =>
      accounts.map((account) =>
        buildDisplaySiteData({
          id: account.id,
          name: account.site_name,
          siteType: account.site_type,
          baseUrl: account.site_url,
          authType: account.authType,
          userId: account.account_info?.id ?? "",
          token: account.account_info?.access_token ?? "",
        }),
      ),
    )
    mocks.openKeyResources.mockImplementation(
      async ({ account }: { account: { id: string } }) => {
        const session = mocks.sessionsByAccountId.get(account.id)
        if (session instanceof Error) throw session
        if (!session) throw new Error(`Missing fake session for ${account.id}`)
        return session
      },
    )
  })

  it("limits an explicit selection to those accounts without falling back to all accounts", async () => {
    mocks.getAllAccounts.mockResolvedValue([
      buildRepairAccount("selected", SITE_TYPES.SHAREDCHAT),
      buildRepairAccount("other", SITE_TYPES.SHAREDCHAT),
    ])
    const { startAccountKeyRepair, accountKeyRepairRunner } = await loadRepair()
    await startAccountKeyRepair({ accountIds: ["selected"] })
    await waitForStoredState(ACCOUNT_KEY_REPAIR_JOB_STATES.Completed)
    const progress = await accountKeyRepairRunner.getProgress()
    expect(progress.results.map((result) => result.accountId)).toEqual([
      "selected",
    ])
    expect(progress.totals.enabledAccounts).toBe(1)
  })

  it.each([[], [""], [null], "all"])(
    "rejects invalid explicit account selections: %j",
    async (accountIds) => {
      const { accountKeyRepairRunner } = await loadRepair()
      await expect(
        accountKeyRepairRunner.start({ accountIds } as never),
      ).rejects.toThrow("invalid_account_selection")
      expect(mocks.getAllAccounts).not.toHaveBeenCalled()
    },
  )

  it("keeps stale or disabled selections empty rather than auditing other accounts", async () => {
    mocks.getAllAccounts.mockResolvedValue([
      buildRepairAccount("disabled", SITE_TYPES.SHAREDCHAT, { disabled: true }),
      buildRepairAccount("other", SITE_TYPES.SHAREDCHAT),
    ])
    const { startAccountKeyRepair, accountKeyRepairRunner } = await loadRepair()
    await startAccountKeyRepair({ accountIds: ["missing", "disabled"] })
    await waitForStoredState(ACCOUNT_KEY_REPAIR_JOB_STATES.Completed)
    expect((await accountKeyRepairRunner.getProgress()).results).toEqual([])
    expect(mocks.openKeyResources).not.toHaveBeenCalled()
  })

  it.each([1, 2])(
    "stops after cancellation during the first of %s skip records",
    async (count) => {
      const skipped = Array.from({ length: count }, (_, i) =>
        buildRepairAccount("skip-" + i, SITE_TYPES.NEW_API, {
          authType: AuthTypeEnum.None,
        }),
      )
      mocks.getAllAccounts.mockResolvedValue([
        ...skipped,
        buildRepairAccount("eligible", SITE_TYPES.NEW_API),
      ])
      mocks.convertToDisplayData.mockReturnValueOnce([])
      const { accountKeyRepairRunner: runner } = await loadRepair()
      let cancel: ReturnType<typeof runner.cancel> | undefined
      mocks.sendRuntimeMessage.mockImplementation(({ payload }) => {
        if (!cancel && payload.summary.skipped === 1) cancel = runner.cancel()
        return Promise.resolve()
      })
      try {
        await runner.start()
        await vi.waitFor(() => expect(cancel).toBeDefined())
        await cancel
        const progress = await runner.getProgress()
        expect(progress.state).toBe(ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled)
        expect(progress.results).toHaveLength(1)
        expect(progress.results[0]?.accountName).toBe(skipped[0]?.site_name)
        expect(mocks.openKeyResources).not.toHaveBeenCalled()
      } finally {
        mocks.sendRuntimeMessage.mockReset()
      }
    },
  )

  it("orders progress snapshots even when the clock does not advance", async () => {
    const { startAccountKeyRepair } = await loadRepair()
    const dateNow = vi.spyOn(Date, "now").mockReturnValue(1000)
    try {
      await startAccountKeyRepair()
      await waitForStoredState(ACCOUNT_KEY_REPAIR_JOB_STATES.Completed)
      const snapshots = mocks.sendRuntimeMessage.mock.calls.map(
        ([message]) => message.payload as AccountKeyRepairProgress,
      )
      expect(snapshots.length).toBeGreaterThan(1)
      for (let index = 1; index < snapshots.length; index++) {
        expect(atIndex(snapshots, index).updatedAt).toBeGreaterThan(
          atIndex(snapshots, index - 1).updatedAt!,
        )
      }
    } finally {
      dateNow.mockRestore()
    }
  })

  it("returns the required current-schema idle progress", async () => {
    const { accountKeyRepairRunner } = await loadRepair()

    await expect(accountKeyRepairRunner.getProgress()).resolves.toEqual({
      schemaVersion: ACCOUNT_KEY_REPAIR_PROGRESS_SCHEMA_VERSION,
      jobId: "idle",
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Idle,
      totals: {
        enabledAccounts: 0,
        eligibleAccounts: 0,
        processedAccounts: 0,
      },
      summary: createEmptySummary(),
      results: [],
    })
  })

  it("reads missing or stale schema progress as idle without touching accounts", async () => {
    const savedAccount = buildRepairAccount("saved", SITE_TYPES.NEW_API)
    const legacyProgress = {
      jobId: "legacy-job",
      state: "completed",
      summary: { created: 1, alreadyHad: 0, skipped: 0, failed: 0 },
      totals: { enabledAccounts: 1, eligibleAccounts: 1, processedAccounts: 1 },
      results: [],
    }
    mocks.storageMap.set(REPAIR_PROGRESS_STORAGE_KEY, legacyProgress)
    mocks.getAllAccounts.mockResolvedValue([savedAccount])

    const { accountKeyRepairRunner } = await loadRepair()

    await expect(accountKeyRepairRunner.getProgress()).resolves.toMatchObject({
      schemaVersion: ACCOUNT_KEY_REPAIR_PROGRESS_SCHEMA_VERSION,
      jobId: "idle",
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Idle,
    })
    expect(mocks.storageMap.get(REPAIR_PROGRESS_STORAGE_KEY)).toBe(
      legacyProgress,
    )
    expect(mocks.getAllAccounts).not.toHaveBeenCalled()
    expect(savedAccount).toEqual(
      buildRepairAccount("saved", SITE_TYPES.NEW_API),
    )
  })

  it("returns a stored current-schema snapshot", async () => {
    const stored = createProgress({ jobId: "current-job", updatedAt: 100 })
    mocks.storageMap.set(REPAIR_PROGRESS_STORAGE_KEY, stored)
    const { accountKeyRepairRunner } = await loadRepair()

    await expect(accountKeyRepairRunner.getProgress()).resolves.toBe(stored)
  })

  it("admits a fresh check if only a receipt on the prior job changes during loading", async () => {
    const stored = createProgress({ jobId: "previous" })
    mocks.storageMap.set(REPAIR_PROGRESS_STORAGE_KEY, stored)
    const { accountKeyRepairRunner: runner, recordManagedSiteImportResults } =
      await loadRepair()
    const account = buildRepairAccount("fresh", SITE_TYPES.NEW_API)
    const read = createDeferred<SiteAccount[]>()
    mocks.getAllAccounts
      .mockReturnValueOnce(read.promise)
      .mockResolvedValue([account])
    const starting = runner.start({ accountIds: [account.id] })
    await vi.waitFor(() => expect(mocks.getAllAccounts).toHaveBeenCalledOnce())
    await recordManagedSiteImportResults({
      jobId: stored.jobId,
      targetFingerprint: "a".repeat(64),
      items: [
        {
          resourceRef: createRef("prior", "key"),
          status: ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES.Created,
        },
      ],
    })
    read.resolve([account])
    expect((await starting).jobId).not.toBe(stored.jobId)
    await waitForStoredState(ACCOUNT_KEY_REPAIR_JOB_STATES.Completed)
    expect(mocks.openKeyResources).toHaveBeenCalledOnce()
  })

  it("merges managed-import receipts by exact resource ref without accepting extra fields", async () => {
    const stored = createProgress({ jobId: "receipt-job" })
    const firstRef = createRef("account-1", "resource-1")
    const secondRef = createRef("account-1", "resource-2")
    const targetFingerprint = "a".repeat(64)
    mocks.storageMap.set(REPAIR_PROGRESS_STORAGE_KEY, stored)
    const { accountKeyRepairRunner, recordManagedSiteImportResults } =
      await loadRepair()

    await recordManagedSiteImportResults({
      jobId: stored.jobId,
      targetFingerprint,
      items: [
        {
          resourceRef: firstRef,
          status: ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES.Failed,
        },
        {
          resourceRef: secondRef,
          status: ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES.Created,
        },
      ],
    })
    await recordManagedSiteImportResults({
      jobId: stored.jobId,
      targetFingerprint,
      items: [
        {
          resourceRef: firstRef,
          status:
            ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES.AlreadyPresent,
        },
      ],
    })

    const progress = await accountKeyRepairRunner.getProgress()
    expect(progress.managedSiteImportReceipts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          targetFingerprint,
          resourceRef: firstRef,
          status:
            ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES.AlreadyPresent,
        }),
        expect.objectContaining({
          targetFingerprint,
          resourceRef: secondRef,
          status: ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES.Created,
        }),
      ]),
    )
    expect(progress.managedSiteImportReceipts).toHaveLength(2)

    const progressBeforeMalformedRequest = progress
    await expect(
      recordManagedSiteImportResults({
        jobId: stored.jobId,
        targetFingerprint,
        items: [
          {
            resourceRef: {
              ...firstRef,
              createdSecret: "must-not-enter-progress",
            },
            status: ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES.Created,
          },
        ],
      }),
    ).rejects.toThrow("invalid_managed_site_import_results_request")
    await expect(accountKeyRepairRunner.getProgress()).resolves.toBe(
      progressBeforeMalformedRequest,
    )
  })

  it("keeps receipt eviction and request caps", async () => {
    const targetFingerprint = "a".repeat(64)
    const stored = createProgress({
      jobId: "receipt-capacity-job",
      managedSiteImportReceipts: Array.from({ length: 500 }, (_, index) => ({
        targetFingerprint,
        resourceRef: createRef("account-1", `resource-${index}`),
        status: ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES.Created,
        updatedAt: index + 1,
      })),
    })
    mocks.storageMap.set(REPAIR_PROGRESS_STORAGE_KEY, stored)
    const { accountKeyRepairRunner, recordManagedSiteImportResults } =
      await loadRepair()
    const item = {
      resourceRef: createRef("account-1", "new-resource"),
      status: ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES.Created,
    }
    await recordManagedSiteImportResults({
      jobId: stored.jobId,
      targetFingerprint,
      items: [item],
    })
    const receipts = (await accountKeyRepairRunner.getProgress())
      .managedSiteImportReceipts
    expect(receipts).toHaveLength(500)
    expect(
      receipts?.some(
        (receipt) => receipt.resourceRef.resourceId === "resource-0",
      ),
    ).toBe(false)
    expect(receipts?.at(-1)?.resourceRef).toEqual(item.resourceRef)
    await expect(
      recordManagedSiteImportResults({
        jobId: stored.jobId,
        targetFingerprint,
        items: Array.from({ length: 501 }, () => item),
      }),
    ).rejects.toThrow("invalid_managed_site_import_results_request")
  })

  it("opens native key resources from the stored request and persists secret-free created refs", async () => {
    const account = buildRepairAccount("complete", SITE_TYPES.NEW_API)
    const createdRef = createRef(account.id, "created-resource")
    const existingRef = createRef(account.id, "existing-resource")
    const orphanedRef = createRef(account.id, "orphaned-resource")
    const inspect = vi.fn().mockResolvedValue({
      requirements: [
        automaticRequirement("basic", "Basic"),
        automaticRequirement("premium", "Premium"),
      ],
      items: [
        {
          ref: existingRef,
          placement: {
            kind: ACCOUNT_KEY_PROVISIONING_PLACEMENT_KINDS.Requirement,
            requirementKeys: ["basic"],
          },
          coverage: ACCOUNT_KEY_PROVISIONING_COVERAGE.Usable,
          renameSuggestion: { targetDisplayName: "Basic key" },
        },
        {
          ref: orphanedRef,
          displayName: "Retired key",
          placement: {
            kind: ACCOUNT_KEY_PROVISIONING_PLACEMENT_KINDS.Orphaned,
            placementKey: "retired",
            displayName: "Retired",
          },
          coverage: ACCOUNT_KEY_PROVISIONING_COVERAGE.Usable,
        },
      ],
    })
    const rename = vi.fn().mockResolvedValue({
      certainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
      value: undefined,
    })
    const provision = vi.fn().mockResolvedValue({
      certainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
      value: {
        ref: createdRef,
        createdSecret: createAccountKeyResourceCreatedRuntimeSecret({
          ref: createdRef,
          displayName: "Premium",
          secret: "transient-created-secret",
          credential: {
            accountName: account.site_name,
            apiType: API_TYPES.OPENAI_COMPATIBLE,
            baseUrl: account.site_url,
            siteType: account.site_type,
            tagIds: [],
          },
        }),
      },
    })
    mocks.sessionsByAccountId.set(
      account.id,
      createSession({ inspect, provision, rename }),
    )
    mocks.getAllAccounts.mockResolvedValue([account])

    const { startAccountKeyRepair } = await loadRepair()
    await startAccountKeyRepair({ renameAutoTemplateTokens: true })
    const progress = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )

    expect(mocks.openKeyResources).toHaveBeenCalledWith(
      {
        account: {
          id: account.id,
          name: account.site_name,
          siteType: account.site_type,
        },
        request: expect.objectContaining({
          accountId: account.id,
          baseUrl: account.site_url,
          auth: expect.objectContaining({
            authType: account.authType,
            userId: account.account_info?.id,
            accessToken: account.account_info?.access_token,
          }),
        }),
      },
      { signal: expect.any(AbortSignal) },
    )
    expect(provision).toHaveBeenCalledWith("premium", {
      signal: expect.any(AbortSignal),
    })
    expect(rename).toHaveBeenCalledWith(existingRef, {
      signal: expect.any(AbortSignal),
    })
    expect(progress.results).toEqual([
      expect.objectContaining({
        accountId: account.id,
        outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Repaired,
        inventoryStatus: ACCOUNT_KEY_RECONCILIATION_INVENTORY_STATUSES.Complete,
        createdRefs: [createdRef],
        invalidResources: [
          expect.objectContaining({
            ref: orphanedRef,
            displayLabel: "Retired key",
            groupLabel: "Retired",
            reason: "orphaned-placement",
          }),
        ],
        renameResults: [{ ref: existingRef, outcome: "applied" }],
        requirementResults: [
          expect.objectContaining({
            outcome: ACCOUNT_KEY_RECONCILIATION_OUTCOMES.Covered,
          }),
          {
            requirement: {
              requirementKey: "premium",
              displayName: "Premium",
              provisioning: {
                kind: ACCOUNT_KEY_REQUIREMENT_PROVISIONING_KINDS.Automatic,
              },
            },
            outcome: ACCOUNT_KEY_RECONCILIATION_OUTCOMES.Created,
            created: { ref: createdRef },
          },
        ],
      }),
    ])
    expect(progress.summary).toMatchObject({
      complete: 1,
      requirements: 2,
      coveredRequirements: 1,
      createdRequirements: 1,
      invalidResources: 1,
      renameApplied: 1,
    })
    expect(() =>
      assertInvalidResourceDeleteRequest({
        resources: progress.results[0]!.invalidResources,
      }),
    ).not.toThrow()
    expect(JSON.stringify(progress)).not.toContain("transient-created-secret")
    expect(mocks.resetRepairCreatedRuntimeSecrets).toHaveBeenCalledWith(
      "job-123",
    )
    expect(mocks.captureRepairCreatedRuntimeSecrets).toHaveBeenCalledWith(
      "job-123",
      [{ ref: createdRef, secret: "transient-created-secret" }],
    )
    expect(mocks.sendRuntimeMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: RuntimeMessageTypes.AccountKeyRepairProgress,
      }),
      { maxAttempts: 1 },
    )
  })

  it("classifies accounts with no missing keys as covered", async () => {
    const account = buildRepairAccount("covered", SITE_TYPES.NEW_API)
    const existingRef = createRef(account.id, "existing-resource")
    mocks.sessionsByAccountId.set(
      account.id,
      createSession({
        inspect: vi.fn().mockResolvedValue({
          requirements: [automaticRequirement("basic", "Basic")],
          items: [
            {
              ref: existingRef,
              placement: {
                kind: ACCOUNT_KEY_PROVISIONING_PLACEMENT_KINDS.Requirement,
                requirementKeys: ["basic"],
              },
              coverage: ACCOUNT_KEY_PROVISIONING_COVERAGE.Usable,
            },
          ],
        }),
        provision: vi.fn(),
      }),
    )
    mocks.getAllAccounts.mockResolvedValue([account])

    const { startAccountKeyRepair } = await loadRepair()
    await startAccountKeyRepair()
    const progress = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )

    expect(progress.results[0]).toMatchObject({
      accountId: account.id,
      outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Covered,
    })
    expect(progress.summary).toMatchObject({ complete: 1 })
  })

  it("classifies an incomplete inventory with no requirements as blocked", async () => {
    const account = buildRepairAccount("empty-incomplete", SITE_TYPES.NEW_API)
    mocks.sessionsByAccountId.set(
      account.id,
      createSession({
        inspect: vi.fn().mockResolvedValue({
          requirements: [],
          items: [],
          partialFailure: { code: RESOURCE_FAILURE_CODES.Unavailable },
        }),
        provision: vi.fn(),
      }),
    )
    mocks.getAllAccounts.mockResolvedValue([account])

    const { startAccountKeyRepair } = await loadRepair()
    await startAccountKeyRepair()
    const progress = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )

    expect(progress.results).toEqual([
      expect.objectContaining({
        accountId: account.id,
        inventoryStatus:
          ACCOUNT_KEY_RECONCILIATION_INVENTORY_STATUSES.Incomplete,
        outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Blocked,
        requirementResults: [],
      }),
    ])
    expect(progress.summary).toMatchObject({ blocked: 1, requirements: 0 })
  })

  it("classifies blocked-only, mixed controlled outcomes, and unexpected throws", async () => {
    const blocked = buildRepairAccount("blocked", SITE_TYPES.SUB2API)
    const partial = buildRepairAccount("partial", SITE_TYPES.VELOERA)
    const failed = buildRepairAccount("failed", SITE_TYPES.ONE_API)

    mocks.sessionsByAccountId.set(
      blocked.id,
      createSession({
        inspect: vi.fn().mockResolvedValue({
          requirements: [
            {
              requirementKey: "1",
              displayName: "Tier 1",
              provisioning: {
                kind: ACCOUNT_KEY_REQUIREMENT_PROVISIONING_KINDS.InputRequired,
                reasonCode: "finite-quota-required",
              },
            },
          ],
          items: [],
        }),
        provision: vi.fn(),
      }),
    )
    const partialInspect = vi.fn().mockResolvedValue({
      requirements: [
        automaticRequirement("covered", "Covered"),
        automaticRequirement("rejected", "Rejected"),
        automaticRequirement("uncertain", "Uncertain"),
      ],
      items: [
        {
          ref: createRef(partial.id, "covered", partial.site_type),
          placement: {
            kind: ACCOUNT_KEY_PROVISIONING_PLACEMENT_KINDS.Requirement,
            requirementKeys: ["covered"],
          },
          coverage: ACCOUNT_KEY_PROVISIONING_COVERAGE.Usable,
        },
      ],
    })
    mocks.sessionsByAccountId.set(
      partial.id,
      createSession({
        inspect: partialInspect,
        provision: vi.fn(async (requirementKey: string) =>
          requirementKey === "rejected"
            ? {
                certainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.NotApplied,
                failure: { code: RESOURCE_FAILURE_CODES.UpstreamRejected },
              }
            : {
                certainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.PossiblyApplied,
                failure: {
                  code: RESOURCE_FAILURE_CODES.MutationStateUncertain,
                  message: "Create result could not be confirmed",
                },
              },
        ),
      }),
    )
    mocks.sessionsByAccountId.set(failed.id, new Error("adapter exploded"))
    mocks.getAllAccounts.mockResolvedValue([blocked, partial, failed])

    const { startAccountKeyRepair } = await loadRepair()
    await startAccountKeyRepair()
    const progress = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )

    expect(progress.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountId: blocked.id,
          outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Blocked,
          requirementResults: [
            expect.objectContaining({
              outcome: ACCOUNT_KEY_RECONCILIATION_OUTCOMES.BlockedInputRequired,
            }),
          ],
        }),
        expect.objectContaining({
          accountId: partial.id,
          outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Partial,
          requirementResults: expect.arrayContaining([
            expect.objectContaining({
              outcome: ACCOUNT_KEY_RECONCILIATION_OUTCOMES.Covered,
            }),
            expect.objectContaining({
              outcome: ACCOUNT_KEY_RECONCILIATION_OUTCOMES.Rejected,
            }),
            expect.objectContaining({
              outcome: ACCOUNT_KEY_RECONCILIATION_OUTCOMES.Uncertain,
            }),
          ]),
        }),
        expect.objectContaining({
          accountId: failed.id,
          outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Failed,
          errorMessage: "adapter exploded",
        }),
      ]),
    )
    expect(progress.summary).toMatchObject({
      blocked: 1,
      partial: 1,
      failed: 1,
      requirements: 4,
      coveredRequirements: 1,
      blockedRequirements: 1,
      rejectedRequirements: 1,
      uncertainRequirements: 1,
    })
    expect(progress.totals).toEqual({
      enabledAccounts: 3,
      eligibleAccounts: 3,
      processedAccounts: 3,
    })
  })

  it("preserves structured account-key resource failures in account results", async () => {
    const account = buildRepairAccount("structured-failure", SITE_TYPES.NEW_API)
    const failure = {
      code: RESOURCE_FAILURE_CODES.Unexpected,
      message: "Provider inventory is temporarily unavailable",
      upstreamCode: "INVENTORY_UNAVAILABLE",
    } as const
    mocks.sessionsByAccountId.set(
      account.id,
      new AccountKeyResourceError(failure),
    )
    mocks.getAllAccounts.mockResolvedValue([account])

    const { startAccountKeyRepair } = await loadRepair()
    await startAccountKeyRepair()
    const progress = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )

    expect(progress.results).toEqual([
      expect.objectContaining({
        accountId: account.id,
        outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Failed,
        failure,
      }),
    ])
    expect(progress.results[0]).not.toHaveProperty("errorMessage", "unexpected")
  })

  it("does not classify incomplete inventory as complete when known requirements are covered", async () => {
    const account = buildRepairAccount("incomplete-covered", SITE_TYPES.NEW_API)
    const coveredRef = createRef(account.id, "covered-resource")
    mocks.sessionsByAccountId.set(
      account.id,
      createSession({
        inspect: vi.fn().mockResolvedValue({
          requirements: [automaticRequirement("covered", "Covered")],
          items: [
            {
              ref: coveredRef,
              placement: {
                kind: ACCOUNT_KEY_PROVISIONING_PLACEMENT_KINDS.Requirement,
                requirementKeys: ["covered"],
              },
              coverage: ACCOUNT_KEY_PROVISIONING_COVERAGE.Usable,
            },
          ],
          partialFailure: { code: RESOURCE_FAILURE_CODES.Unavailable },
        }),
        provision: vi.fn(),
      }),
    )
    mocks.getAllAccounts.mockResolvedValue([account])

    const { startAccountKeyRepair } = await loadRepair()
    await startAccountKeyRepair()
    const progress = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )

    expect(progress.results[0]).toMatchObject({
      accountId: account.id,
      inventoryStatus: ACCOUNT_KEY_RECONCILIATION_INVENTORY_STATUSES.Incomplete,
      inventoryIssues: [{ code: "partial-failure", count: 1 }],
      outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Partial,
      requirementResults: [
        expect.objectContaining({
          outcome: ACCOUNT_KEY_RECONCILIATION_OUTCOMES.Covered,
        }),
      ],
    })
    expect(progress.summary).toMatchObject({ complete: 0, partial: 1 })
  })

  it.each([SITE_TYPES.DONE_HUB, SITE_TYPES.AIHUBMIX, SITE_TYPES.OPENROUTER])(
    "skips response-only secret provider %s before opening a repair session",
    async (siteType) => {
      const account = buildRepairAccount("response-only", siteType)
      mocks.getAllAccounts.mockResolvedValue([account])
      mocks.getSiteTypeCapabilities.mockReturnValue({
        account: {
          keyResourceManagement: {
            inventorySecretAvailability: "create-response-only",
            open: mocks.openKeyResources,
          },
        },
      })
      const { startAccountKeyRepair } = await loadRepair()
      await startAccountKeyRepair()
      const progress = await waitForStoredState(
        ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
      )
      expect(progress.results).toEqual([
        expect.objectContaining({
          accountId: account.id,
          skipReason: ACCOUNT_KEY_REPAIR_SKIP_REASONS.OneTimeKey,
        }),
      ])
      expect(mocks.openKeyResources).not.toHaveBeenCalled()
    },
  )

  it("keeps none-auth, AIHubMix, missing key resources, and missing provisioning as controlled skips", async () => {
    const noneAuth = buildRepairAccount("none", SITE_TYPES.NEW_API, {
      authType: AuthTypeEnum.None,
    })
    const aihubmix = buildRepairAccount("aihubmix", SITE_TYPES.AIHUBMIX)
    const unsupported = buildRepairAccount("unsupported", SITE_TYPES.UNKNOWN)
    const missingProvisioning = buildRepairAccount(
      "missing-provisioning",
      SITE_TYPES.OPENROUTER,
    )
    mocks.sessionsByAccountId.set(
      missingProvisioning.id,
      createSession(undefined),
    )
    mocks.getAllAccounts.mockResolvedValue([
      noneAuth,
      aihubmix,
      unsupported,
      missingProvisioning,
    ])

    const { startAccountKeyRepair } = await loadRepair()
    await startAccountKeyRepair()
    const progress = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )

    expect(progress.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountId: noneAuth.id,
          outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Skipped,
          skipReason: ACCOUNT_KEY_REPAIR_SKIP_REASONS.NoneAuth,
        }),
        expect.objectContaining({
          accountId: aihubmix.id,
          skipReason: ACCOUNT_KEY_REPAIR_SKIP_REASONS.OneTimeKey,
        }),
        expect.objectContaining({
          accountId: unsupported.id,
          skipReason: ACCOUNT_KEY_REPAIR_SKIP_REASONS.ProvisioningUnavailable,
        }),
        expect.objectContaining({
          accountId: missingProvisioning.id,
          skipReason: ACCOUNT_KEY_REPAIR_SKIP_REASONS.ProvisioningUnavailable,
        }),
      ]),
    )
    expect(progress.summary.skipped).toBe(4)
    expect(progress.totals).toEqual({
      enabledAccounts: 4,
      eligibleAccounts: 1,
      processedAccounts: 0,
    })
  })

  it("records a controlled skip if the native capability disappears after eligibility", async () => {
    const account = buildRepairAccount("capability-race", SITE_TYPES.NEW_API)
    mocks.getAllAccounts.mockResolvedValue([account])
    mocks.getSiteTypeCapabilities
      .mockReturnValueOnce({
        siteType: account.site_type,
        account: { keyResourceManagement: { open: mocks.openKeyResources } },
      })
      .mockReturnValueOnce({ siteType: account.site_type, account: {} })

    const { startAccountKeyRepair } = await loadRepair()
    await startAccountKeyRepair()
    const progress = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )

    expect(progress.results).toEqual([
      expect.objectContaining({
        accountId: account.id,
        outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Skipped,
        skipReason: ACCOUNT_KEY_REPAIR_SKIP_REASONS.ProvisioningUnavailable,
      }),
    ])
    expect(mocks.openKeyResources).not.toHaveBeenCalled()
  })

  it("preserves per-origin serialization while allowing different origins to proceed", async () => {
    const { promise: firstGate, resolve: releaseFirst } = createDeferred<void>()
    const first = buildRepairAccount("first", SITE_TYPES.NEW_API, {
      site_url: "https://same.example.invalid",
    })
    const second = buildRepairAccount("second", SITE_TYPES.NEW_API, {
      site_url: "https://same.example.invalid/path",
    })
    const other = buildRepairAccount("other", SITE_TYPES.NEW_API, {
      site_url: "https://other.example.invalid",
    })
    const started: string[] = []

    for (const account of [first, second, other]) {
      mocks.sessionsByAccountId.set(
        account.id,
        createSession({
          inspect: vi.fn(async () => {
            started.push(account.id)
            if (account.id === first.id) await firstGate
            return { requirements: [], items: [] }
          }),
          provision: vi.fn(),
        }),
      )
    }
    mocks.getAllAccounts.mockResolvedValue([first, second, other])

    const { startAccountKeyRepair } = await loadRepair()
    await startAccountKeyRepair()
    await vi.waitFor(() => {
      expect(started).toEqual(expect.arrayContaining([first.id, other.id]))
    })
    expect(started).not.toContain(second.id)

    releaseFirst()
    await waitForStoredState(ACCOUNT_KEY_REPAIR_JOB_STATES.Completed)
    expect(started.indexOf(second.id)).toBeGreaterThan(
      started.indexOf(first.id),
    )
  })

  it.each(["disabled", "removed", "replaced", "unavailable", "no auth"])(
    "does not open a queued repair when an account changes (%s)",
    async (mode) => {
      const account = buildRepairAccount("original", SITE_TYPES.NEW_API)
      mocks.getAllAccounts.mockResolvedValue([account])
      if (mode === "unavailable")
        mocks.getAccountById.mockRejectedValueOnce(new Error("unavailable"))
      else
        mocks.getAccountById.mockResolvedValueOnce(
          mode === "removed"
            ? null
            : mode === "disabled"
              ? { ...account, disabled: true }
              : mode === "no auth"
                ? { ...account, authType: AuthTypeEnum.None }
                : { ...account, site_url: account.site_url + "/other" },
        )
      const { accountKeyRepairRunner: runner } = await loadRepair()
      await runner.start()
      const progress = await waitForStoredState(
        ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
      )
      expect(mocks.openKeyResources).not.toHaveBeenCalled()
      expect(progress.results).toMatchObject([
        { accountId: account.id, outcome: "failed" },
      ])
    },
  )

  it("runs 32 origins for up to ten minutes per step regardless of stale preferences", async () => {
    const accounts = Array.from({ length: 33 }, (_, i) =>
      buildRepairAccount("origin-" + i, SITE_TYPES.NEW_API),
    )
    mocks.getAllAccounts.mockResolvedValue(accounts)
    const { accountKeyRepairRunner } = await loadRepair()
    mocks.storageMap.set(USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES, {
      accountKeyRepair: { stepTimeoutSeconds: 3, maxConcurrentOrigins: 1 },
    })
    for (const account of accounts) {
      mocks.sessionsByAccountId.set(
        account.id,
        createSession({
          inspect: () => new Promise<never>(() => {}),
          provision: vi.fn(),
        }),
      )
    }
    vi.useFakeTimers()
    try {
      await accountKeyRepairRunner.start()
      await vi.advanceTimersByTimeAsync(599_999)
      expect(mocks.openKeyResources).toHaveBeenCalledTimes(32)
      expect(await accountKeyRepairRunner.getProgress()).toMatchObject({
        activeOrigins: 32,
        results: [],
      })
      await vi.advanceTimersByTimeAsync(1)
      expect(mocks.openKeyResources).toHaveBeenCalledTimes(33)
      expect(await accountKeyRepairRunner.getProgress()).toMatchObject({
        activeOrigins: 1,
        summary: { failed: 32 },
      })
      await vi.advanceTimersByTimeAsync(600_000)
      expect(await accountKeyRepairRunner.getProgress()).toMatchObject({
        state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
        activeOrigins: 0,
        summary: { failed: 33 },
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([true, false])(
    "preserves uncertain add jobs and only blocks batch writes for the same identity (%s)",
    async (same) => {
      const account = buildRepairAccount("batch", SITE_TYPES.NEW_API)
      const job = {
        ...buildAccountKeyAddJob(account.id, Status.Uncertain),
        pending: "default",
        identityFingerprint: await accountRequestIdentityFingerprint(
          same
            ? account
            : {
                ...account,
                account_info: { ...account.account_info, id: "202" },
              },
        ),
      }
      mocks.storageMap.set(
        ACCOUNT_KEY_AUTO_PROVISIONING_STORAGE_KEYS.ADD_JOBS,
        [job],
      )
      mocks.getAllAccounts.mockResolvedValue([account])
      const provision = vi.fn(async () => ({
        certainty: "applied" as const,
        value: { ref: createRef(account.id, "new") },
      }))
      mocks.sessionsByAccountId.set(
        account.id,
        createSession({
          inspect: async () => ({
            requirements: [automaticRequirement("default", "Default")],
            items: [],
          }),
          provision,
        }),
      )
      const { accountKeyRepairRunner } = await loadRepair()
      await accountKeyRepairRunner.start()
      await waitForStoredState(ACCOUNT_KEY_REPAIR_JOB_STATES.Completed)
      expect(provision).toHaveBeenCalledTimes(same ? 0 : 1)
      expect(
        mocks.storageMap.get(
          ACCOUNT_KEY_AUTO_PROVISIONING_STORAGE_KEYS.ADD_JOBS,
        ),
      ).toEqual([job])
    },
  )
  it("excludes add-job retries during a batch creation and releases the account afterwards", async () => {
    const account = buildRepairAccount("batch", SITE_TYPES.NEW_API)
    const { actOnAddJob, readAddJobs } =
      await import("~/services/accounts/accountKeyAutoProvisioning/addJobs")
    mocks.storageMap.set(ACCOUNT_KEY_AUTO_PROVISIONING_STORAGE_KEYS.ADD_JOBS, [
      buildAccountKeyAddJob(account.id, Status.Failed, Modes.AllGroups),
    ])
    const job = (await readAddJobs())[0]!
    mocks.getAllAccounts.mockResolvedValue([account])
    const gate = createDeferred<void>()
    const provision = vi.fn(async () => {
      await gate.promise
      return {
        certainty: "applied" as const,
        value: { ref: createRef(account.id, "new") },
      }
    })
    mocks.sessionsByAccountId.set(
      account.id,
      createSession({
        inspect: async () => ({
          requirements: [automaticRequirement("default", "Default")],
          items: [],
        }),
        provision,
      }),
    )
    const { accountKeyRepairRunner } = await loadRepair()
    await accountKeyRepairRunner.start()
    try {
      await vi.waitFor(() => expect(provision).toHaveBeenCalledOnce())
      await expect(actOnAddJob(job, Action.Continue)).rejects.toMatchObject({
        failure: { code: "unavailable" },
      })
    } finally {
      gate.resolve()
      await waitForStoredState(ACCOUNT_KEY_REPAIR_JOB_STATES.Completed)
    }
    await actOnAddJob(job, Action.Continue)
    expect((await readAddJobs())[0]?.status).toBe("queued")
  })

  it("times out a stuck inspection and advances the same origin without accepting late work", async () => {
    const first = buildRepairAccount("slow", SITE_TYPES.NEW_API)
    const next = buildRepairAccount("next", SITE_TYPES.NEW_API, {
      site_url: first.site_url,
    })
    mocks.getAllAccounts.mockResolvedValue([first, next])
    const { promise: gate, resolve: release } = createDeferred<void>()
    const provision = vi.fn()
    let signal: AbortSignal | undefined
    mocks.sessionsByAccountId.set(
      first.id,
      createSession({
        inspect: async (options) => {
          signal = options?.signal
          await gate
          return {
            requirements: [automaticRequirement("default", "Default")],
            items: [],
          }
        },
        provision,
      }),
    )
    mocks.sessionsByAccountId.set(
      next.id,
      createSession({
        inspect: async () => ({ requirements: [], items: [] }),
        provision,
      }),
    )
    const { accountKeyRepairRunner } = await loadRepair()
    vi.useFakeTimers()
    try {
      await accountKeyRepairRunner.start()
      await vi.advanceTimersByTimeAsync(600_000 - 1)
      expect(signal?.aborted).toBe(false)
      expect(mocks.openKeyResources).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(1)
      expect(await accountKeyRepairRunner.getProgress()).toMatchObject({
        state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
        totals: { processedAccounts: 2 },
        summary: { failed: 1, complete: 1 },
        results: [
          {
            accountId: first.id,
            timedOut: true,
            outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Failed,
          },
          { accountId: next.id, outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Covered },
        ],
      })
      expect(signal?.aborted).toBe(true)
      release()
      await vi.advanceTimersByTimeAsync(1)
      expect(provision).not.toHaveBeenCalled()
      expect((await accountKeyRepairRunner.getProgress()).results).toHaveLength(
        2,
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([false, true])(
    "keeps confirmed results and uncertain writes without replay (result save failure %s)",
    async (failSave) => {
      const account = buildRepairAccount("slow", SITE_TYPES.NEW_API)
      const ref = createRef(account.id, "confirmed")
      const inspect = vi.fn().mockResolvedValue({
        requirements: ["basic", "first", "second"].map((key) =>
          automaticRequirement(key, key),
        ),
        items: [
          {
            ref: createRef(account.id, "existing"),
            placement: {
              kind: ACCOUNT_KEY_PROVISIONING_PLACEMENT_KINDS.Requirement,
              requirementKeys: ["basic"],
            },
            coverage: ACCOUNT_KEY_PROVISIONING_COVERAGE.Usable,
            renameSuggestion: { targetDisplayName: "basic" },
          },
        ],
      })
      const never = new Promise<never>(() => {})
      const rename = vi.fn(() => never)
      const provision = vi
        .fn()
        .mockResolvedValueOnce({
          certainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
          value: { ref },
        })
        .mockReturnValueOnce(never)
      mocks.getAllAccounts.mockResolvedValue([account])
      mocks.sessionsByAccountId.set(
        account.id,
        createSession({ inspect, provision, rename }),
      )
      const { accountKeyRepairRunner } = await loadRepair()
      vi.useFakeTimers()
      try {
        await accountKeyRepairRunner.start()
        await vi.advanceTimersByTimeAsync(1_199_999)
        if (failSave) mocks.rejectNextStorageSet()
        await vi.advanceTimersByTimeAsync(1)
        expect(await accountKeyRepairRunner.getProgress()).toMatchObject({
          state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
          summary: { partial: 1, renameUncertain: 1, uncertainRequirements: 1 },
          results: [{ timedOut: true, createdRefs: [ref] }],
        })
        const { AccountKeyRepairProgressStore } =
          await import("~/services/accounts/accountKeyAutoProvisioning/repairProgressStore")
        const successor = new AccountKeyRepairProgressStore()
        const current = await accountKeyRepairRunner.getProgress()
        const { progress, persisted } = successor.begin("next", Date.now(), {
          retained: current.results,
        })
        await persisted
        expect(
          progress.results[0]?.requirementResults.some(
            (item) => "created" in item,
          ),
        ).toBe(false)
        expect(progress.results[0]?.createdRefs).toEqual([])
        expect(progress.summary.uncertainRequirements).toBe(1)
        expect(inspect).toHaveBeenCalledTimes(2)
        expect(rename).toHaveBeenCalledOnce()
        expect(provision).toHaveBeenCalledTimes(2)
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("keeps confirmed and timed-out writes when a later preflight throws", async () => {
    const account = buildRepairAccount("mixed", SITE_TYPES.NEW_API)
    const ref = createRef(account.id, "confirmed")
    const requirements = ["first", "slow", "limited", "later"].map((key) =>
      automaticRequirement(key, key),
    )
    const inspect = vi.fn().mockResolvedValue({ requirements, items: [] })
    const provision = vi
      .fn()
      .mockResolvedValueOnce({
        certainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
        value: { ref },
      })
      .mockReturnValueOnce(new Promise<never>(() => {}))
      .mockRejectedValueOnce(new Error("HTTP 429"))
    mocks.getAllAccounts.mockResolvedValue([account])
    mocks.sessionsByAccountId.set(
      account.id,
      createSession({ inspect, provision }),
    )

    const { accountKeyRepairRunner } = await loadRepair()
    vi.useFakeTimers()
    try {
      await accountKeyRepairRunner.start()
      await vi.advanceTimersByTimeAsync(600_000)
      expect(await accountKeyRepairRunner.getProgress()).toMatchObject({
        state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
        summary: {
          failed: 1,
          createdRequirements: 1,
          uncertainRequirements: 1,
        },
        results: [
          {
            outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Failed,
            timedOut: true,
            errorMessage: "HTTP 429",
            createdRefs: [ref],
            requirementResults: [
              {
                requirement: { requirementKey: "first" },
                outcome: ACCOUNT_KEY_RECONCILIATION_OUTCOMES.Created,
                created: { ref },
              },
              {
                requirement: { requirementKey: "slow" },
                outcome: ACCOUNT_KEY_RECONCILIATION_OUTCOMES.Uncertain,
                failure: {
                  code: RESOURCE_FAILURE_CODES.MutationStateUncertain,
                },
              },
            ],
          },
        ],
      })
      expect(inspect).toHaveBeenCalledTimes(2)
      expect(provision.mock.calls.map(([key]) => key)).toEqual([
        "first",
        "slow",
        "limited",
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it("retains earlier rename outcomes and the provider failure when a later rename throws", async () => {
    const account = buildRepairAccount("renames", SITE_TYPES.NEW_API)
    const failure = {
      code: RESOURCE_FAILURE_CODES.Unavailable,
      message: "HTTP 429 Too Many Requests",
    }
    const items = ["confirmed", "slow", "limited"].map((key) => ({
      ref: createRef(account.id, key),
      placement: {
        kind: ACCOUNT_KEY_PROVISIONING_PLACEMENT_KINDS.Requirement,
        requirementKeys: ["basic"],
      },
      coverage: ACCOUNT_KEY_PROVISIONING_COVERAGE.Usable,
      renameSuggestion: { targetDisplayName: "basic" },
    }))
    const rename = vi
      .fn()
      .mockResolvedValueOnce({
        certainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
      })
      .mockReturnValueOnce(new Promise<never>(() => {}))
      .mockRejectedValueOnce(new AccountKeyResourceError(failure))
    const provision = vi.fn()
    mocks.getAllAccounts.mockResolvedValue([account])
    mocks.sessionsByAccountId.set(
      account.id,
      createSession({
        inspect: vi.fn().mockResolvedValue({
          requirements: [
            automaticRequirement("basic", "Basic"),
            automaticRequirement("later", "Later"),
          ],
          items,
        }),
        provision,
        rename,
      }),
    )
    const { accountKeyRepairRunner } = await loadRepair()
    vi.useFakeTimers()
    try {
      await accountKeyRepairRunner.start()
      await vi.advanceTimersByTimeAsync(2 * 600_000)
      expect(await accountKeyRepairRunner.getProgress()).toMatchObject({
        state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
        summary: { failed: 1, renameApplied: 1, renameUncertain: 1 },
        results: [{ timedOut: true, failure }],
      })
      expect(rename).toHaveBeenCalledTimes(3)
      expect(provision).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it("rejects a pending recovery cancelled by another dialog and retains the source", async () => {
    const { accountKeyRepairRunner: runner } = await loadRepair()
    const account = buildRepairAccount("resuming", SITE_TYPES.NEW_API)
    mocks.getAllAccounts.mockResolvedValue([account])
    mocks.openKeyResources.mockImplementationOnce(
      () => new Promise<never>(() => {}),
    )
    const source = await runner.start()
    await vi.waitFor(() =>
      expect(mocks.openKeyResources).toHaveBeenCalledOnce(),
    )
    await runner.cancel()
    const slow = createDeferred<SiteAccount[]>()
    mocks.getAllAccounts.mockClear().mockReturnValueOnce(slow.promise)
    const pending = runner.start({
      sourceJobId: source.jobId,
      accountIds: [account.id],
    })
    await vi.waitFor(() => expect(mocks.getAllAccounts).toHaveBeenCalledOnce())
    const rejected = expect(pending).rejects.toThrow("repair_start_cancelled")
    const { data } = await runner.cancel()
    slow.resolve([account])
    await rejected
    expect(data.jobId).toBe(source.jobId)
    expect(data.resumableAccounts).toMatchObject([{ accountId: account.id }])
    expect(mocks.openKeyResources).toHaveBeenCalledOnce()
  })

  it("cancels account loading before an accepted start and ignores a late read", async () => {
    const { accountKeyRepairRunner: runner } = await loadRepair()
    const slow = createDeferred<SiteAccount[]>()
    mocks.getAllAccounts.mockReturnValueOnce(slow.promise)
    const pending = runner.start()
    const settled = vi.fn()
    void pending.then(settled, settled)
    await vi.waitFor(() => expect(mocks.getAllAccounts).toHaveBeenCalledOnce())
    const { data } = await runner.cancel()
    try {
      await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce(), {
        timeout: 400,
      })
    } finally {
      slow.resolve([buildRepairAccount("late", SITE_TYPES.NEW_API)])
      await expect(pending).rejects.toThrow("repair_start_cancelled")
    }
    expect(await runner.getProgress()).toMatchObject({
      state: data.state,
      jobId: data.jobId,
    })
    expect(mocks.safeRandomUUID).not.toHaveBeenCalled()
    expect(mocks.openKeyResources).not.toHaveBeenCalled()
    await runner.start()
    await waitForStoredState(ACCOUNT_KEY_REPAIR_JOB_STATES.Completed)
  })

  it.each([
    [false, undefined, false],
    [false, true, false],
    [true, undefined, true],
    [true, false, false],
    [undefined, true, false],
  ] as const)(
    "limits resume renames to the saved permission (%s) and current choice (%s)",
    async (original, override, allowed) => {
      const account = buildRepairAccount("original", SITE_TYPES.NEW_API)
      mocks.getAllAccounts.mockResolvedValue([account])
      const rename = vi.fn().mockResolvedValue({
        certainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
        value: undefined,
      })
      mocks.sessionsByAccountId.set(
        account.id,
        renameSession(account.id, rename),
      )
      mocks.openKeyResources.mockImplementationOnce(
        () => new Promise<never>(() => {}),
      )
      const { accountKeyRepairRunner: runner } = await loadRepair()
      const source = await runner.start({ renameAutoTemplateTokens: original })
      await vi.waitFor(() =>
        expect(mocks.openKeyResources).toHaveBeenCalledOnce(),
      )
      const { data } = await runner.cancel()
      if (original === undefined) {
        // An earlier record has no evidence that renaming was enabled.
        const legacy = { ...data }
        delete legacy.renameAutoTemplateTokens
        mocks.storageMap.set(REPAIR_PROGRESS_STORAGE_KEY, legacy)
      }
      vi.resetModules()
      const { accountKeyRepairRunner: restarted } = await loadRepair()
      mocks.safeRandomUUID.mockReturnValue("resumed")
      await restarted.start({
        sourceJobId: source.jobId,
        accountIds: [account.id],
        renameAutoTemplateTokens: override,
      })
      const done = await waitForStoredState(
        ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
      )
      expect(mocks.openKeyResources).toHaveBeenCalledTimes(2)
      expect(rename).toHaveBeenCalledTimes(allowed ? 1 : 0)
      expect(done.renameAutoTemplateTokens).toBe(allowed)
    },
  )

  it("joins an active job only for ordinary starts and rejects stale recovery selections", async () => {
    const { accountKeyRepairRunner: runner } = await loadRepair()
    const account = buildRepairAccount("active", SITE_TYPES.NEW_API)
    mocks.getAllAccounts.mockResolvedValue([account])
    mocks.openKeyResources.mockImplementationOnce(
      () => new Promise<never>(() => {}),
    )
    const current = await runner.start()
    try {
      await vi.waitFor(() =>
        expect(mocks.openKeyResources).toHaveBeenCalledOnce(),
      )
      expect((await runner.start()).jobId).toBe(current.jobId)
      await expect(
        runner.start({ sourceJobId: "prior", accountIds: [account.id] }),
      ).rejects.toThrow("stale_repair_selection")
      expect(mocks.openKeyResources).toHaveBeenCalledOnce()
    } finally {
      await runner.cancel()
    }
  })

  it("keeps the accepted job when an older selection finishes loading late", async () => {
    const { accountKeyRepairRunner: runner } = await loadRepair()
    const slow = createDeferred<SiteAccount[]>()
    const account = buildRepairAccount("accepted", SITE_TYPES.NEW_API)
    mocks.getAllAccounts
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue([account])
    const delayed = runner.start()
    await vi.waitFor(() => expect(mocks.getAllAccounts).toHaveBeenCalledOnce())
    const first = await runner.start()
    await waitForStoredState(ACCOUNT_KEY_REPAIR_JOB_STATES.Completed)
    slow.resolve([buildRepairAccount("late", SITE_TYPES.NEW_API)])
    await expect(delayed).rejects.toThrow("stale_repair_selection")
    expect(await runner.getProgress()).toMatchObject({
      jobId: first.jobId,
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    })
    expect(mocks.safeRandomUUID).toHaveBeenCalledOnce()
    expect(mocks.openKeyResources).toHaveBeenCalledOnce()
  })

  it("includes the initial selection in the first durable running snapshot", async () => {
    const selected = buildRepairAccount("selected", SITE_TYPES.NEW_API)
    mocks.getAllAccounts.mockResolvedValue([
      selected,
      buildRepairAccount("other", SITE_TYPES.NEW_API),
    ])
    const gate = createDeferred<boolean>()
    mocks.resetRepairCreatedRuntimeSecrets.mockReturnValueOnce(gate.promise)
    const { accountKeyRepairRunner: runner } = await loadRepair()
    try {
      await runner.start({ accountIds: [selected.id] })
      const stored = await waitForStoredState(
        ACCOUNT_KEY_REPAIR_JOB_STATES.Running,
      )
      expect(stored.resumableAccounts).toMatchObject([
        { accountId: selected.id },
      ])
      expect(stored.totals.enabledAccounts).toBe(1)
      expect(mocks.openKeyResources).not.toHaveBeenCalled()
    } finally {
      gate.resolve(true)
      await runner.cancel()
    }
  })

  it.each(["timeout", "disabled"])(
    "does not dispatch or report a possible write after a preflight %s",
    async (mode) => {
      const account = buildRepairAccount("preflight", SITE_TYPES.NEW_API)
      const provision = vi.fn()
      mocks.getAllAccounts.mockResolvedValue([account])
      mocks.sessionsByAccountId.set(
        account.id,
        createSession({
          inspect: async () => {
            if (mode === "timeout")
              mocks.getAccountById.mockImplementationOnce(
                () => new Promise<never>(() => {}),
              )
            else mocks.blockNextStorageSet()
            return {
              requirements: [automaticRequirement("default", "Default")],
              items: [],
            }
          },
          provision,
        }),
      )
      const { accountKeyRepairRunner: runner } = await loadRepair()
      vi.useFakeTimers()
      try {
        await runner.start()
        await vi.advanceTimersByTimeAsync(0)
        if (mode === "disabled") {
          await vi.waitFor(() =>
            expect(mocks.pendingStorageSets).toHaveLength(1),
          )
          mocks.getAllAccounts.mockResolvedValue([
            { ...account, disabled: true },
          ])
          mocks.resolveNextStorageSet()
        }
        await vi.advanceTimersByTimeAsync(600_000)
        const result = await runner.getProgress()
        expect(provision).not.toHaveBeenCalled()
        expect(result.summary.uncertainRequirements).toBe(0)
        expect(result.pendingWrites ?? []).toEqual([])
        expect(result.results[0]?.outcome).toBe("failed")
        if (mode === "timeout") expect(result.results[0]?.timedOut).toBe(true)
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("does not write after the selected account changes during inspection", async () => {
    const account = buildRepairAccount("changed", SITE_TYPES.NEW_API)
    mocks.getAllAccounts.mockResolvedValue([account])
    const provision = vi.fn()
    mocks.sessionsByAccountId.set(
      account.id,
      createSession({
        inspect: async () => {
          mocks.getAccountById.mockResolvedValueOnce({
            ...account,
            disabled: true,
          })
          return {
            requirements: [automaticRequirement("default", "Default")],
            items: [],
          }
        },
        provision,
      }),
    )
    const { accountKeyRepairRunner: runner } = await loadRepair()
    await runner.start()
    const progress = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )
    expect(provision).not.toHaveBeenCalled()
    expect(progress.pendingWrites ?? []).toEqual([])
  })

  it("does not dispatch a write if its exclusion from resume cannot be saved", async () => {
    const account = buildRepairAccount("write", SITE_TYPES.NEW_API)
    const provision = vi.fn()
    mocks.getAllAccounts.mockResolvedValue([account])
    mocks.sessionsByAccountId.set(
      account.id,
      createSession({
        inspect: async () => {
          mocks.rejectNextStorageSet()
          return {
            requirements: [automaticRequirement("default", "Default")],
            items: [],
          }
        },
        provision,
      }),
    )
    const { accountKeyRepairRunner } = await loadRepair()
    await accountKeyRepairRunner.start()
    const stored = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )
    expect(provision).not.toHaveBeenCalled()
    expect(stored.summary.failed).toBe(1)
  })

  it.each(["progress", "start"])(
    "recovers the saved pending write after cancellation persistence fails before %s",
    async (next) => {
      const account = buildRepairAccount("pending", SITE_TYPES.NEW_API)
      mocks.getAllAccounts.mockResolvedValue([account])
      const provision = vi.fn(() => new Promise<never>(() => {}))
      mocks.sessionsByAccountId.set(
        account.id,
        createSession({
          inspect: async () => ({
            requirements: [automaticRequirement("default", "Default")],
            items: [],
          }),
          provision,
        }),
      )
      const { accountKeyRepairRunner: runner } = await loadRepair()
      const source = await runner.start()
      await vi.waitFor(() => expect(provision).toHaveBeenCalledOnce())
      const completion = getRunCompletion(runner)
      mocks.rejectNextStorageSet()
      await expect(runner.cancel()).rejects.toThrow("storage write failed")
      await completion
      mocks.safeRandomUUID.mockReturnValue("replacement")
      if (next === "start")
        await expect(runner.start()).rejects.toThrow("repair_interrupted")
      const progress = await runner.getProgress()
      expect(progress).toMatchObject({
        jobId: source.jobId,
        state: ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled,
        pendingWrites: [],
        results: [{ accountId: account.id, interruptedWrite: true }],
      })
      expect(mocks.storageMap.get(REPAIR_PROGRESS_STORAGE_KEY)).toEqual(
        progress,
      )
      expect(provision).toHaveBeenCalledOnce()
    },
  )

  it.each([
    "cancel",
    "worker loss",
    "older worker cancellation",
    "cancellation without a finish time",
  ])(
    "can resume queued and reading accounts after %s without replaying writes or completed accounts",
    async (reason) => {
      const read = buildRepairAccount("read", SITE_TYPES.NEW_API)
      const queued = buildRepairAccount("queued", SITE_TYPES.NEW_API, {
        site_url: read.site_url,
      })
      const done = buildRepairAccount("done", SITE_TYPES.NEW_API)
      const write = buildRepairAccount("write", SITE_TYPES.NEW_API)
      const stall = () => new Promise<never>(() => {})
      const provision = vi.fn(stall)
      mocks.convertToDisplayData.mockReturnValueOnce([])
      mocks.getAllAccounts.mockResolvedValue([read, queued, done, write])
      mocks.sessionsByAccountId.set(
        read.id,
        createSession({ inspect: stall, provision: vi.fn() }),
      )
      mocks.sessionsByAccountId.set(
        done.id,
        createSession({
          inspect: async () => ({ requirements: [], items: [] }),
          provision: vi.fn(),
        }),
      )
      mocks.sessionsByAccountId.set(
        write.id,
        createSession({
          inspect: async () => ({
            requirements: [automaticRequirement("default", "Default")],
            items: [],
          }),
          provision,
        }),
      )
      const { accountKeyRepairRunner } = await loadRepair()
      await accountKeyRepairRunner.start()
      await vi.waitFor(() => {
        expect(provision).toHaveBeenCalledOnce()
        expect(mocks.storageMap.get(REPAIR_PROGRESS_STORAGE_KEY)).toMatchObject(
          {
            results: [{ accountId: done.id }],
          },
        )
      })
      const snapshot = mocks.storageMap.get(REPAIR_PROGRESS_STORAGE_KEY)
      const [{ data }, duplicate] = await Promise.all([
        accountKeyRepairRunner.cancel(),
        accountKeyRepairRunner.cancel(),
      ])
      expect(duplicate.data).toEqual(data)
      let progress = data
      if (reason !== "cancel") {
        const stored =
          reason === "worker loss"
            ? snapshot
            : {
                ...(snapshot as AccountKeyRepairProgress),
                state: ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled,
                finishedAt:
                  reason === "older worker cancellation" ? 123 : undefined,
              }
        mocks.storageMap.set(REPAIR_PROGRESS_STORAGE_KEY, stored)
        vi.resetModules()
        const restarted = await loadRepair()
        const loading = restarted.accountKeyRepairRunner.getProgress()
        const started = restarted.accountKeyRepairRunner.start()
        progress = await loading
        await expect(started).rejects.toThrow("repair_interrupted")
        expect(await restarted.accountKeyRepairRunner.getProgress()).toEqual(
          progress,
        )
        await expect(restarted.accountKeyRepairRunner.start()).rejects.toThrow(
          "repair_interrupted",
        )
        await expect(
          restarted.accountKeyRepairRunner.start({
            replaceUncertainJobId: "unrelated",
          }),
        ).rejects.toThrow("repair_interrupted")
        expect(await restarted.accountKeyRepairRunner.getProgress()).toEqual(
          progress,
        )
        if (reason !== "worker loss") {
          expect(progress.finishedAt).toEqual(
            reason === "older worker cancellation" ? 123 : expect.any(Number),
          )
          expect(progress.pendingWrites).toEqual([])
          vi.resetModules()
          const again = await loadRepair()
          expect(await again.accountKeyRepairRunner.getProgress()).toEqual(
            progress,
          )
        }
        expect(progress.interrupted).toBe(true)
      }
      expect(progress).toMatchObject({
        resumableAccounts: [{ accountId: read.id }, { accountId: queued.id }],
        results: [
          { accountId: done.id },
          {
            accountId: write.id,
            accountName: write.site_name,
            interruptedWrite: true,
            outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Failed,
            failure: { code: RESOURCE_FAILURE_CODES.MutationStateUncertain },
          },
        ],
        summary: { failed: 1 },
      })
      expect(progress.results[1]?.timedOut).toBeUndefined()
      await expect(
        accountKeyRepairRunner.start({
          sourceJobId: progress.jobId,
          accountIds: [write.id],
        }),
      ).rejects.toThrow("stale_repair_selection")
      if (reason === "worker loss") {
        const restarted = await loadRepair()
        mocks.safeRandomUUID.mockReturnValue("explicit-new")
        const admitted = await restarted.accountKeyRepairRunner.start({
          replaceUncertainJobId: progress.jobId,
          accountIds: [done.id],
        })
        expect(admitted.jobId).toBe("explicit-new")
        await waitForStoredState(ACCOUNT_KEY_REPAIR_JOB_STATES.Completed)
      }
      if (reason === "cancel") {
        await expect(
          accountKeyRepairRunner.start({ accountIds: [read.id] }),
        ).rejects.toThrow("repair_interrupted")
        expect(await accountKeyRepairRunner.getProgress()).toEqual(progress)
      }
      if (reason === "cancel") {
        mocks.safeRandomUUID.mockReturnValue("next")
        mocks.sessionsByAccountId.set(
          read.id,
          createSession({
            inspect: async () => ({ requirements: [], items: [] }),
            provision: vi.fn(),
          }),
        )
        const begun = await accountKeyRepairRunner.start({
          sourceJobId: progress.jobId,
          accountIds: [read.id],
        })
        expect(begun.results).toMatchObject([
          { accountId: write.id, interruptedWrite: true },
        ])
        const complete = await waitForStoredState(
          ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
        )
        expect(complete).toMatchObject({
          results: [
            { accountId: write.id, interruptedWrite: true },
            { accountId: read.id },
          ],
          summary: { failed: 1 },
          totals: {
            enabledAccounts: 2,
            eligibleAccounts: 2,
            processedAccounts: 2,
          },
        })
      }
      expect(provision).toHaveBeenCalledOnce()
    },
  )

  it("can retry an identified failure without a saved unfinished list or name-sync choice", async () => {
    const account = buildRepairAccount("failed", SITE_TYPES.NEW_API)
    mocks.getAllAccounts.mockResolvedValue([account])
    const { accountKeyRepairRunner: runner } = await loadRepair()
    await runner.start()
    const first = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )
    const legacy = { ...first }
    delete legacy.resumableAccounts
    delete legacy.renameAutoTemplateTokens
    mocks.storageMap.set(REPAIR_PROGRESS_STORAGE_KEY, legacy)
    vi.resetModules()
    const { accountKeyRepairRunner: restarted } = await loadRepair()
    mocks.safeRandomUUID.mockReturnValue("retry")
    const rename = vi.fn()
    mocks.sessionsByAccountId.set(account.id, renameSession(account.id, rename))
    await restarted.start({
      sourceJobId: first.jobId,
      accountIds: [account.id],
      renameAutoTemplateTokens: true,
    })
    const done = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )
    expect(done.resumableAccounts).toEqual([])
    expect(done.summary.complete).toBe(1)
    expect(rename).not.toHaveBeenCalled()
  })

  it("keeps unfinished reads available when retrying just the failures", async () => {
    const { accountKeyRepairRunner: runner } = await loadRepair()
    const read = buildRepairAccount("read", SITE_TYPES.NEW_API)
    const failed = buildRepairAccount("failed", SITE_TYPES.NEW_API)
    mocks.getAllAccounts.mockResolvedValue([read, failed])
    const slow = createDeferred<AccountKeyResourceSession>()
    mocks.openKeyResources.mockImplementationOnce(() => slow.promise)
    const source = await runner.start()
    await vi.waitFor(() =>
      expect(mocks.storageMap.get(REPAIR_PROGRESS_STORAGE_KEY)).toMatchObject({
        results: [{ accountId: failed.id }],
      }),
    )
    await runner.cancel()
    mocks.safeRandomUUID.mockReturnValue("retry-only")
    mocks.sessionsByAccountId.set(
      failed.id,
      createSession({
        inspect: async () => ({ requirements: [], items: [] }),
        provision: vi.fn(),
      }),
    )
    const retry = await runner.start({
      accountIds: [failed.id],
      sourceJobId: source.jobId,
      renameAutoTemplateTokens: false,
    })
    expect(getRepairRetryTargets([read.id], [read], retry).resumeIds).toEqual(
      [],
    )
    expect(retry.resumableAccounts).toEqual(
      expect.arrayContaining([expect.objectContaining({ accountId: read.id })]),
    )
    const completed = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )
    expect(completed.totals.enabledAccounts).toBe(1)
    expect(
      getRepairRetryTargets([read.id], [read], completed).resumeIds,
    ).toEqual([read.id])
    expect(completed.resumableAccounts).toMatchObject([{ accountId: read.id }])
    expect(mocks.openKeyResources).toHaveBeenCalledTimes(3)
    mocks.safeRandomUUID.mockReturnValue("recover-read")
    await runner.start({
      accountIds: [read.id],
      sourceJobId: completed.jobId,
      renameAutoTemplateTokens: true,
    })
    const resumed = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )
    expect(resumed.resumableAccounts).toEqual([])
    expect(resumed.renameAutoTemplateTokens).toBe(true)
    expect(mocks.openKeyResources).toHaveBeenCalledTimes(4)
  })

  it("queues only selected targets and preserves omitted reads through another stop", async () => {
    const accounts = ["one", "two"].map((id) =>
      buildRepairAccount(id, SITE_TYPES.NEW_API),
    )
    mocks.getAllAccounts.mockResolvedValue(accounts)
    const stall = () => new Promise<never>(() => {})
    mocks.openKeyResources
      .mockImplementationOnce(stall)
      .mockImplementationOnce(stall)
    const { accountKeyRepairRunner: runner } = await loadRepair()
    const source = await runner.start()
    await vi.waitFor(() =>
      expect(mocks.openKeyResources).toHaveBeenCalledTimes(2),
    )
    await runner.cancel()
    mocks.safeRandomUUID.mockReturnValue("successor")
    const gate = createDeferred<boolean>()
    mocks.resetRepairCreatedRuntimeSecrets.mockReturnValueOnce(gate.promise)
    try {
      await runner.start({
        sourceJobId: source.jobId,
        accountIds: ["two"],
        renameAutoTemplateTokens: false,
      })
      const stored = await waitForStoredState(
        ACCOUNT_KEY_REPAIR_JOB_STATES.Running,
      )
      expect(stored.resumableAccounts).toMatchObject([
        { accountId: "two" },
        { accountId: "one" },
      ])
      expect(stored.totals.enabledAccounts).toBe(1)
      expect(mocks.openKeyResources).toHaveBeenCalledTimes(2)
    } finally {
      gate.resolve(true)
      await runner.cancel()
    }
    vi.resetModules()
    const { accountKeyRepairRunner: restarted } = await loadRepair()
    const allowed = vi.fn().mockResolvedValue({
      certainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
      value: undefined,
    })
    const denied = vi.fn()
    mocks.sessionsByAccountId.set("one", renameSession("one", allowed))
    mocks.sessionsByAccountId.set("two", renameSession("two", denied))
    mocks.safeRandomUUID.mockReturnValue("both")
    await restarted.start({
      sourceJobId: "successor",
      accountIds: ["one", "two"],
      renameAutoTemplateTokens: true,
    })
    const done = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )
    expect(done.resumableAccounts).toEqual([])
    expect(allowed).toHaveBeenCalledOnce()
    expect(denied).not.toHaveBeenCalled()
  })

  it("binds recovery to the latest job and the original account before opening a session", async () => {
    const account = buildRepairAccount("saved", SITE_TYPES.NEW_API)
    mocks.getAllAccounts.mockResolvedValue([account])
    mocks.openKeyResources.mockImplementationOnce(
      () => new Promise<never>(() => {}),
    )
    const { accountKeyRepairRunner: runner } = await loadRepair()
    const first = await runner.start()
    await vi.waitFor(() =>
      expect(mocks.openKeyResources).toHaveBeenCalledOnce(),
    )
    await runner.cancel()
    await expect(runner.start({ sourceJobId: first.jobId })).rejects.toThrow(
      "stale_repair_selection",
    )
    mocks.getAllAccounts.mockRejectedValueOnce(new Error("storage unavailable"))
    await expect(runner.start()).rejects.toThrow("storage unavailable")
    expect(await runner.getProgress()).toMatchObject({
      jobId: first.jobId,
      resumableAccounts: [{ accountId: account.id }],
    })
    const recovery = { sourceJobId: first.jobId, accountIds: [account.id] }
    mocks.getAllAccounts.mockRejectedValueOnce(new Error("storage unavailable"))
    await expect(runner.start(recovery)).rejects.toThrow("storage unavailable")
    expect((await runner.getProgress()).jobId).toBe(first.jobId)
    for (const edited of [
      {
        ...account,
        account_info: { ...account.account_info, id: "replacement" },
      },
      { ...account, site_url: account.site_url + "/different-deployment" },
      { ...account, site_url: "https://other.invalid" },
      { ...account, site_type: SITE_TYPES.VELOERA },
      { ...account, disabled: true },
    ]) {
      mocks.getAllAccounts.mockResolvedValue([edited])
      await expect(runner.start(recovery)).rejects.toThrow(
        "stale_repair_selection",
      )
    }
    expect(mocks.openKeyResources).toHaveBeenCalledOnce()
    mocks.safeRandomUUID.mockReturnValue("second")
    mocks.getAllAccounts.mockResolvedValue([account])
    const slowRecovery = createDeferred<SiteAccount[]>()
    mocks.getAllAccounts.mockReturnValueOnce(slowRecovery.promise)
    const delayed = runner.start(recovery)
    const successor = await runner.start(recovery)
    slowRecovery.resolve([account])
    await expect(delayed).rejects.toThrow("stale_repair_selection")
    expect(successor.resumableAccounts).toMatchObject([
      { accountId: account.id },
    ])
    const second = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )
    expect(second.summary.failed).toBe(1)
    await expect(runner.start(recovery)).rejects.toThrow(
      "stale_repair_selection",
    )
    await expect(
      runner.start({ sourceJobId: second.jobId, accountIds: ["other"] }),
    ).rejects.toThrow("stale_repair_selection")
    expect(mocks.openKeyResources).toHaveBeenCalledTimes(2)
    mocks.safeRandomUUID.mockReturnValue("third")
    await runner.start({ ...recovery, sourceJobId: second.jobId })
    await waitForStoredState(ACCOUNT_KEY_REPAIR_JOB_STATES.Completed)
    expect(mocks.openKeyResources).toHaveBeenCalledTimes(3)
  })

  it("can immediately start another check after cancelling a non-cooperative open", async () => {
    const account = buildRepairAccount("slow", SITE_TYPES.NEW_API)
    mocks.getAllAccounts.mockResolvedValue([account])
    mocks.openKeyResources.mockImplementationOnce(
      () => new Promise<never>(() => {}),
    )
    const { accountKeyRepairRunner } = await loadRepair()
    await accountKeyRepairRunner.start()
    await vi.waitFor(() =>
      expect(mocks.openKeyResources).toHaveBeenCalledOnce(),
    )
    await accountKeyRepairRunner.cancel()
    mocks.safeRandomUUID.mockReturnValue("retry")
    expect(await accountKeyRepairRunner.start()).toMatchObject({
      jobId: "retry",
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Running,
    })
    await waitForStoredState(ACCOUNT_KEY_REPAIR_JOB_STATES.Completed)
  })

  it("does not resave a rejected result after cancellation", async () => {
    const account = buildRepairAccount("pending-save", SITE_TYPES.NEW_API)
    mocks.getAllAccounts.mockResolvedValue([account])
    mocks.sessionsByAccountId.set(
      account.id,
      createSession({
        inspect: async () => ({ requirements: [], items: [] }),
        provision: vi.fn(),
      }),
    )
    mocks.captureRepairCreatedRuntimeSecrets.mockImplementationOnce(
      async () => {
        mocks.blockNextStorageSet()
        mocks.rejectNextStorageSet()
        return true
      },
    )
    const { accountKeyRepairRunner: runner } = await loadRepair()
    await runner.start()
    await vi.waitFor(() => expect(mocks.pendingStorageSets).toHaveLength(1))
    const done = getRunCompletion(runner)
    const cancel = runner.cancel()
    mocks.resolveNextStorageSet()
    await Promise.all([done, cancel])
    expect(await runner.getProgress()).toMatchObject({
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled,
      results: [],
    })
  })

  it("does not append a result after cancellation during local result capture", async () => {
    const account = buildRepairAccount("capture", SITE_TYPES.NEW_API)
    mocks.getAllAccounts.mockResolvedValue([account])
    mocks.sessionsByAccountId.set(
      account.id,
      createSession({
        inspect: async () => ({ requirements: [], items: [] }),
        provision: vi.fn(),
      }),
    )
    const { promise: gate, resolve: release } = createDeferred<void>()
    mocks.captureRepairCreatedRuntimeSecrets.mockImplementationOnce(
      async () => {
        await gate
        return true
      },
    )
    const { accountKeyRepairRunner } = await loadRepair()
    await accountKeyRepairRunner.start()
    await vi.waitFor(() =>
      expect(mocks.captureRepairCreatedRuntimeSecrets).toHaveBeenCalledOnce(),
    )
    const done = getRunCompletion(accountKeyRepairRunner)
    await accountKeyRepairRunner.cancel()
    release()
    await done
    expect((await accountKeyRepairRunner.getProgress()).results).toEqual([])
  })

  it("cancels an in-flight reconciliation without recording a late result", async () => {
    const { promise: inspectGate, resolve: releaseInspect } =
      createDeferred<void>()
    const account = buildRepairAccount("cancelled", SITE_TYPES.NEW_API)
    mocks.sessionsByAccountId.set(
      account.id,
      createSession({
        inspect: vi.fn(async () => {
          await inspectGate
          return { requirements: [], items: [] }
        }),
        provision: vi.fn(),
      }),
    )
    mocks.getAllAccounts.mockResolvedValue([account])

    const { accountKeyRepairRunner } = await loadRepair()
    await accountKeyRepairRunner.start()
    await vi.waitFor(() => expect(mocks.openKeyResources).toHaveBeenCalled())
    const runCompletion = getRunCompletion(accountKeyRepairRunner)
    await expect(accountKeyRepairRunner.cancel()).resolves.toMatchObject({
      success: true,
      data: { state: ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled },
    })
    releaseInspect()
    await runCompletion
    await vi.waitFor(async () => {
      const progress = await accountKeyRepairRunner.getProgress()
      expect(progress.state).toBe(ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled)
      expect(progress.results).toEqual([])
    })
  })

  it.each(["resolve", "reject"])(
    "does not reconcile or report failure when cancellation lands before native resource opening settles by %s",
    async (settlement) => {
      const account = buildRepairAccount("cancelled-open", SITE_TYPES.NEW_API)
      const { promise: openGate, resolve: releaseOpen } = createDeferred<void>()
      const inspect = vi.fn()
      mocks.getAllAccounts.mockResolvedValue([account])
      mocks.openKeyResources.mockImplementationOnce(async () => {
        await openGate
        if (settlement === "reject")
          throw new Error("Opening failed after cancellation")
        return createSession({ inspect, provision: vi.fn() })
      })

      const { accountKeyRepairRunner } = await loadRepair()
      await accountKeyRepairRunner.start()
      await vi.waitFor(() =>
        expect(mocks.openKeyResources).toHaveBeenCalledOnce(),
      )
      const runCompletion = getRunCompletion(accountKeyRepairRunner)
      await accountKeyRepairRunner.cancel()
      releaseOpen()
      await runCompletion

      await vi.waitFor(async () => {
        const progress = await accountKeyRepairRunner.getProgress()
        expect(progress.state).toBe(ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled)
        expect(progress.results).toEqual([])
      })
      expect(inspect).not.toHaveBeenCalled()
    },
  )

  it("rolls back failed persistence and recovers the serialized storage queue", async () => {
    mocks.rejectNextStorageSet()
    const { accountKeyRepairRunner } = await loadRepair()

    await expect(accountKeyRepairRunner.start()).rejects.toThrow(
      "storage write failed",
    )
    await expect(accountKeyRepairRunner.getProgress()).resolves.toMatchObject({
      jobId: "idle",
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Idle,
    })

    await vi.waitFor(async () => {
      const progress = await accountKeyRepairRunner.start()
      expect(progress.jobId).toBe("job-123")
    })
    await waitForStoredState(ACCOUNT_KEY_REPAIR_JOB_STATES.Completed)
  })

  it("terminalizes a current-schema running snapshot after a cold start", async () => {
    mocks.storageMap.set(
      REPAIR_PROGRESS_STORAGE_KEY,
      createProgress({
        jobId: "stale-running",
        state: ACCOUNT_KEY_REPAIR_JOB_STATES.Running,
      }),
    )
    const { accountKeyRepairRunner } = await loadRepair()

    await expect(accountKeyRepairRunner.getProgress()).resolves.toMatchObject({
      jobId: "stale-running",
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled,
      interrupted: true,
      finishedAt: expect.any(Number),
    })
    expect(mocks.resetRepairCreatedRuntimeSecrets).toHaveBeenCalledWith(
      "stale-running",
    )
  })

  it.each([false, true])(
    "deletes exact invalid refs serially and preserves failures (linked cleanup: %s)",
    async (cleanupLinkedChannels) => {
      mocks.prepareCleanup.mockResolvedValue({ id: "pending-task" })
      mocks.finishCleanup.mockResolvedValue(undefined)
      const account = buildRepairAccount("account-1", SITE_TYPES.NEW_API, {
        site_url: "https://account.example.invalid/path",
      })
      const resources = ["applied", "rejected", "uncertain"].map(
        (resourceId) => ({
          accountId: "account-1",
          accountName: "Example Account",
          siteType: SITE_TYPES.NEW_API,
          siteUrlOrigin: "https://account.example.invalid",
          ref: createRef("account-1", resourceId),
          displayLabel: `Key ${resourceId}`,
          groupLabel: "Retired",
          reason: "orphaned-placement",
        }),
      )
      let activeDeletions = 0
      let maxActiveDeletions = 0
      const deleteResource = vi.fn(async (ref: AccountKeyResourceRef) => {
        activeDeletions++
        maxActiveDeletions = Math.max(maxActiveDeletions, activeDeletions)
        try {
          await new Promise<void>((resolve) => setTimeout(resolve, 0))
          if (ref.resourceId === "rejected")
            throw new AccountKeyResourceError({
              code: RESOURCE_FAILURE_CODES.UpstreamRejected,
            })
          if (ref.resourceId === "uncertain")
            throw new AccountKeyResourceError({
              code: RESOURCE_FAILURE_CODES.MutationStateUncertain,
            })
        } finally {
          activeDeletions--
        }
      })
      const openCollection = vi.fn(async () => ({
        delete: deleteResource,
        get: vi.fn(async () => ({
          runtimeKey: { baseUrl: "https://key.example.invalid/v1" },
        })),
      }))
      mocks.sessionsByAccountId.set(account.id, {
        ...createSession(),
        openCollection,
        runtimeKey: {
          resolve: vi.fn(async () => ({
            kind: "resolved",
            secret: "source-key",
          })),
        },
      })
      mocks.getAllAccounts.mockResolvedValue([account])
      mocks.storageMap.set(
        REPAIR_PROGRESS_STORAGE_KEY,
        createProgress({
          results: [
            {
              accountId: account.id,
              accountName: "Example Account",
              siteType: account.site_type,
              siteUrlOrigin: "https://account.example.invalid",
              outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Covered,
              requirementResults: [],
              createdRefs: [],
              invalidResources: resources,
              renameResults: [],
              finishedAt: 1,
            },
          ],
          summary: { ...createEmptySummary(), invalidResources: 3 },
        }),
      )
      const { deleteInvalidAccountKeyResources } = await loadRepair()

      const response = await deleteInvalidAccountKeyResources({
        resources,
        cleanupLinkedChannels,
      })

      expect(response.data.results.map(({ outcome }) => outcome)).toEqual([
        "applied",
        "rejected",
        "uncertain",
      ])
      expect(maxActiveDeletions).toBe(1)
      expect(activeDeletions).toBe(0)
      expect(mocks.prepareCleanup).toHaveBeenCalledTimes(
        cleanupLinkedChannels ? 3 : 0,
      )
      if (cleanupLinkedChannels)
        expect(mocks.finishCleanup).toHaveBeenCalledWith({ id: "pending-task" })
      if (cleanupLinkedChannels)
        expect(mocks.prepareCleanup).toHaveBeenCalledWith(
          expect.objectContaining({
            baseUrl: "https://key.example.invalid",
          }),
        )
      expect(deleteResource).toHaveBeenNthCalledWith(
        1,
        atIndex(resources, 0).ref,
        {
          signal: expect.any(AbortSignal),
        },
      )
      expect(deleteResource).toHaveBeenNthCalledWith(
        2,
        atIndex(resources, 1).ref,
        {
          signal: expect.any(AbortSignal),
        },
      )
      expect(deleteResource).toHaveBeenNthCalledWith(
        3,
        atIndex(resources, 2).ref,
        {
          signal: expect.any(AbortSignal),
        },
      )
      expect(openCollection).toHaveBeenCalledTimes(3)
      expect(openCollection).toHaveBeenCalledWith("default", {
        signal: expect.any(AbortSignal),
      })
      expect(mocks.openKeyResources).toHaveBeenCalledWith(expect.any(Object), {
        signal: expect.any(AbortSignal),
      })

      const progress = mocks.storageMap.get(
        REPAIR_PROGRESS_STORAGE_KEY,
      ) as AccountKeyRepairProgress
      expect(atIndex(progress.results, 0).invalidResources).toEqual(
        resources.slice(1),
      )
      expect(progress.summary).toMatchObject({
        invalidResources: 2,
        deleteApplied: 1,
        deleteRejected: 1,
        deleteUncertain: 1,
      })
    },
  )

  it.each(["delete", "resolve", "unavailable", "unsupported"])(
    "bounds stalled invalid-resource %s operations",
    async (stage) => {
      vi.useFakeTimers()
      try {
        const account = buildRepairAccount("account-1", SITE_TYPES.NEW_API, {
          site_url: "https://account.example.invalid/path",
        })
        const resource = {
          accountId: "account-1",
          accountName: "Example Account",
          siteType: SITE_TYPES.NEW_API,
          siteUrlOrigin: "https://account.example.invalid",
          ref: createRef("account-1", "timed-out"),
          displayLabel: "Timed-out key",
          groupLabel: "Retired",
          reason: "orphaned-placement",
        }
        const stalled = vi.fn(
          (_ref: AccountKeyResourceRef, _options: { signal: AbortSignal }) =>
            new Promise<void>(() => {}),
        )
        const deleteResource = stage === "delete" ? stalled : vi.fn()
        mocks.sessionsByAccountId.set(account.id, {
          ...createSession(),
          ...(stage === "resolve"
            ? { runtimeKey: { resolve: stalled } }
            : stage === "unavailable"
              ? {
                  runtimeKey: {
                    resolve: vi.fn().mockResolvedValue({ kind: "unavailable" }),
                  },
                }
              : {}),
          openCollection: vi.fn(async () => ({
            delete: deleteResource,
            get: vi.fn(async () => ({ runtimeKey: {} })),
          })),
        })
        mocks.getAllAccounts.mockResolvedValue([account])
        mocks.storageMap.set(
          REPAIR_PROGRESS_STORAGE_KEY,
          createProgress({
            results: [
              {
                accountId: account.id,
                accountName: "Example Account",
                siteType: account.site_type,
                siteUrlOrigin: "https://account.example.invalid",
                outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Covered,
                requirementResults: [],
                createdRefs: [],
                invalidResources: [resource],
                renameResults: [],
                finishedAt: 1,
              },
            ],
            summary: { ...createEmptySummary(), invalidResources: 1 },
          }),
        )
        const { deleteInvalidAccountKeyResources } = await loadRepair()

        const responsePromise = deleteInvalidAccountKeyResources({
          resources: [resource],
          cleanupLinkedChannels: stage !== "delete",
        })
        if (stage === "unavailable" || stage === "unsupported") {
          await expect(responsePromise).resolves.toMatchObject({
            data: {
              results: [
                { outcome: "rejected", failure: { code: "unavailable" } },
              ],
            },
          })
          expect(deleteResource).not.toHaveBeenCalled()
          return
        }
        await vi.advanceTimersByTimeAsync(0)
        expect(stalled).toHaveBeenCalledOnce()
        expect(stalled).toHaveBeenCalledWith(resource.ref, {
          signal: expect.any(AbortSignal),
        })
        await vi.advanceTimersByTimeAsync(30_000)
        expect(atIndex(stalled.mock.calls, 0)[1].signal.aborted).toBe(true)
        if (stage === "resolve") expect(deleteResource).not.toHaveBeenCalled()

        await expect(responsePromise).resolves.toMatchObject({
          data: {
            results: [
              {
                outcome: ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Uncertain,
                failure: {
                  code: RESOURCE_FAILURE_CODES.MutationStateUncertain,
                },
              },
            ],
          },
        })
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("returns an authorized deletion without updating a successor that resumed while it was pending", async () => {
    const account = buildRepairAccount("account-1", SITE_TYPES.NEW_API)
    const read = buildRepairAccount("reading", SITE_TYPES.NEW_API)
    const resource = {
      accountId: account.id,
      accountName: account.site_name,
      siteType: account.site_type,
      siteUrlOrigin: account.site_url,
      ref: createRef(account.id, "invalid"),
      reason: "orphaned-placement",
    }
    const identity = {
      accountId: account.id,
      siteType: account.site_type,
      siteUrlOrigin: account.site_url,
      siteUrlPath: "/",
      userId: String(account.account_info.id),
    }
    const source = createProgress({
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled,
      resumableAccounts: [
        {
          ...identity,
          accountId: read.id,
          siteUrlOrigin: read.site_url,
          userId: String(read.account_info.id),
        },
      ],
      results: [
        {
          ...identity,
          accountName: account.site_name,
          outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Covered,
          requirementResults: [],
          createdRefs: [],
          invalidResources: [resource],
          renameResults: [],
          finishedAt: 1,
        },
      ],
      summary: { ...createEmptySummary(), invalidResources: 1 },
    })
    mocks.storageMap.set(REPAIR_PROGRESS_STORAGE_KEY, source)
    mocks.getAllAccounts.mockResolvedValue([account, read])
    const gate = createDeferred<void>()
    const remove = vi.fn(() => gate.promise)
    mocks.sessionsByAccountId.set(account.id, {
      ...createSession(),
      openCollection: vi.fn(async () => ({ delete: remove })),
    })
    const { accountKeyRepairRunner: runner } = await loadRepair()
    await expect(
      runner.deleteInvalidResources({ jobId: 1, resources: [resource] }),
    ).rejects.toThrow("invalid_resource_delete_request")
    const deletion = runner.deleteInvalidResources({
      jobId: source.jobId,
      resources: [resource],
    })
    await vi.waitFor(() => expect(remove).toHaveBeenCalledOnce())
    await runner.start({ sourceJobId: source.jobId, accountIds: [read.id] })
    const successor = await waitForStoredState(
      ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    )
    gate.resolve()
    await expect(deletion).resolves.toMatchObject({
      results: [{ outcome: "applied" }],
    })
    expect(await runner.getProgress()).toEqual(successor)
    expect(mocks.storageMap.get(REPAIR_PROGRESS_STORAGE_KEY)).toEqual(successor)
    expect(remove).toHaveBeenCalledOnce()
    await expect(
      runner.deleteInvalidResources({
        jobId: source.jobId,
        resources: [resource],
      }),
    ).rejects.toThrow("stale_repair_selection")
    expect(remove).toHaveBeenCalledOnce()
  })

  it("rejects duplicate invalid refs before any destructive mutation", async () => {
    const resource = {
      accountId: "account-1",
      accountName: "Example Account",
      siteType: SITE_TYPES.NEW_API,
      siteUrlOrigin: "https://account.example.invalid",
      ref: createRef("account-1", "duplicate-resource"),
      reason: "orphaned-placement",
    }
    const { deleteInvalidAccountKeyResources } = await loadRepair()

    await expect(
      deleteInvalidAccountKeyResources({ resources: [resource, resource] }),
    ).rejects.toThrow("invalid_resource_delete_request")
    expect(mocks.getAllAccounts).not.toHaveBeenCalled()
    expect(mocks.openKeyResources).not.toHaveBeenCalled()
  })

  it.each([
    {
      name: "an empty resource list",
      request: { resources: [] },
    },
    {
      name: "a mismatched resource identity",
      request: {
        resources: [
          {
            accountId: "account-1",
            accountName: "Example Account",
            siteType: SITE_TYPES.NEW_API,
            siteUrlOrigin: "https://account.example.invalid",
            ref: createRef("other-account", "mismatched-resource"),
            reason: "orphaned-placement",
          },
        ],
      },
    },
  ])("rejects invalid deletion input containing $name", async ({ request }) => {
    const { deleteInvalidAccountKeyResources } = await loadRepair()

    await expect(deleteInvalidAccountKeyResources(request)).rejects.toThrow(
      "invalid_resource_delete_request",
    )
    expect(mocks.getAllAccounts).not.toHaveBeenCalled()
  })

  it("rejects stale invalid-resource rows before opening a native session", async () => {
    const account = buildRepairAccount("account-1", SITE_TYPES.NEW_API, {
      site_url: "https://account.example.invalid/path",
    })
    const currentResource = {
      accountId: account.id,
      accountName: "Example Account",
      siteType: account.site_type,
      siteUrlOrigin: "https://account.example.invalid",
      ref: createRef(account.id, "current-resource"),
      reason: "orphaned-placement",
    }
    const staleResource = {
      ...currentResource,
      ref: createRef(account.id, "stale-resource"),
    }
    mocks.getAllAccounts.mockResolvedValue([account])
    mocks.storageMap.set(
      REPAIR_PROGRESS_STORAGE_KEY,
      createProgress({
        results: [
          {
            accountId: account.id,
            accountName: "Example Account",
            siteType: account.site_type,
            siteUrlOrigin: currentResource.siteUrlOrigin,
            outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Covered,
            requirementResults: [],
            createdRefs: [],
            invalidResources: [currentResource],
            renameResults: [],
            finishedAt: 1,
          },
        ],
        summary: { ...createEmptySummary(), invalidResources: 1 },
      }),
    )
    const { deleteInvalidAccountKeyResources } = await loadRepair()

    await expect(
      deleteInvalidAccountKeyResources({ resources: [staleResource] }),
    ).resolves.toMatchObject({
      data: {
        results: [
          {
            resource: staleResource,
            outcome: ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Rejected,
            failure: { code: RESOURCE_FAILURE_CODES.ValidationFailed },
          },
        ],
      },
    })
    expect(mocks.openKeyResources).not.toHaveBeenCalled()
  })

  it("preserves an unexpected deletion error message for the affected user", async () => {
    const account = buildRepairAccount("account-1", SITE_TYPES.NEW_API, {
      site_url: "https://account.example.invalid/path",
    })
    const resource = {
      accountId: account.id,
      accountName: "Example Account",
      siteType: account.site_type,
      siteUrlOrigin: "https://account.example.invalid",
      ref: createRef(account.id, "unexpected-failure"),
      reason: "orphaned-placement",
    }
    mocks.sessionsByAccountId.set(account.id, {
      ...createSession(),
      openCollection: vi.fn(async () => ({
        delete: vi.fn(async () => {
          throw new Error("provider rejected the request")
        }),
      })),
    })
    mocks.getAllAccounts.mockResolvedValue([account])
    mocks.storageMap.set(
      REPAIR_PROGRESS_STORAGE_KEY,
      createProgress({
        results: [
          {
            accountId: account.id,
            accountName: resource.accountName,
            siteType: account.site_type,
            siteUrlOrigin: resource.siteUrlOrigin,
            outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Covered,
            requirementResults: [],
            createdRefs: [],
            invalidResources: [resource],
            renameResults: [],
            finishedAt: 1,
          },
        ],
        summary: { ...createEmptySummary(), invalidResources: 1 },
      }),
    )
    const { deleteInvalidAccountKeyResources } = await loadRepair()

    await expect(
      deleteInvalidAccountKeyResources({ resources: [resource] }),
    ).resolves.toMatchObject({
      data: {
        results: [
          {
            outcome: ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Rejected,
            failure: {
              code: RESOURCE_FAILURE_CODES.Unexpected,
              message: "provider rejected the request",
            },
          },
        ],
      },
    })
  })

  it("marks the job failed without provider access if saving queue progress fails", async () => {
    const account = buildRepairAccount("pending", SITE_TYPES.NEW_API)
    mocks.getAllAccounts.mockResolvedValue([account])
    mocks.resetRepairCreatedRuntimeSecrets.mockImplementationOnce(async () => {
      mocks.rejectNextStorageSet()
      return true
    })
    const { accountKeyRepairRunner: runner } = await loadRepair()
    await runner.start()
    expect(
      await waitForStoredState(ACCOUNT_KEY_REPAIR_JOB_STATES.Failed),
    ).toMatchObject({
      lastError: "storage write failed",
      resumableAccounts: [{ accountId: account.id }],
    })
    expect(mocks.openKeyResources).not.toHaveBeenCalled()
  })

  it("marks the job failed when account loading throws", async () => {
    mocks.getAllAccounts.mockRejectedValue(new Error("storage unavailable"))
    const { startAccountKeyRepair } = await loadRepair()

    await startAccountKeyRepair()
    await expect(
      waitForStoredState(ACCOUNT_KEY_REPAIR_JOB_STATES.Failed),
    ).resolves.toMatchObject({
      lastError: "storage unavailable",
    })
  })
})
