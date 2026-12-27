import { beforeEach, describe, expect, it, vi } from "vitest"

import { Storage } from "@plasmohq/storage"

import { SITE_TYPES } from "~/constants/siteType"
import {
  actOnAddJob,
  forgetAddJobs,
  readAddJobs,
  updateAddJob,
} from "~/services/accounts/accountKeyAutoProvisioning/addJobs"
import {
  provisioningUnavailable,
  withProvisioningLock,
} from "~/services/accounts/accountKeyAutoProvisioning/provisioningLock"
import {
  checkAddJobBeforeRepair,
  createRepairAdmission,
} from "~/services/accounts/accountKeyAutoProvisioning/repairGuard"
import { resumeAddJobs } from "~/services/accounts/accountKeyAutoProvisioning/runAddJobs"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { accountPresentation } from "~/services/accounts/accountStorage/accountPresentation"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { accountRequestIdentityFingerprint } from "~/services/accounts/identity/accountIdentity"
import { prepareAccountKeyProvisioning } from "~/services/accounts/keys/accountKeyProvisioning"
import { createAccountKeyResourceCreatedRuntimeSecret } from "~/services/accounts/keys/createdRuntimeSecret"
import { INVENTORY_SECRET_AVAILABILITIES } from "~/services/apiAdapters/contracts/inventorySecret"
import { apiCredentialProfilesStorage } from "~/services/apiCredentialProfiles/storage/profiles"
import { ACCOUNT_KEY_AUTO_PROVISIONING_STORAGE_KEYS as keys } from "~/services/core/storageKeys"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import {
  ADD_JOB_ACTIONS as Action,
  ACCOUNT_KEY_AUTO_PROVISION_MODES as Modes,
  ADD_JOB_STATUSES as Status,
} from "~/types/accountKeyAutoProvisioning"
import * as browserStorage from "~/utils/browser/storage"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock("~/services/accounts/keys/accountKeyProvisioning", () => ({
  prepareAccountKeyProvisioning: vi.fn(),
}))
const storage = new Storage({ area: "local" })
const prepare = vi.fn<typeof prepareAccountKeyProvisioning>()
// Model transport admission separately from the adapter's initial inventory reads.
vi.mocked(prepareAccountKeyProvisioning).mockImplementation(
  async (account, mode, options) => {
    const plan = await prepare(account, mode, options)
    return {
      ...plan,
      entries: plan.entries.map((entry) => ({
        ...entry,
        create: async () => {
          await options?.beforeMutationDispatch?.()
          return entry.create()
        },
      })),
    }
  },
)
const add = async () =>
  (
    await accountMutations.addAccountWithProvisioning(
      buildSiteAccount({ site_type: SITE_TYPES.NEW_API }),
      Modes.AllGroups,
    )
  ).accountId
const oneTime = (accountId: string) =>
  createAccountKeyResourceCreatedRuntimeSecret({
    ref: {
      accountId,
      siteType: SITE_TYPES.NEW_API,
      scopeKey: "account",
      resourceId: "42",
    },
    displayName: "test",
    credential: {
      accountName: "example",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://example.com",
      tagIds: [],
    },
    secret: "fixture-generated-value",
  })
describe("adding an account with background key creation", () => {
  beforeEach(async () => {
    vi.restoreAllMocks()
    await storage.remove(keys.ADD_JOBS)
    prepare.mockReset()
  })
  /** Open the same pending group in another account page while the original is submitting. */
  async function checkDuringRepair(confirmed: boolean) {
    const id = await add()
    const account = (await accountQueries.getAccountById(id))!
    const job = await updateAddJob(id, (current) => ({
      ...current,
      status: Status.Input,
      completed: ["first"],
    }))
    const guard = await checkAddJobBeforeRepair(account, job!)
    const requestId = crypto.randomUUID()
    let background!: ReturnType<typeof createRepairAdmission>
    const operation = guard.run(async () => {
      const dispatch =
        await guard.beforeMutationDispatch!.repairHandoff!(requestId)
      background = createRepairAdmission(
        id,
        requestId,
        dispatch.repairFingerprint,
        dispatch.repairRequirementKey,
      )
      expect(await background.admit()).toBe(true)
      const [claimed] = await readAddJobs()
      await actOnAddJob(claimed!, Action.Check)
      if (!confirmed) throw new Error("Page closed")
    }, "second")
    if (confirmed) await operation
    else await expect(operation).rejects.toThrow("Page closed")
    return { id, background }
  }

  it.each([Status.Checking, Status.Uncertain])(
    "restores unsent input when the reopened page is %s",
    async (status) => {
      const { background } = await checkDuringRepair(false)
      prepare.mockResolvedValue({ coveredCount: 0, entries: [] })
      if (status === Status.Uncertain) await resumeAddJobs()
      expect((await readAddJobs())[0]?.status).toBe(status)
      await background.release()
      await resumeAddJobs()
      const [result] = await readAddJobs()
      expect(result).toMatchObject({
        status: Status.Input,
        completed: ["first"],
      })
      expect(result?.pending).toBeUndefined()
      expect(result?.repairClaim).toBeUndefined()
    },
  )

  it.each([
    { repairClaim: "newer" },
    { pending: "third" },
    { identityFingerprint: "other" },
    { fingerprint: "replaced" },
  ])("ignores a late non-delivery after replacement %j", async (change) => {
    const { id, background } = await checkDuringRepair(false)
    const replacement = await updateAddJob(id, (current) => ({
      ...current,
      status: Status.Uncertain,
      ...change,
    }))
    await background.release()
    expect(await readAddJobs()).toEqual([replacement])
  })

  it("ignores stale list actions and empty cleanup", async () => {
    await add()
    const [queued] = await readAddJobs()
    await actOnAddJob({ ...queued!, fingerprint: "old" }, Action.Stop)
    await actOnAddJob(queued!, Action.Dismiss)
    await forgetAddJobs(new Set())
    expect(await readAddJobs()).toEqual([queued])
    await actOnAddJob(queued!, Action.Stop)
    await actOnAddJob(queued!, Action.Stop)
    await actOnAddJob(queued!, Action.Dismiss)
    expect((await readAddJobs())[0]?.status).toBe(Status.Stopped)
  })

  it("rejects concurrent local repairs without Web Locks", async () => {
    vi.stubGlobal("navigator", {})
    try {
      await withProvisioningLock("busy", async () => {
        await expect(
          withProvisioningLock("busy", async () => true),
        ).rejects.toThrow()
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("ignores stale editors and prevents resubmitting completed requirements", async () => {
    const id = await add()
    const account = (await accountQueries.getAccountById(id))!
    const job = await updateAddJob(id, (current) => ({
      ...current,
      status: Status.Input,
      completed: ["first"],
    }))
    await expect(
      checkAddJobBeforeRepair(account, { ...job!, updatedAt: 0 }),
    ).rejects.toThrow()
    const guard = await checkAddJobBeforeRepair(account, job!)
    const write = vi.fn()
    await expect(guard.run(write, "first")).rejects.toThrow()
    await expect(guard.run(write)).rejects.toThrow()
    expect(write).not.toHaveBeenCalled()
    const requestId = crypto.randomUUID()
    const handoff =
      await guard.beforeMutationDispatch!.repairHandoff!(requestId)
    for (const [owner, request] of [
      [id, requestId],
      [id, undefined],
      [undefined, requestId],
    ]) {
      const receiver = createRepairAdmission(
        owner,
        request,
        handoff.repairFingerprint,
        undefined,
      )
      expect(await receiver.admit()).toBe(false)
    }
  })

  it("restores a direct rejection and permits a corrected submission", async () => {
    const id = await add()
    const account = (await accountQueries.getAccountById(id))!
    const job = await updateAddJob(id, (current) => ({
      ...current,
      status: Status.Input,
    }))
    const guard = await checkAddJobBeforeRepair(account, job!)
    await expect(
      guard.run(async () => {
        await guard.beforeMutationDispatch!()
        throw provisioningUnavailable()
      }, "first"),
    ).rejects.toThrow()
    expect((await readAddJobs())[0]?.status).toBe(Status.Input)
    await guard.run(async () => guard.beforeMutationDispatch!(), "first")
    expect((await readAddJobs())[0]?.completed).toEqual(["first"])
  })

  it("keeps a confirmed response when recording completion fails", async () => {
    const id = await add()
    const account = (await accountQueries.getAccountById(id))!
    const job = await updateAddJob(id, (current) => ({
      ...current,
      status: Status.Input,
    }))
    const guard = await checkAddJobBeforeRepair(account, job!)
    await expect(
      guard.run(async () => {
        await guard.beforeMutationDispatch!()
        vi.spyOn(browser.storage.local, "get").mockRejectedValueOnce(
          new Error("read failed"),
        )
        return "confirmed"
      }, "first"),
    ).resolves.toBe("confirmed")
    expect((await readAddJobs())[0]?.status).toBe(Status.Uncertain)
  })

  it("does not hand off a superseded local submission", async () => {
    const id = await add()
    const account = (await accountQueries.getAccountById(id))!
    const job = await updateAddJob(id, (current) => ({
      ...current,
      status: Status.Input,
    }))
    const guard = await checkAddJobBeforeRepair(account, job!)
    await expect(
      guard.run(async () => {
        await guard.beforeMutationDispatch!()
        await updateAddJob(id, (current) => ({
          ...current,
          status: Status.Verified,
          repairClaim: undefined,
        }))
        await guard.beforeMutationDispatch!.repairHandoff!(crypto.randomUUID())
      }, "first"),
    ).rejects.toThrow()
    expect((await readAddJobs())[0]?.status).toBe(Status.Verified)
  })

  it("preserves a later resolution while the check reads inventory", async () => {
    const { id } = await checkDuringRepair(false)
    prepare.mockImplementationOnce(async () => {
      await updateAddJob(id, (current) => ({
        ...current,
        status: Status.Input,
        pending: undefined,
      }))
      return { coveredCount: 1, coveredKeys: new Set(["second"]), entries: [] }
    })
    await resumeAddJobs()
    expect((await readAddJobs())[0]?.status).toBe(Status.Input)
  })

  it("ignores a superseded interrupted delivery when the session read finishes", async () => {
    const id = await add()
    await updateAddJob(id, (current) => ({
      ...current,
      status: Status.Writing,
      pending: "first",
      deliveryId: "first",
    }))
    const get = browserStorage.getSessionStorageValues
    vi.spyOn(browserStorage, "getSessionStorageValues")
      .mockImplementationOnce(get)
      .mockImplementationOnce(async () => {
        await updateAddJob(id, (current) => ({
          ...current,
          deliveryId: "newer",
        }))
        return {}
      })
    await resumeAddJobs()
    expect((await readAddJobs())[0]).toMatchObject({
      status: Status.Writing,
      deliveryId: "newer",
    })
  })

  it("preserves Stop if the in-flight request is rejected before applying", async () => {
    await add()
    const create = vi.fn().mockImplementation(async () => {
      const [writing] = await readAddJobs()
      await actOnAddJob(writing!, Action.Stop)
      throw provisioningUnavailable()
    })
    prepare.mockResolvedValue({
      coveredCount: 0,
      entries: [{ key: "first", label: "first", create }],
    })
    await resumeAddJobs()
    expect((await readAddJobs())[0]?.status).toBe(Status.Stopped)
  })

  it.each([true, false])(
    "keeps a stopped job when inspection completes (editor %s)",
    async (editor) => {
      const id = await add()
      prepare.mockImplementationOnce(async () => {
        const [queued] = await readAddJobs()
        await actOnAddJob(queued!, Action.Stop)
        return {
          coveredCount: 0,
          entries: editor
            ? [
                {
                  key: "first",
                  label: "first",
                  editor: {} as never,
                  create: vi.fn(),
                },
              ]
            : [],
        }
      })
      await resumeAddJobs()
      expect(
        (await readAddJobs()).find((job) => job.accountId === id)?.status,
      ).toBe(Status.Stopped)
    },
  )

  it("skips disabled accounts before inventory", async () => {
    const id = await add()
    await accountMutations.setAccountDisabled(id, true)
    await resumeAddJobs()
    expect(prepare).not.toHaveBeenCalled()
    expect((await readAddJobs())[0]?.status).toBe(Status.Changed)
  })

  it("reports a missing one-time response without sending again", async () => {
    await accountMutations.addAccountWithProvisioning(
      buildSiteAccount({ site_type: SITE_TYPES.AIHUBMIX }),
      Modes.Default,
    )
    const create = vi.fn().mockResolvedValue({})
    prepare.mockResolvedValue({
      coveredCount: 0,
      entries: [{ key: "default", label: "default", create }],
    })
    await resumeAddJobs()
    await resumeAddJobs()
    expect(create).toHaveBeenCalledOnce()
    expect((await readAddJobs())[0]?.status).toBe(Status.Lost)
  })

  it.each(["read", "save", "stop", "lost"] as const)(
    "recovers session delivery after %s",
    async (scenario) => {
      const id = await add()
      const capture = vi
        .spyOn(apiCredentialProfilesStorage, "captureProfile")
        .mockRejectedValueOnce(new Error("storage full"))
      const create = vi.fn().mockResolvedValue({ createdSecret: oneTime(id) })
      prepare.mockResolvedValue({
        coveredCount: 0,
        entries: [{ key: "first", label: "first", create }],
      })
      await resumeAddJobs()
      const [job] = await readAddJobs()
      expect(job?.status).toBe(Status.Temporary)
      await actOnAddJob(job!, Action.RetryCapture)
      if (scenario === "read") {
        const get = browserStorage.getSessionStorageValues
        vi.spyOn(browserStorage, "getSessionStorageValues")
          .mockImplementationOnce(get)
          .mockRejectedValueOnce(new Error("offline"))
      }
      if (scenario === "save")
        capture.mockRejectedValueOnce(new Error("still full"))
      if (scenario === "stop")
        await updateAddJob(id, (current) => ({
          ...current,
          stopRequested: true,
        }))
      if (scenario === "lost")
        await browserStorage.setSessionStorageValues({
          [keys.ADD_SECRET_PREFIX + id]: { deliveryId: "another" },
        })
      await resumeAddJobs()
      expect(create).toHaveBeenCalledOnce()
      expect((await readAddJobs())[0]?.status).toBe(
        scenario === "stop"
          ? Status.Stopped
          : scenario === "lost"
            ? Status.Lost
            : Status.Temporary,
      )
    },
  )

  it("keeps account deletion successful on a session cleanup failure", async () => {
    const id = await add()
    vi.spyOn(
      browserStorage,
      "removeSessionStorageValues",
    ).mockRejectedValueOnce(new Error("unavailable"))
    await accountMutations.deleteAccount(id)
    expect(await accountQueries.getAccountById(id)).toBeNull()
    expect(await readAddJobs()).toEqual([])
  })

  it("transfers a direct claim to its permitted browser fallback", async () => {
    const id = await add()
    const account = (await accountQueries.getAccountById(id))!
    const job = await updateAddJob(id, (current) => ({
      ...current,
      status: Status.Input,
    }))
    const guard = await checkAddJobBeforeRepair(account, job!)
    await guard.run(async () => {
      const dispatch = guard.beforeMutationDispatch!
      await dispatch()
      const requestId = crypto.randomUUID()
      const handoff = await dispatch.repairHandoff!(requestId)
      await dispatch()
      const receiver = () =>
        createRepairAdmission(
          id,
          requestId,
          handoff.repairFingerprint,
          handoff.repairRequirementKey,
        )
      expect(await receiver().admit()).toBe(true)
      expect(await receiver().admit()).toBe(false)
    }, "first")
    expect((await readAddJobs())[0]).toMatchObject({
      status: Status.Input,
      completed: ["first"],
    })
  })

  it("sweeps an orphan after deletion without an explicit second delete", async () => {
    const id = await add()
    const key = keys.ADD_SECRET_PREFIX + id
    await browserStorage.setSessionStorageValues({ [key]: oneTime(id) })
    vi.spyOn(
      browserStorage,
      "removeSessionStorageValues",
    ).mockRejectedValueOnce(new Error("busy"))
    await expect(forgetAddJobs(new Set([id]))).rejects.toThrow("busy")
    await resumeAddJobs()
    expect(
      (await browserStorage.getSessionStorageValues(key))[key],
    ).toBeUndefined()
  })

  it("retains the response when the job queue is temporarily unreadable", async () => {
    const id = await add()
    const create = vi.fn().mockResolvedValue({ createdSecret: oneTime(id) })
    vi.spyOn(
      apiCredentialProfilesStorage,
      "captureProfile",
    ).mockImplementationOnce(async () => {
      vi.spyOn(browser.storage.local, "get").mockRejectedValueOnce(
        new Error("read failed"),
      )
      throw new Error("storage full")
    })
    prepare.mockResolvedValue({
      coveredCount: 0,
      entries: [{ key: "first", label: "first", create }],
    })
    await resumeAddJobs()
    await resumeAddJobs()
    expect((await readAddJobs())[0]?.status).toBe(Status.Temporary)
    expect(create).toHaveBeenCalledOnce()
  })

  it("settles direct input on a confirmed response", async () => {
    const id = await add()
    const account = (await accountQueries.getAccountById(id))!
    const job = await updateAddJob(id, (current) => ({
      ...current,
      status: Status.Input,
    }))
    const guard = await checkAddJobBeforeRepair(account, job!)
    await guard.run(async () => {
      await guard.beforeMutationDispatch!()
      expect((await readAddJobs())[0]).toMatchObject({
        status: Status.Uncertain,
        pending: "first",
      })
    }, "first")
    expect((await readAddJobs())[0]).toMatchObject({
      status: Status.Input,
      completed: ["first"],
    })
  })

  it("keeps direct submissions pending when a response is lost", async () => {
    const id = await add()
    const account = (await accountQueries.getAccountById(id))!
    const job = await updateAddJob(id, (current) => ({
      ...current,
      status: Status.Input,
    }))
    const guard = await checkAddJobBeforeRepair(account, job!)
    await expect(
      guard.run(async () => {
        await guard.beforeMutationDispatch!()
        throw new Error("lost response")
      }, "first"),
    ).rejects.toThrow("lost response")
    expect((await readAddJobs())[0]).toMatchObject({
      status: Status.Uncertain,
      pending: "first",
    })
    await expect(checkAddJobBeforeRepair(account, job!)).rejects.toThrow()
  })

  it("offers Continue for missing groups after confirming a pending group", async () => {
    await checkDuringRepair(false)
    const create = vi.fn()
    prepare.mockResolvedValue({
      coveredCount: 1,
      coveredKeys: new Set(["second"]),
      entries: [{ key: "third", label: "third", create }],
    })
    await resumeAddJobs()
    const [job] = await readAddJobs()
    expect(job).toMatchObject({
      status: Status.Stopped,
      completed: ["first", "second"],
    })
    expect(job?.pending).toBeUndefined()
    expect(create).not.toHaveBeenCalled()
    create.mockResolvedValue({})
    await actOnAddJob(job!, Action.Continue)
    await resumeAddJobs()
    expect(create).toHaveBeenCalledOnce()
  })

  it("retries session cleanup after removing the job", async () => {
    const id = await add()
    const key = keys.ADD_SECRET_PREFIX + id
    await browserStorage.setSessionStorageValues({ [key]: oneTime(id) })
    vi.spyOn(
      browserStorage,
      "removeSessionStorageValues",
    ).mockRejectedValueOnce(new Error("busy"))
    await expect(forgetAddJobs(new Set([id]))).rejects.toThrow("busy")
    await forgetAddJobs(new Set([id]))
    expect(
      (await browserStorage.getSessionStorageValues(key))[key],
    ).toBeUndefined()
  })

  it.each([true, false])(
    "preserves the original response after an identity edit (session %s)",
    async (session) => {
      if (!session)
        vi.spyOn(
          browserStorage,
          "setSessionStorageValues",
        ).mockResolvedValueOnce(false)
      const id = await add()
      const original = (await accountQueries.getAccountById(id))!
      const capture = vi.spyOn(apiCredentialProfilesStorage, "captureProfile")
      prepare.mockResolvedValue({
        coveredCount: 0,
        entries: [
          {
            key: "first",
            label: "first",
            create: async () => {
              await accountMutations.updateAccount(
                id,
                {
                  account_info: {
                    ...original.account_info,
                    id: "updated-user",
                  },
                },
                { userTimestampMode: "preserve" },
              )
              return { createdSecret: oneTime(id), ref: null, facts: null }
            },
          },
        ],
      })
      await resumeAddJobs()
      if (!session) {
        expect(capture).toHaveBeenCalledOnce()
        const input = capture.mock.calls[0]![0]
        expect(input.profile.apiKey).toBe(oneTime(id).secret)
        expect(input.locator).toBeUndefined()
        expect((await readAddJobs())[0]).toMatchObject({
          unlinked: true,
          status: Status.Saved,
        })
        return
      }
      expect(capture).not.toHaveBeenCalled()
      const [job] = await readAddJobs()
      expect(job?.status).toBe(Status.Temporary)
      await accountMutations.updateAccount(
        id,
        {
          account_info: original.account_info,
        },
        { userTimestampMode: "preserve" },
      )
      await actOnAddJob(job!, Action.RetryCapture)
      await resumeAddJobs()
      expect(capture).toHaveBeenCalledOnce()
      expect(capture.mock.calls[0]![0]).toMatchObject({
        profile: { apiKey: oneTime(id).secret },
        locator: { ref: { accountId: id } },
      })
    },
  )

  it("does not start library capture after deletion completes", async () => {
    const id = await add()
    const capture = vi.spyOn(apiCredentialProfilesStorage, "captureProfile")
    capture.mockClear()
    prepare.mockResolvedValue({
      coveredCount: 0,
      entries: [
        {
          key: "first",
          label: "first",
          create: async () => {
            await accountMutations.deleteAccount(id)
            return { createdSecret: oneTime(id), ref: null, facts: null }
          },
        },
      ],
    })
    await resumeAddJobs()
    expect(await readAddJobs()).toEqual([])
    expect(capture).not.toHaveBeenCalled()
  })

  it("does not cache a late response after deletion", async () => {
    const id = await add()
    const key = keys.ADD_SECRET_PREFIX + id
    vi.spyOn(
      apiCredentialProfilesStorage,
      "captureProfile",
    ).mockImplementationOnce(async () => {
      await forgetAddJobs(new Set([id]))
      throw new Error("storage full")
    })
    prepare.mockResolvedValue({
      coveredCount: 0,
      entries: [
        {
          key: "first",
          label: "first",
          create: vi.fn().mockResolvedValue({ createdSecret: oneTime(id) }),
        },
      ],
    })
    await resumeAddJobs()
    expect(await readAddJobs()).toEqual([])
    expect(
      (await browserStorage.getSessionStorageValues(key))[key],
    ).toBeUndefined()
  })

  it("recovers a retained response if interrupted before marking Temporary", async () => {
    const id = await add()
    vi.spyOn(
      apiCredentialProfilesStorage,
      "captureProfile",
    ).mockRejectedValueOnce(new Error("full"))
    let snapshot: Awaited<ReturnType<typeof readAddJobs>> = []
    const create = vi.fn(async () => {
      snapshot = await readAddJobs()
      return { createdSecret: oneTime(id), ref: null, facts: null }
    })
    prepare.mockResolvedValue({
      coveredCount: 0,
      entries: [{ key: "first", label: "first", create }],
    })
    await resumeAddJobs()
    await storage.set(keys.ADD_JOBS, snapshot)
    await resumeAddJobs()
    const [job] = await readAddJobs()
    expect(job).toMatchObject({
      status: Status.Temporary,
      completed: ["first"],
    })
    await actOnAddJob(job!, Action.RetryCapture)
    await resumeAddJobs()
    expect((await readAddJobs())[0]?.profileIds).toHaveLength(1)
    expect(create).toHaveBeenCalledOnce()
  })

  it("preserves verified coverage when non-delivery arrives later", async () => {
    const { background } = await checkDuringRepair(false)
    prepare.mockResolvedValue({
      coveredCount: 1,
      coveredKeys: new Set(["second"]),
      entries: [],
    })
    await resumeAddJobs()
    await background.release()
    const [result] = await readAddJobs()
    expect(result?.status).toBe(Status.Verified)
    expect(result?.repairClaim).toBeUndefined()
  })

  it("keeps a confirmed group when another page is checking stale inventory", async () => {
    await checkDuringRepair(true)
    prepare.mockResolvedValue({ coveredCount: 0, entries: [] })
    await resumeAddJobs()
    expect((await readAddJobs())[0]).toMatchObject({
      status: Status.Input,
      completed: ["first", "second"],
    })
  })

  it("survives repeated wakes, saving only a response-only secret with its exact link", async () => {
    const id = await add()
    const secret = oneTime(id)
    const create = vi
      .fn()
      .mockResolvedValueOnce({ createdSecret: secret })
      .mockResolvedValueOnce({
        createdSecret: {
          ...secret,
          secretAvailability: INVENTORY_SECRET_AVAILABILITIES.Recoverable,
          secret: "ordinary",
        },
      })
    prepare.mockResolvedValue({
      coveredCount: 1,
      entries: ["one", "two"].map((key) => ({ key, label: key, create })),
    })
    await Promise.all([resumeAddJobs(), resumeAddJobs()])
    await resumeAddJobs()
    expect(create).toHaveBeenCalledTimes(2)
    const job = (await readAddJobs())[0]!
    expect(job).toMatchObject({ status: "saved", completed: ["one", "two"] })
    expect(JSON.stringify(job).includes(secret.secret)).toBe(false)
    expect(job.profileIds).toHaveLength(1)
    const profile = await apiCredentialProfilesStorage.getProfileById(
      job.profileIds[0]!,
    )
    expect(profile?.apiKey === secret.secret).toBe(true)
    expect(
      await apiCredentialProfilesStorage.listLinksForProfile(
        job.profileIds[0]!,
      ),
    ).toHaveLength(1)
  })

  it("never repeats a pending dispatch after a worker interruption", async () => {
    const id = await add()
    await updateAddJob(id, (job) => ({
      ...job,
      status: Status.Writing,
      pending: "first",
    }))
    await resumeAddJobs()
    expect((await readAddJobs())[0]!.status).toBe("uncertain")
    expect(prepare).not.toHaveBeenCalled()
  })
  it("stops remaining groups, still retaining the response of an in-flight write", async () => {
    const id = await add()
    const create = vi.fn(async () => {
      await actOnAddJob((await readAddJobs())[0]!, Action.Stop)
      return { createdSecret: oneTime(id), ref: null, facts: null }
    })
    prepare.mockResolvedValue({
      coveredCount: 0,
      entries: ["first", "second"].map((key) => ({ key, label: key, create })),
    })
    await resumeAddJobs()
    expect(create).toHaveBeenCalledTimes(1)
    const job = (await readAddJobs())[0]!
    expect(job.status).toBe("stopped")
    expect(job.profileIds).toHaveLength(1)
    await actOnAddJob(job, Action.Continue)
    prepare.mockResolvedValue({
      coveredCount: 2,
      coveredKeys: new Set(["first", "existing"]),
      entries: [
        {
          key: "second",
          label: "second",
          create: vi.fn().mockResolvedValue({}),
        },
      ],
    })
    await resumeAddJobs()
    expect((await readAddJobs())[0]).toMatchObject({
      status: "saved",
      completed: ["first", "second"],
      covered: 1,
    })
  })
  it("separates an applied creation from a profile failure without session storage", async () => {
    vi.spyOn(browserStorage, "setSessionStorageValues").mockResolvedValueOnce(
      false,
    )
    const id = await add()
    vi.spyOn(
      apiCredentialProfilesStorage,
      "captureProfile",
    ).mockRejectedValueOnce(new Error("storage full"))
    const create = vi.fn().mockResolvedValue({ createdSecret: oneTime(id) })
    prepare.mockResolvedValue({
      coveredCount: 0,
      entries: [{ key: "first", label: "first", create }],
    })
    await resumeAddJobs()
    await resumeAddJobs()
    expect(create).toHaveBeenCalledTimes(1)
    expect((await readAddJobs())[0]).toMatchObject({
      status: "lost",
      completed: ["first"],
    })
  })
  it("retries profile storage from this session without dispatching creation again", async () => {
    const id = await add()
    vi.spyOn(
      apiCredentialProfilesStorage,
      "captureProfile",
    ).mockRejectedValueOnce(new Error("storage full"))
    const create = vi.fn().mockResolvedValue({ createdSecret: oneTime(id) })
    prepare.mockResolvedValue({
      coveredCount: 0,
      entries: [{ key: "first", label: "first", create }],
    })
    await resumeAddJobs()
    const job = (await readAddJobs())[0]!
    expect(job.status).toBe("temporary")
    await accountMutations.setAccountDisabled(id, true)
    await actOnAddJob(job, Action.RetryCapture)
    await resumeAddJobs()
    expect((await readAddJobs())[0]?.status).toBe("temporary")
    expect(prepare).toHaveBeenCalledOnce()
    await accountMutations.setAccountDisabled(id, false)
    await accountMutations.updateAccount(
      id,
      { account_info: { access_token: "rotated-token" } },
      { userTimestampMode: "preserve" },
    )
    await actOnAddJob(job, Action.RetryCapture)
    await resumeAddJobs()
    expect(create).toHaveBeenCalledTimes(1)
    expect((await readAddJobs())[0]!.profileIds).toHaveLength(1)
    const key = keys.ADD_SECRET_PREFIX + id
    expect(
      Boolean((await browserStorage.getSessionStorageValues(key))[key]),
    ).toBe(false)
  })
  it("keeps both recovery paths when reading the saved account returns no data", async () => {
    const id = await add()
    for (const [status, expected] of [
      [Status.Retry, "temporary"],
      [Status.Checking, "uncertain"],
    ] as const) {
      await updateAddJob(id, (job) => ({ ...job, status }))
      vi.spyOn(accountQueries, "getAccountById").mockResolvedValueOnce(null)
      await resumeAddJobs()
      expect((await readAddJobs())[0]?.status).toBe(expected)
    }
    expect(prepare).not.toHaveBeenCalled()
  })
  it("rejects an admission when disable wins the storage lock after the final lookup", async () => {
    const id = await add()
    const create = vi.fn().mockResolvedValue({})
    prepare.mockImplementation(async () => {
      const saved = await accountQueries.getAccountById(id)
      vi.spyOn(accountQueries, "getAccountById").mockImplementationOnce(
        async () => {
          await accountMutations.setAccountDisabled(id, true)
          return saved
        },
      )
      return {
        coveredCount: 0,
        entries: [{ key: "first", label: "first", create }],
      }
    })
    await resumeAddJobs()
    expect(create).not.toHaveBeenCalled()
    expect((await readAddJobs())[0]?.status).toBe(Status.Changed)
  })

  it("rechecks account eligibility immediately before writing", async () => {
    const id = await add()
    const create = vi.fn()
    prepare.mockImplementation(async () => {
      await accountMutations.setAccountDisabled(id, true)
      return {
        coveredCount: 0,
        entries: [{ key: "first", label: "first", create }],
      }
    })
    await resumeAddJobs()
    expect(create).not.toHaveBeenCalled()
    expect((await readAddJobs())[0]!.status).toBe("changed")
  })

  it("rechecks with refreshed credentials but never accepts coverage from a different user or organization", async () => {
    const { accountId: id } = await accountMutations.addAccountWithProvisioning(
      buildSiteAccount({
        site_type: "kimi-global",
        site_url: "https://platform.kimi.ai",
        kimiOpenPlatformAuth: {
          organizationId: "org-a",
          refreshToken: "refresh",
        },
      }),
      Modes.Default,
    )
    await updateAddJob(id, (job) => ({
      ...job,
      status: Status.Uncertain,
      pending: "default",
    }))
    const original = (await accountQueries.getAccountById(id))!
    const display = accountPresentation.convertToDisplayData(original)
    expect(await accountRequestIdentityFingerprint(display)).toBe(
      (await readAddJobs())[0]!.identityFingerprint,
    )
    const otherOrganization = { ...display, kimiOrganizationId: "org-b" }
    expect(await accountRequestIdentityFingerprint(otherOrganization)).not.toBe(
      await accountRequestIdentityFingerprint(display),
    )
    await expect(
      checkAddJobBeforeRepair(otherOrganization),
    ).rejects.toMatchObject({ failure: { code: "unavailable" } })
    prepare.mockResolvedValue({
      coveredCount: 1,
      coveredKeys: new Set(["default"]),
      entries: [],
    })
    for (const [user, org] of [
      ["other", "org-a"],
      [original.account_info.id, "org-b"],
      [original.account_info.id, "org-a"],
    ] as const) {
      vi.spyOn(accountQueries, "getAccountById").mockResolvedValueOnce({
        ...original,
        account_info: {
          ...original.account_info,
          id: user,
          access_token: "rotated-token",
        },
        kimiOpenPlatformAuth: {
          organizationId: org,
          refreshToken: "new-refresh",
        },
      })
      await actOnAddJob((await readAddJobs())[0]!, Action.Check)
      await resumeAddJobs()
      const same = user === original.account_info.id && org === "org-a"
      expect((await readAddJobs())[0]?.status).toBe(
        same ? "verified" : "uncertain",
      )
    }
    expect(prepare).toHaveBeenCalledOnce()
    expect(prepare.mock.calls[0]?.[0].token).toBe("rotated-token")
  })

  it("does not release the write guard when a group disappears from the requirements", async () => {
    const id = await add()
    const create = vi.fn().mockRejectedValue(new Error("response lost"))
    prepare.mockResolvedValue({
      coveredCount: 0,
      entries: [{ key: "one", label: "one", create }],
    })
    const account = (await accountQueries.getAccountById(id))!
    await expect(checkAddJobBeforeRepair(account)).rejects.toThrow()
    await resumeAddJobs()
    const job = (await readAddJobs())[0]!
    expect(job.status).toBe("uncertain")
    await accountMutations.setAccountDisabled(id, true)
    await actOnAddJob(job, Action.Check)
    await resumeAddJobs()
    expect(prepare).toHaveBeenCalledOnce()
    await expect(checkAddJobBeforeRepair(account)).rejects.toMatchObject({
      failure: { code: "mutation_state_uncertain" },
    })
    expect((await readAddJobs())[0]?.status).toBe("uncertain")
    await accountMutations.setAccountDisabled(id, false)
    await actOnAddJob(job, Action.Dismiss)
    await expect(checkAddJobBeforeRepair(account)).rejects.toThrow()
    prepare.mockResolvedValue({ coveredCount: 0, entries: [] })
    await actOnAddJob(job, Action.Check)
    await resumeAddJobs()
    expect((await readAddJobs())[0]?.status).toBe("uncertain")
    prepare.mockResolvedValue({
      coveredCount: 1,
      coveredKeys: new Set(["one"]),
      entries: [],
    })
    await actOnAddJob(job, Action.Check)
    await resumeAddJobs()
    expect((await readAddJobs())[0]?.status).toBe("verified")
    await checkAddJobBeforeRepair(account)
    expect(create).toHaveBeenCalledTimes(1)
  })
  it("never writes when a native editor is needed, and does not stall another account", async () => {
    const first = await add()
    const second = await add()
    const create = vi.fn()
    prepare.mockImplementation(async (account) =>
      account.id === first
        ? {
            coveredCount: 0,
            entries: [
              { key: "one", label: "one", create },
              {
                key: "two",
                label: "two",
                create,
                editor: {
                  fields: [],
                  initialValues: {},
                  validate: vi.fn(),
                  resolveDestinationScopeKey: vi.fn(),
                  submit: vi.fn(),
                },
              },
            ],
          }
        : { coveredCount: 2, entries: [] },
    )
    await resumeAddJobs()
    expect(await readAddJobs()).toMatchObject([
      { accountId: first, status: "input" },
      { accountId: second, status: "saved", covered: 2 },
    ])
    expect(create).not.toHaveBeenCalled()
  })
  it("removes local completion notices on account deletion and keeps a saved profile", async () => {
    const id = await add()
    const create = vi.fn().mockResolvedValue({ createdSecret: oneTime(id) })
    prepare.mockResolvedValue({
      coveredCount: 0,
      entries: [{ key: "first", label: "first", create }],
    })
    await resumeAddJobs()
    const profileId = (await readAddJobs())[0]!.profileIds[0]!
    await accountMutations.deleteAccount(id)
    expect(await readAddJobs()).toEqual([])
    expect(
      Boolean(await apiCredentialProfilesStorage.getProfileById(profileId)),
    ).toBe(true)
  })

  it("discards a late empty inventory after stop, manual repair and continue", async () => {
    const id = await add()
    const stale = createDeferred<void>()
    const inspecting = createDeferred<void>()
    const create = vi.fn().mockResolvedValue({})
    prepare
      .mockImplementationOnce(async () => {
        inspecting.resolve()
        await stale.promise
        return {
          coveredCount: 0,
          entries: [{ key: "first", label: "first", create }],
        }
      })
      .mockResolvedValue({ coveredCount: 1, entries: [] })
    const initial = resumeAddJobs()
    await inspecting.promise
    await actOnAddJob((await readAddJobs())[0]!, Action.Stop)
    const account = (await accountQueries.getAccountById(id))!
    const guard = await checkAddJobBeforeRepair(account)
    await guard.run(create)
    await actOnAddJob((await readAddJobs())[0]!, Action.Continue)
    const resumed = resumeAddJobs()
    stale.resolve()
    await Promise.all([initial, resumed])
    expect(create).toHaveBeenCalledOnce()
    expect((await readAddJobs())[0]).toMatchObject({
      status: "saved",
      covered: 1,
      completed: [],
    })
  })

  it("stops queued work before a write even if inspection later succeeds", async () => {
    await add()
    const create = vi.fn()
    prepare.mockImplementationOnce(async () => {
      await actOnAddJob((await readAddJobs())[0]!, Action.Stop)
      return {
        coveredCount: 0,
        entries: [{ key: "first", label: "first", create }],
      }
    })
    await resumeAddJobs()
    expect((await readAddJobs())[0]?.status).toBe("stopped")
    expect(create).not.toHaveBeenCalled()
  })
  it("reports session loss instead of retrying a creation after a restart", async () => {
    const id = await add()
    await updateAddJob(id, (job) => ({
      ...job,
      status: Status.Temporary,
      completed: ["first"],
    }))
    await resumeAddJobs()
    expect((await readAddJobs())[0]?.status).toBe("lost")
    expect(prepare).not.toHaveBeenCalled()
  })
})
