import { beforeEach, describe, expect, it, vi } from "vitest"

import { Storage } from "@plasmohq/storage"

import {
  actOnAddJob,
  readAddJobs,
} from "~/services/accounts/accountKeyAutoProvisioning/addJobs"
import { createRepairAdmission } from "~/services/accounts/accountKeyAutoProvisioning/repairGuard"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { accountRequestIdentityFingerprint } from "~/services/accounts/identity/accountIdentity"
import { prepareAccountKeyProvisioning } from "~/services/accounts/keys/accountKeyProvisioning"
import { AccountKeyResourceError } from "~/services/apiAdapters/contracts/accountKeyResource"
import type { ApiTransportRequest } from "~/services/apiTransport/type"
import { ACCOUNT_KEY_AUTO_PROVISIONING_STORAGE_KEYS as keys } from "~/services/core/storageKeys"
import {
  ADD_JOB_ACTIONS as Action,
  ADD_JOB_STATUSES as Status,
} from "~/types/accountKeyAutoProvisioning"
import { buildAccountKeyAddJob } from "~~/tests/test-utils/accountKeyAddJob"
import { createDeferred } from "~~/tests/test-utils/deferred"
import {
  buildDisplaySiteData,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"

const { context, inventory, prepareDefault } = vi.hoisted(() => ({
  context: vi.fn(),
  inventory: vi.fn(),
  prepareDefault: vi.fn(),
}))
vi.mock("~/services/accounts/utils/apiServiceRequest", () => ({
  createDisplayAccountApiContext: context,
  fetchDisplayAccountRuntimeKeys: inventory,
}))
vi.mock("~/services/accounts/keys/accountKeyCreation", () => ({
  accountKeySourceSignature: (owner: { id: string }) => owner.id,
  prepareDefaultAccountKeyCreation: prepareDefault,
}))

let account = buildDisplaySiteData({ siteType: "voapi-v2" })
const ref = {
  accountId: account.id,
  siteType: account.siteType,
  scopeKey: "account",
  resourceId: "1",
}
const requirement = (key: string, automatic = true) => ({
  requirementKey: key,
  displayName: "Same label",
  provisioning: automatic
    ? { kind: "automatic" as const }
    : {
        kind: "input-required" as const,
        reasonCode: "finite-quota-required" as const,
      },
})
const editor = () => ({
  fields: [],
  initialValues: { quota: 0 },
  validate: vi.fn().mockReturnValue({ valid: false, issues: [] }),
  submit: vi.fn().mockResolvedValue({ facts: { ref } }),
  resolveDestinationScopeKey: () => "account",
})
const setup = () => {
  const nativeEditor = editor()
  const session = {
    resolveDefaultScope: vi.fn().mockResolvedValue({ scopeKey: "account" }),
    openCreateEditor: vi.fn().mockResolvedValue(nativeEditor),
    openCollection: vi
      .fn()
      .mockResolvedValue({ get: vi.fn().mockResolvedValue({ ref }) }),
    provisioning: {
      inspect: vi.fn().mockResolvedValue({
        requirements: [requirement("one"), requirement("two", false)],
        items: [],
      }),
      provision: vi
        .fn()
        .mockResolvedValue({ certainty: "applied", value: { ref } }),
    },
  }
  context.mockReturnValue({
    accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
    request: {},
  })
  return { session, nativeEditor }
}

describe("interactive account key provisioning plans", () => {
  beforeEach(() => {
    account = buildDisplaySiteData({
      id: crypto.randomUUID(),
      siteType: "voapi-v2",
    })
    vi.clearAllMocks()
    inventory.mockResolvedValue([])
    prepareDefault.mockResolvedValue({ kind: "input-required" })
  })

  const seedIdentityJob = async (
    status: typeof Status.Input | typeof Status.Uncertain,
  ) => {
    const original = buildSiteAccount({
      id: account.id,
      site_type: account.siteType,
    })
    const changed = {
      ...original,
      account_info: { ...original.account_info, id: "202" },
    }
    const job = {
      ...buildAccountKeyAddJob(account.id, status),
      ...(status === Status.Uncertain && { pending: "default" }),
      identityFingerprint: await accountRequestIdentityFingerprint(original),
    }
    await new Storage({ area: "local" }).set(keys.ADD_JOBS, [job])
    const get = vi
      .spyOn(accountQueries, "getAccountById")
      .mockResolvedValue(original)
    return { original, changed, get, job }
  }

  it("binds input continuation to both the displayed and still-saved identity through submission", async () => {
    const { nativeEditor } = setup()
    nativeEditor.validate.mockReturnValue({ valid: true })
    const {
      original,
      changed,
      get,
      job: inputJob,
    } = await seedIdentityJob(Status.Input)
    try {
      await expect(
        prepareAccountKeyProvisioning(
          { ...account, userId: "202" },
          "default",
          { inputJob },
        ),
      ).rejects.toThrow()
      get.mockResolvedValue(changed)
      await expect(
        prepareAccountKeyProvisioning(account, "default", { inputJob }),
      ).rejects.toThrow()
      expect(context).not.toHaveBeenCalled()
      get.mockResolvedValue(original)
      const plan = await prepareAccountKeyProvisioning(account, "default", {
        inputJob,
      })
      get.mockResolvedValue(changed)
      await expect(plan.entries[0]!.create()).rejects.toThrow()
      expect(nativeEditor.submit).not.toHaveBeenCalled()
      expect(await readAddJobs()).toEqual([inputJob])
    } finally {
      get.mockRestore()
    }
  })
  it("rechecks the original input task at dispatch after native inventory reads", async () => {
    setup()
    const { get, job: inputJob } = await seedIdentityJob(Status.Input)
    try {
      const dispatch = vi.fn()
      prepareDefault.mockImplementationOnce(async (_account, options) => ({
        kind: "ready",
        create: async () => {
          await actOnAddJob(inputJob, Action.Dismiss)
          await options.beforeMutationDispatch()
          dispatch()
          return { ref }
        },
      }))
      const plan = await prepareAccountKeyProvisioning(account, "default", {
        inputJob,
      })
      await expect(plan.entries[0]!.create()).rejects.toMatchObject({
        mutationCertainty: "not-applied",
      })
      expect(dispatch).not.toHaveBeenCalled()
    } finally {
      get.mockRestore()
    }
  })
  it("directs a stale submission to verification when another page dispatched first", async () => {
    const { nativeEditor } = setup()
    nativeEditor.validate.mockReturnValue({ valid: true })
    const { job: inputJob, get } = await seedIdentityJob(Status.Input)
    try {
      const plan = await prepareAccountKeyProvisioning(account, "default", {
        inputJob,
      })
      await new Storage({ area: "local" }).set(keys.ADD_JOBS, [
        {
          ...inputJob,
          status: Status.Uncertain,
          pending: "default",
          repairClaim: "other",
        },
      ])
      await expect(plan.entries[0]!.create()).rejects.toMatchObject({
        failure: { code: "mutation_state_uncertain" },
        mutationCertainty: "not-applied",
      })
      expect(nativeEditor.submit).not.toHaveBeenCalled()
    } finally {
      get.mockRestore()
    }
  })

  const tabHandoff = async (options: ApiTransportRequest) => {
    const id = crypto.randomUUID()
    const handoff = await options.beforeMutationDispatch!.repairHandoff!(id)
    return () =>
      createRepairAdmission(
        account.id,
        id,
        handoff.repairFingerprint,
        handoff.repairRequirementKey,
      )
  }

  it("restores input in the background when a missing receiver retry loses the original identity", async () => {
    const { nativeEditor } = setup()
    nativeEditor.validate.mockReturnValue({ valid: true })
    const { job: inputJob, get, changed } = await seedIdentityJob(Status.Input)
    let afterRetry: Awaited<ReturnType<typeof readAddJobs>> = []
    nativeEditor.submit.mockImplementation(
      async (_values, options: ApiTransportRequest) => {
        const admission = (await tabHandoff(options))()
        expect(await admission.admit()).toBe(true)
        get.mockResolvedValue(changed)
        expect(await admission.admit()).toBe(false)
        afterRetry = await readAddJobs()
        throw new AccountKeyResourceError(
          { code: "unavailable" },
          "not-applied",
        )
      },
    )
    try {
      const plan = await prepareAccountKeyProvisioning(account, "default", {
        inputJob,
      })
      await expect(plan.entries[0]!.create()).rejects.toMatchObject({
        mutationCertainty: "not-applied",
      })
      expect(afterRetry[0]?.status).toBe(Status.Input)
      expect(afterRetry[0]?.pending).toBeUndefined()
    } finally {
      get.mockRestore()
    }
  })

  it("resumes only remaining input groups when inventory lags behind confirmed tab writes", async () => {
    const { session, nativeEditor } = setup()
    session.provisioning.inspect.mockResolvedValue({
      requirements: [requirement("one", false), requirement("two", false)],
      items: [],
    })
    nativeEditor.validate.mockReturnValue({ valid: true })
    const { job: inputJob, get } = await seedIdentityJob(Status.Input)
    nativeEditor.submit.mockImplementation(
      async (_values, options: ApiTransportRequest) => {
        const dispatch = await tabHandoff(options)
        const first = dispatch()
        const duplicate = dispatch()
        const results = await Promise.all([first.admit(), duplicate.admit()])
        expect(results.filter(Boolean)).toHaveLength(1)
        return { facts: { ref } }
      },
    )
    try {
      const plan = await prepareAccountKeyProvisioning(account, "all-groups", {
        inputJob,
      })
      await plan.entries[0]!.create()
      const [updated] = await readAddJobs()
      expect(updated?.completed).toEqual(["one"])
      const resumed = await prepareAccountKeyProvisioning(
        account,
        "all-groups",
        { inputJob: updated },
      )
      expect(resumed.entries.map((entry) => entry.key)).toEqual(["two"])
      await plan.entries[1]!.create()
      await expect(resumed.entries[0]!.create()).rejects.toThrow()
      expect((await readAddJobs())[0]?.completed).toEqual(["one", "two"])
      expect(nativeEditor.submit).toHaveBeenCalledTimes(2)
    } finally {
      get.mockRestore()
    }
  })

  it("keeps uncertain writes isolated from a different user's explicit manual repair", async () => {
    const { nativeEditor } = setup()
    nativeEditor.validate.mockReturnValue({ valid: true })
    const { original, changed, get, job } = await seedIdentityJob(
      Status.Uncertain,
    )
    get.mockResolvedValue(changed)
    try {
      await expect(
        prepareAccountKeyProvisioning(
          { ...account, token: "renewed" },
          "default",
        ),
      ).rejects.toMatchObject({ failure: { code: "mutation_state_uncertain" } })
      const plan = await prepareAccountKeyProvisioning(
        { ...account, userId: "202" },
        "default",
      )
      await plan.entries[0]!.create()
      expect(nativeEditor.submit).toHaveBeenCalledOnce()
      expect(await readAddJobs()).toEqual([job])
      get.mockResolvedValue(original)
      await expect(
        prepareAccountKeyProvisioning({ ...account, userId: "202" }, "default"),
      ).rejects.toThrow()
    } finally {
      get.mockRestore()
    }
  })
  const stoppedJob = async () => {
    const job = buildAccountKeyAddJob(account.id, Status.Stopped)
    await new Storage({ area: "local" }).set(keys.ADD_JOBS, [job])
    return job
  }
  it("does not resume an add job while a foreground default creation is pending", async () => {
    setup()
    const job = await stoppedJob()
    const pending = createDeferred<void>()
    const started = createDeferred<void>()
    prepareDefault.mockResolvedValueOnce({
      kind: "ready",
      create: async () => {
        started.resolve()
        await pending.promise
        return { ref }
      },
    })
    const plan = await prepareAccountKeyProvisioning(account, "default")
    const result = plan.entries[0]!.create()
    await started.promise
    try {
      await expect(actOnAddJob(job, Action.Continue)).rejects.toMatchObject({
        failure: { code: "unavailable" },
      })
      expect((await readAddJobs())[0]?.status).toBe("stopped")
    } finally {
      pending.resolve()
      await result
    }
    await actOnAddJob(job, Action.Continue)
    expect((await readAddJobs())[0]?.status).toBe("queued")
  })
  it("rejects a stale editor submission when the stopped job resumed first", async () => {
    const { nativeEditor } = setup()
    nativeEditor.validate.mockReturnValue({ valid: true })
    const job = await stoppedJob()
    const plan = await prepareAccountKeyProvisioning(account, "default")
    await actOnAddJob(job, Action.Continue)
    await expect(plan.entries[0]!.create()).rejects.toMatchObject({
      failure: { code: "unavailable" },
    })
    expect(nativeEditor.submit).not.toHaveBeenCalled()
  })
  it("uses the adapter's empty-requirement fallback rather than its family", async () => {
    const { session, nativeEditor } = setup()
    session.provisioning.inspect.mockResolvedValue({
      requirements: [],
      items: [],
      emptyRequirementsAction: "default-creation",
    } as never)
    const plan = await prepareAccountKeyProvisioning(account, "all-groups")
    expect(plan.entries[0]?.editor).toBe(nativeEditor)
  })

  it("does not infer default creation from New API ancestry when the adapter declares no fallback", async () => {
    account = buildDisplaySiteData({
      id: crypto.randomUUID(),
      siteType: "new-api",
    })
    const { session } = setup()
    session.provisioning.inspect.mockResolvedValue({
      requirements: [],
      items: [],
    })
    await expect(
      prepareAccountKeyProvisioning(account, "all-groups"),
    ).rejects.toMatchObject({ failure: { code: "unavailable" } })
    expect(prepareDefault).not.toHaveBeenCalled()
  })

  it("offers a native editor for default creation that needs user input", async () => {
    const { nativeEditor } = setup()
    const plan = await prepareAccountKeyProvisioning(account, "default")
    expect(plan.entries[0]?.editor).toBe(nativeEditor)
    expect(nativeEditor.submit).not.toHaveBeenCalled()
  })

  it("plans all missing requirements and opens input editors using opaque identities", async () => {
    const { session } = setup()
    const plan = await prepareAccountKeyProvisioning(account, "all-groups")
    expect(plan.entries).toHaveLength(2)
    expect(session.openCreateEditor).toHaveBeenCalledWith(
      "account",
      expect.any(Object),
      undefined,
      "two",
    )
    expect(session.provisioning.provision).not.toHaveBeenCalled()
  })

  it("omits requirements already covered by usable keys", async () => {
    const { session } = setup()
    session.provisioning.inspect.mockResolvedValueOnce({
      requirements: [requirement("one"), requirement("two")],
      items: [
        {
          ref,
          coverage: "usable",
          placement: { kind: "requirement", requirementKeys: ["one"] },
        },
      ],
    } as never)
    const plan = await prepareAccountKeyProvisioning(account, "all-groups")
    expect(plan.coveredCount).toBe(1)
    expect(plan.entries.map((entry) => entry.key)).toEqual(["two"])
  })

  it("blocks writes and input editors when coverage is incomplete", async () => {
    const { session } = setup()
    session.provisioning.inspect.mockResolvedValueOnce({
      requirements: [requirement("one")],
      items: [],
      partialFailure: { code: "unavailable" },
    } as never)
    await expect(
      prepareAccountKeyProvisioning(account, "all-groups"),
    ).rejects.toMatchObject({ failure: { code: "unavailable" } })
    expect(session.openCreateEditor).not.toHaveBeenCalled()
    expect(session.provisioning.provision).not.toHaveBeenCalled()
  })

  it("falls back to one default key for providers without group requirements", async () => {
    const { session } = setup()
    delete (session as Partial<typeof session>).provisioning
    const create = vi.fn()
    prepareDefault.mockResolvedValueOnce({ kind: "ready", create })
    const plan = await prepareAccountKeyProvisioning(account, "all-groups")
    expect(plan.entries).toHaveLength(1)
    await plan.entries[0]!.create()
    expect(create).toHaveBeenCalledOnce()
  })

  it("returns the response immediately for background capture", async () => {
    const { session } = setup()
    session.provisioning.inspect.mockResolvedValueOnce({
      requirements: [requirement("one")],
      items: [],
    })
    session.provisioning.provision.mockResolvedValueOnce({
      certainty: "applied",
      value: { ref, createdSecret: { secret: "create-only" } },
    } as never)
    const plan = await prepareAccountKeyProvisioning(account, "all-groups", {
      backgroundAdd: true,
    })
    expect(await plan.entries[0]!.create()).toMatchObject({
      createdSecret: { secret: "create-only" },
    })
    expect(session.openCollection).not.toHaveBeenCalled()
  })

  it("applies caller and saved-account admission before creating", async () => {
    setup()
    const { get, job: inputJob } = await seedIdentityJob(Status.Input)
    const previous = vi.fn(async () => {})
    try {
      prepareDefault.mockImplementationOnce(async (_account, options) => ({
        kind: "ready",
        create: async () => {
          await options.beforeMutationDispatch()
          expect(previous).toHaveBeenCalledOnce()
          expect((await readAddJobs())[0]?.status).toBe(Status.Uncertain)
          return { ref }
        },
      }))
      const plan = await prepareAccountKeyProvisioning(account, "default", {
        inputJob,
        beforeMutationDispatch: previous,
      })
      await plan.entries[0]!.create()
      expect((await readAddJobs())[0]?.completed).toEqual(["default"])
    } finally {
      get.mockRestore()
    }
  })

  it("keeps a completed default requirement while inventory catches up", async () => {
    setup()
    const { get, job } = await seedIdentityJob(Status.Input)
    try {
      const inputJob = { ...job, completed: ["default"] }
      await new Storage({ area: "local" }).set(keys.ADD_JOBS, [inputJob])
      const plan = await prepareAccountKeyProvisioning(account, "default", {
        inputJob,
      })
      expect(plan.entries).toHaveLength(0)
      expect(prepareDefault).not.toHaveBeenCalled()
    } finally {
      get.mockRestore()
    }
  })

  it("returns response-only secrets to the foreground owner", async () => {
    const { session } = setup()
    session.provisioning.inspect.mockResolvedValueOnce({
      requirements: [requirement("one")],
      items: [],
    })
    session.provisioning.provision.mockResolvedValueOnce({
      certainty: "applied",
      value: { ref, createdSecret: { secret: "create-only" } },
    } as never)
    const plan = await prepareAccountKeyProvisioning(account, "all-groups")
    expect(await plan.entries[0]!.create()).toMatchObject({
      createdSecret: { secret: "create-only" },
    })
  })

  it("uses the native default editor for a complete New API inventory without groups or keys", async () => {
    account = buildDisplaySiteData({
      id: crypto.randomUUID(),
      siteType: "new-api",
    })
    const { session, nativeEditor } = setup()
    session.provisioning.inspect.mockResolvedValue({
      requirements: [],
      items: [],
      emptyRequirementsAction: "default-creation",
    })
    const plan = await prepareAccountKeyProvisioning(account, "all-groups")
    expect(plan.entries).toHaveLength(1)
    expect(plan.entries[0]?.editor).toBe(nativeEditor)
    expect(session.provisioning.provision).not.toHaveBeenCalled()
    expect(nativeEditor.submit).not.toHaveBeenCalled()
  })

  it.each(["voapi-v2", "sub2api"] as const)(
    "does not assume an empty %s requirement inventory permits default creation",
    async (siteType) => {
      account = buildDisplaySiteData({ id: crypto.randomUUID(), siteType })
      const { session } = setup()
      session.provisioning.inspect.mockResolvedValue({
        requirements: [],
        items: [],
      })
      await expect(
        prepareAccountKeyProvisioning(account, "all-groups"),
      ).rejects.toMatchObject({ failure: { code: "unavailable" } })
      expect(prepareDefault).not.toHaveBeenCalled()
    },
  )

  it.each([true, false])(
    "blocks an empty New API snapshot with %s partial failure",
    async (partial) => {
      account = buildDisplaySiteData({
        id: crypto.randomUUID(),
        siteType: "new-api",
      })
      const { session } = setup()
      session.provisioning.inspect.mockResolvedValue({
        requirements: [],
        items: partial
          ? []
          : [
              {
                ref,
                coverage: "usable",
                placement: { kind: "orphaned", placementKey: "old" },
              },
            ],
        ...(partial ? { partialFailure: { code: "unavailable" } } : {}),
        emptyRequirementsAction: "default-creation",
      } as never)
      await expect(
        prepareAccountKeyProvisioning(account, "all-groups"),
      ).rejects.toMatchObject({ failure: { code: "unavailable" } })
      expect(prepareDefault).not.toHaveBeenCalled()
    },
  )

  it.each(["possibly-applied", "partially-applied"] as const)(
    "never replays a %s mutation",
    async (certainty) => {
      const { session } = setup()
      session.provisioning.provision.mockResolvedValueOnce({
        certainty,
        failure: { code: "unexpected" },
      } as never)
      const plan = await prepareAccountKeyProvisioning(account, "all-groups")
      await expect(plan.entries[0]!.create()).rejects.toBeInstanceOf(
        AccountKeyResourceError,
      )
      await expect(plan.entries[0]!.create()).rejects.toMatchObject({
        failure: { code: "mutation_state_uncertain" },
      })
      expect(session.provisioning.provision).toHaveBeenCalledOnce()
      await expect(
        prepareAccountKeyProvisioning(account, "all-groups"),
      ).rejects.toMatchObject({ failure: { code: "mutation_state_uncertain" } })
    },
  )

  it("keeps a confirmed write guarded while inventory is eventually consistent", async () => {
    setup()
    const plan = await prepareAccountKeyProvisioning(account, "all-groups")
    await plan.entries[0]!.create()
    await expect(
      prepareAccountKeyProvisioning(account, "all-groups"),
    ).rejects.toMatchObject({ failure: { code: "unavailable" } })
  })

  it("does not create a duplicate when an active response-only key already exists", async () => {
    setup()
    inventory.mockResolvedValue([
      { status: "active", secret: null, canResolveSecret: false },
    ])
    expect(
      (await prepareAccountKeyProvisioning(account, "default")).entries,
    ).toHaveLength(0)
  })

  it("validates native input before writing and permits a fresh plan after a proved failure", async () => {
    const { nativeEditor } = setup()
    const plan = await prepareAccountKeyProvisioning(account, "default")
    await expect(plan.entries[0]!.create()).rejects.toMatchObject({
      failure: { code: "validation_failed" },
    })
    expect(nativeEditor.submit).not.toHaveBeenCalled()
    nativeEditor.validate.mockReturnValue({ valid: true })
    const next = await prepareAccountKeyProvisioning(account, "default")
    await expect(next.entries[0]!.create({ quota: 10 })).resolves.toMatchObject(
      { ref },
    )
    expect(nativeEditor.submit).toHaveBeenCalledWith(
      { quota: 10 },
      expect.any(Object),
    )
  })

  it("accepts corrected input in the same plan after validation proves no write occurred", async () => {
    const { nativeEditor } = setup()
    const plan = await prepareAccountKeyProvisioning(account, "default")
    await expect(plan.entries[0]!.create()).rejects.toMatchObject({
      failure: { code: "validation_failed" },
    })
    nativeEditor.validate.mockReturnValue({ valid: true })
    await expect(plan.entries[0]!.create({ quota: 10 })).resolves.toMatchObject(
      { ref },
    )
    expect(nativeEditor.submit).toHaveBeenCalledOnce()
  })

  it.each(["editor", "automatic", "default-ready"] as const)(
    "retains an uncertain guard after an unclassified %s write failure",
    async (kind) => {
      const { session, nativeEditor } = setup()
      const failure =
        kind === "editor"
          ? new AccountKeyResourceError({ code: "validation_failed" })
          : new Error("Response lost after dispatch")
      nativeEditor.validate.mockReturnValue({ valid: true })
      const create = vi.fn().mockRejectedValue(failure)
      if (kind === "editor") nativeEditor.submit.mockRejectedValue(failure)
      if (kind === "automatic")
        session.provisioning.provision.mockRejectedValue(failure)
      if (kind === "default-ready")
        prepareDefault.mockResolvedValue({ kind: "ready", create })
      const mode = kind === "automatic" ? "all-groups" : "default"
      const plan = await prepareAccountKeyProvisioning(account, mode)
      await expect(plan.entries[0]!.create()).rejects.toMatchObject({
        failure: { code: "mutation_state_uncertain" },
      })
      await expect(plan.entries[0]!.create()).rejects.toMatchObject({
        failure: { code: "mutation_state_uncertain" },
      })
      await expect(
        prepareAccountKeyProvisioning(account, mode),
      ).rejects.toMatchObject({ failure: { code: "mutation_state_uncertain" } })
      expect(
        kind === "editor"
          ? nativeEditor.submit
          : kind === "automatic"
            ? session.provisioning.provision
            : create,
      ).toHaveBeenCalledOnce()
    },
  )

  it("allows an explicit editor non-write to retry in the same plan", async () => {
    const { nativeEditor } = setup()
    nativeEditor.validate.mockReturnValue({ valid: true })
    nativeEditor.submit.mockRejectedValueOnce(
      new AccountKeyResourceError({ code: "unavailable" }, "not-applied"),
    )
    const plan = await prepareAccountKeyProvisioning(account, "default")
    await expect(plan.entries[0]!.create()).rejects.toMatchObject({
      failure: { code: "unavailable" },
    })
    await expect(plan.entries[0]!.create()).resolves.toMatchObject({ ref })
    expect(nativeEditor.submit).toHaveBeenCalledTimes(2)
  })

  it("returns confirmed creation even when the detail read fails", async () => {
    const { session } = setup()
    session.openCollection.mockRejectedValue(new Error("detail unavailable"))
    const plan = await prepareAccountKeyProvisioning(account, "all-groups")
    await expect(plan.entries[0]!.create()).resolves.toEqual({
      ref,
      facts: null,
    })
  })

  it.each([false, true])(
    "retries a proved non-write with reopen=%s",
    async (reopen) => {
      const { session } = setup()
      session.provisioning.provision.mockResolvedValueOnce({
        certainty: "not-applied",
        failure: { code: "unavailable" },
      } as never)
      const plan = await prepareAccountKeyProvisioning(account, "all-groups")
      await expect(plan.entries[0]!.create()).rejects.toMatchObject({
        failure: { code: "unavailable" },
      })
      const next = reopen
        ? await prepareAccountKeyProvisioning(account, "all-groups")
        : plan
      await expect(next.entries[0]!.create()).resolves.toMatchObject({ ref })
    },
  )

  it("rejects providers without native key management", async () => {
    context.mockReturnValue({ request: {} })
    await expect(
      prepareAccountKeyProvisioning(account, "default"),
    ).rejects.toMatchObject({ failure: { code: "unavailable" } })
  })
})
