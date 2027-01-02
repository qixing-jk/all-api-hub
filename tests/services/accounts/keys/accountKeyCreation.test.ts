import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"

import { ensureAccountKeyForUserCommand } from "~/services/accounts/keys/accountKeyCommands"
import {
  ensureAccountKey,
  getCreatedAccountRuntimeKey,
  prepareDefaultAccountKeyCreation,
  resolveCreatedAccountRuntimeKey,
} from "~/services/accounts/keys/accountKeyCreation"
import { buildAccountKeyResourceRuntimeKeyFromFacts } from "~/services/accounts/keys/accountRuntimeKeys"
import {
  AccountKeyResourceError,
  ACCOUNT_KEY_DEFAULT_CREATION_POLICIES as creationPolicies,
  type AccountKeyDefaultCreationPolicy,
  type AccountKeyResourceFacts,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import * as registry from "~/services/apiAdapters/registry"
import { AuthTypeEnum, type DisplaySiteData } from "~/types"
import { buildNewApiRuntimeKey } from "~~/tests/test-utils/accountKeyFixtures"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"
import { buildNewApiToken } from "~~/tests/test-utils/newApiToken"

const { context, inventory } = vi.hoisted(() => ({
  context: vi.fn(),
  inventory: vi.fn(),
}))
vi.mock("~/services/accounts/utils/apiServiceRequest", () => ({
  createDisplayAccountApiContext: context,
  fetchDisplayAccountRuntimeKeys: inventory,
}))

let sequence = 0
const account = (): DisplaySiteData =>
  buildDisplaySiteData({
    id: `native-create-${++sequence}`,
    name: "Example",
    siteType: "new-api",
    baseUrl: "https://example.invalid",
    authType: AuthTypeEnum.AccessToken,
    userId: "1",
    token: "access",
  })
const facts = (owner: DisplaySiteData): AccountKeyResourceFacts => ({
  ref: {
    accountId: owner.id,
    siteType: owner.siteType,
    scopeKey: "account",
    resourceId: "7",
  },
  displayName: "Native key",
  maskedLabel: "masked-key",
  status: "enabled",
  fields: [],
  actions: { canUpdate: true, canDelete: true },
  runtimeKey: {
    modelAccess: {
      groups: null,
      allowedModelIds: ["model-a"],
      suggestedModelIds: ["model-a"],
    },
  },
})
const setup = (
  owner: DisplaySiteData,
  policy: AccountKeyDefaultCreationPolicy = creationPolicies.EditorDefaults,
) => {
  const submit = vi.fn().mockResolvedValue({ facts: facts(owner) })
  const editor = {
    initialValues: { native: "initial" },
    validate: vi.fn().mockReturnValue({ valid: true, issues: [] }),
    submit,
  }
  const get = vi.fn().mockResolvedValue(facts(owner))
  const requirements = ["one", "two"].map((key) => ({
    requirementKey: `opaque-${key}`,
    displayName: "Same label",
    provisioning: { kind: "automatic" },
  }))
  const provision = vi.fn().mockResolvedValue({
    certainty: "applied",
    value: { ref: facts(owner).ref },
  })
  const session = {
    resolveDefaultScope: vi.fn().mockResolvedValue({ scopeKey: "account" }),
    openCreateEditor: vi.fn().mockResolvedValue(editor),
    openCollection: vi.fn().mockResolvedValue({ get }),
    provisioning: {
      inspect: vi.fn().mockResolvedValue({ requirements, items: [] }),
      provision,
    },
  }
  const capability = {
    defaultCreation: policy,
    inventorySecretAvailability: "recoverable",
    open: vi.fn().mockResolvedValue(session),
  }
  context.mockReturnValue({ accountKeyResources: capability, request: {} })
  inventory.mockResolvedValue([])
  return { editor, submit, session, get, provision, capability, requirements }
}

describe("native account key creation", () => {
  it.each([creationPolicies.RequiresInput, undefined])(
    "requires user input without opening a creation session for policy %s",
    async (policy) => {
      const owner = account()
      const { capability } = setup(owner)
      Object.assign(capability, { defaultCreation: policy })
      expect(await prepareDefaultAccountKeyCreation(owner)).toEqual({
        kind: "input-required",
      })
      expect(capability.open).not.toHaveBeenCalled()
    },
  )

  it("does not replay default editor creation after an unclassified submit failure", async () => {
    const owner = account()
    const { submit } = setup(owner)
    const failure = new AccountKeyResourceError({ code: "unavailable" })
    submit.mockRejectedValue(failure)
    const plan = await prepareDefaultAccountKeyCreation(owner)
    if (plan.kind !== "ready") throw new Error("Expected default creation")
    await expect(plan.create()).rejects.toBe(failure)
    await expect(plan.create()).rejects.toBe(failure)
    expect(submit).toHaveBeenCalledOnce()
  })

  it("retries default editor creation only after an explicit non-write", async () => {
    const owner = account()
    const { submit } = setup(owner)
    submit.mockRejectedValueOnce(
      new AccountKeyResourceError({ code: "unavailable" }, "not-applied"),
    )
    const plan = await prepareDefaultAccountKeyCreation(owner)
    if (plan.kind !== "ready") throw new Error("Expected default creation")
    await expect(plan.create()).rejects.toMatchObject({
      mutationCertainty: "not-applied",
    })
    await expect(plan.create()).resolves.toMatchObject({ facts: facts(owner) })
    expect(submit).toHaveBeenCalledTimes(2)
  })

  beforeEach(() => {
    context.mockReset()
    inventory.mockReset()
  })

  it("stops before creation when requirement inspection is incomplete", async () => {
    const owner = account()
    const { session, provision } = setup(
      owner,
      creationPolicies.SelectRequirement,
    )
    session.provisioning.inspect.mockResolvedValueOnce({
      requirements: [],
      items: [],
      partialFailure: { code: "unavailable" },
    })
    await expect(prepareDefaultAccountKeyCreation(owner)).rejects.toMatchObject(
      { failure: { code: "unavailable" } },
    )
    expect(provision).not.toHaveBeenCalled()
  })

  it("rejects an unknown requirement without dispatching", async () => {
    const owner = account()
    const { provision } = setup(owner, creationPolicies.SelectRequirement)
    const plan = await prepareDefaultAccountKeyCreation(owner)
    if (plan.kind !== "selection-required")
      throw new Error("Expected selection")
    expect(() => plan.create("unknown-requirement")).toThrow(
      AccountKeyResourceError,
    )
    expect(provision).not.toHaveBeenCalled()
  })

  it.each(["automatic", "manual"])(
    "handles a sole %s requirement without guessing",
    async (kind) => {
      const owner = account()
      const { session, provision, requirements } = setup(
        owner,
        creationPolicies.SelectRequirement,
      )
      session.provisioning.inspect.mockResolvedValue({
        requirements: [{ ...requirements[0], provisioning: { kind } }],
        items: [],
      })
      const plan = await prepareDefaultAccountKeyCreation(owner)
      if (kind === "automatic") {
        expect(plan.kind).toBe("ready")
        if (plan.kind !== "ready") throw new Error("Expected ready")
        await expect(plan.create()).resolves.toMatchObject({
          ref: facts(owner).ref,
        })
        expect(provision).toHaveBeenCalledTimes(1)
      } else {
        expect(plan.kind).toBe("input-required")
        await expect(ensureAccountKey(owner)).resolves.toEqual({
          kind: "input-required",
          reason: "editor",
        })
        expect(provision).not.toHaveBeenCalled()
      }
    },
  )

  it("reports unavailable creation without dispatching a write", async () => {
    const owner = account()
    context.mockReturnValue({ request: {} })
    inventory.mockResolvedValue([])
    await expect(prepareDefaultAccountKeyCreation(owner)).rejects.toMatchObject(
      { failure: { code: "unavailable" } },
    )
    await expect(ensureAccountKey(owner)).rejects.toMatchObject({
      failure: { code: "unavailable" },
    })
  })

  it.each(["missing", "empty"])(
    "requires manual input when provisioning is %s",
    async (kind) => {
      const owner = account()
      const { session, capability, provision } = setup(
        owner,
        creationPolicies.SelectRequirement,
      )
      if (kind === "missing")
        capability.open.mockResolvedValueOnce({
          ...session,
          provisioning: undefined,
        } as unknown as typeof session)
      else
        session.provisioning.inspect.mockResolvedValueOnce({
          requirements: [],
          items: [],
        })
      await expect(prepareDefaultAccountKeyCreation(owner)).resolves.toEqual({
        kind: "input-required",
      })
      expect(provision).not.toHaveBeenCalled()
    },
  )

  it("allows one retry after a provider proves a mutation was not applied", async () => {
    const owner = account()
    const { provision } = setup(owner, creationPolicies.SelectRequirement)
    provision.mockResolvedValueOnce({
      certainty: "not-applied",
      failure: { code: "unavailable" },
    })
    const plan = await prepareDefaultAccountKeyCreation(owner)
    if (plan.kind !== "selection-required")
      throw new Error("Expected selection")
    await expect(plan.create("opaque-one")).rejects.toMatchObject({
      failure: { code: "unavailable" },
    })
    await expect(plan.create("opaque-one")).resolves.toMatchObject({
      ref: facts(owner).ref,
    })
    expect(provision).toHaveBeenCalledTimes(2)
  })

  it("uses provider defaults and dispatches a prepared creation only once", async () => {
    const owner = account()
    const { submit, session } = setup(owner)
    const plan = await prepareDefaultAccountKeyCreation(owner)
    expect(plan.kind).toBe("ready")
    if (plan.kind !== "ready") throw new Error("Expected ready creation")
    const [first, second] = await Promise.all([plan.create(), plan.create()])
    expect(first).toEqual({ facts: facts(owner), ref: facts(owner).ref })
    expect(second).toEqual(first)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(submit).toHaveBeenCalledWith({ native: "initial" }, {})
    expect(session.provisioning.inspect).not.toHaveBeenCalled()
  })

  it("forwards model and group intent to the provider editor without constructing a write DTO", async () => {
    const owner = account()
    const { session } = setup(owner, creationPolicies.SelectRequirement)
    const intent = {
      preferredGroup: "group",
      allowedGroups: ["group"],
      modelContext: { modelId: "model-a" },
    }
    await prepareDefaultAccountKeyCreation(owner, { intent })
    expect(session.openCreateEditor).toHaveBeenCalledWith(
      "account",
      { intent },
      intent,
    )
    expect(session.provisioning.inspect).not.toHaveBeenCalled()
  })

  it("opens manual input when the provider defaults are invalid", async () => {
    const owner = account()
    const { editor, submit } = setup(owner)
    editor.validate.mockReturnValue({ valid: false, issues: [] })
    expect(await prepareDefaultAccountKeyCreation(owner)).toEqual({
      kind: "input-required",
    })
    expect(submit).not.toHaveBeenCalled()
  })

  it("keeps duplicate group labels separate by opaque requirement identity", async () => {
    const owner = account()
    const { requirements, provision } = setup(
      owner,
      creationPolicies.SelectRequirement,
    )
    const plan = await prepareDefaultAccountKeyCreation(owner)
    if (plan.kind !== "selection-required")
      throw new Error("Expected selection")
    expect(plan.requirements).toEqual(requirements)
    await plan.create("opaque-two")
    expect(provision).toHaveBeenCalledWith("opaque-two", {})
    await plan.create("opaque-one")
    expect(provision).toHaveBeenCalledTimes(1)
  })

  it("retains confirmed identity when the follow-up detail read fails", async () => {
    const owner = account()
    const { get, provision } = setup(owner, creationPolicies.SelectRequirement)
    get.mockRejectedValue(new Error("offline"))
    const plan = await prepareDefaultAccountKeyCreation(owner)
    if (plan.kind !== "selection-required")
      throw new Error("Expected selection")
    const result = await plan.create("opaque-one")
    expect(result).toEqual({ ref: facts(owner).ref, facts: null })
    expect(getCreatedAccountRuntimeKey(owner, result)).toBeNull()
    expect(provision).toHaveBeenCalledTimes(1)
  })

  it("does not dispatch a plan after its caller cancels", async () => {
    const owner = account()
    const { submit } = setup(owner)
    const controller = new AbortController()
    const plan = await prepareDefaultAccountKeyCreation(owner, {
      signal: controller.signal,
    })
    controller.abort()
    if (plan.kind !== "ready") throw new Error("Expected ready")
    await expect(plan.create()).rejects.toThrow()
    expect(submit).not.toHaveBeenCalled()
  })

  it("chooses an active compatible key instead of the last inventory row", async () => {
    const owner = account()
    const { submit } = setup(owner)
    const valid = getCreatedAccountRuntimeKey(owner, {
      ref: facts(owner).ref,
      facts: facts(owner),
    })!
    inventory.mockResolvedValue([
      valid,
      { ...valid, id: "inactive", status: "inactive" },
      {
        ...valid,
        id: "restricted",
        modelAccess: {
          groups: null,
          allowedModelIds: ["other"],
          suggestedModelIds: [],
        },
      },
    ])
    expect(
      await ensureAccountKey(owner, {
        intent: { modelContext: { modelId: "model-a" } },
      }),
    ).toEqual({ kind: "ready", runtimeKey: valid })
    expect(submit).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    "keeps model-intent provisioning within explicit auto groups (reversed %s)",
    async (reversed) => {
      const owner = account()
      const { submit } = setup(owner)
      const compatible = getCreatedAccountRuntimeKey(owner, {
        ref: facts(owner).ref,
        facts: facts(owner),
      })!
      const autoGroupKey = buildNewApiRuntimeKey(
        owner,
        buildNewApiToken({
          id: 8,
          group: "auto",
          auto_groups: ["fast"],
          cross_group_retry: true,
        }),
      )
      const vipKey = {
        ...compatible,
        id: "vip",
        modelAccess: {
          ...compatible.modelAccess,
          groups: ["vip"],
        },
      }
      inventory.mockResolvedValue(
        reversed ? [vipKey, autoGroupKey] : [autoGroupKey, vipKey],
      )

      expect(
        await ensureAccountKey(owner, {
          intent: {
            modelContext: { modelId: "model-a" },
            allowedGroups: ["vip"],
          },
        }),
      ).toEqual({ kind: "ready", runtimeKey: vipKey })
      expect(submit).not.toHaveBeenCalled()
    },
  )

  it.each(
    [false, true].flatMap((reversed) =>
      ["model", "group"].map((intentKind) => ({ reversed, intentKind })),
    ),
  )(
    "prefers a known matching key over inherited auto scope ($intentKind intent, reversed $reversed)",
    async ({ reversed, intentKind }) => {
      const owner = account()
      const { submit } = setup(owner)
      const knownKey = buildNewApiRuntimeKey(
        owner,
        buildNewApiToken({ id: 7, group: "vip" }),
      )
      const inheritedKey = buildNewApiRuntimeKey(
        owner,
        buildNewApiToken({
          id: 8,
          group: "auto",
          auto_groups: null,
          cross_group_retry: true,
        }),
      )
      inventory.mockResolvedValue(
        reversed ? [knownKey, inheritedKey] : [inheritedKey, knownKey],
      )

      expect(
        await ensureAccountKey(owner, {
          intent:
            intentKind === "model"
              ? {
                  modelContext: { modelId: "model-a" },
                  allowedGroups: ["vip"],
                }
              : { preferredGroup: "vip" },
        }),
      ).toEqual({ kind: "ready", runtimeKey: knownKey })
      expect(submit).not.toHaveBeenCalled()
    },
  )

  it.each([
    { autoGroups: ["fast"] },
    { autoGroups: undefined },
    { autoGroups: null },
    { autoGroups: [] },
    { autoGroups: ["vip"] },
  ])(
    "reuses inherited or matching auto groups for a group intent ($autoGroups)",
    async ({ autoGroups }) => {
      const owner = account()
      const { submit } = setup(owner)
      const key = buildNewApiRuntimeKey(
        owner,
        buildNewApiToken({
          group: "auto",
          auto_groups: autoGroups,
          cross_group_retry: true,
        }),
      )
      inventory.mockResolvedValue([key])
      const result = await ensureAccountKey(owner, {
        intent: { preferredGroup: "vip" },
      })
      if (autoGroups?.includes("fast")) {
        expect(result.kind).toBe("created")
        expect(submit).toHaveBeenCalledOnce()
      } else {
        expect(result).toEqual({ kind: "ready", runtimeKey: key })
        expect(submit).not.toHaveBeenCalled()
      }
    },
  )

  it("preserves last-match reuse of auto keys when provisioning has no group intent", async () => {
    const owner = account()
    const { submit } = setup(owner)
    const keys = [1, 2].map((id) =>
      buildNewApiRuntimeKey(
        owner,
        buildNewApiToken({
          id,
          group: "auto",
          auto_groups: ["fast"],
          cross_group_retry: true,
        }),
      ),
    )
    inventory.mockResolvedValue(keys)
    expect(await ensureAccountKey(owner)).toEqual({
      kind: "ready",
      runtimeKey: keys[1],
    })
    expect(submit).not.toHaveBeenCalled()
  })

  it("creates when no existing key satisfies the requested group", async () => {
    const owner = account()
    const { submit } = setup(owner)
    const valid = getCreatedAccountRuntimeKey(owner, {
      ref: facts(owner).ref,
      facts: facts(owner),
    })!
    inventory.mockResolvedValue([
      { ...valid, modelAccess: { ...valid.modelAccess, groups: ["other"] } },
    ])
    expect(
      (
        await ensureAccountKey(owner, {
          intent: { preferredGroup: "required" },
        })
      ).kind,
    ).toBe("created")
    expect(submit).toHaveBeenCalledOnce()
  })

  it("creates an inference key when only a management key exists", async () => {
    const owner = account()
    const { submit } = setup(owner)
    const valid = getCreatedAccountRuntimeKey(owner, {
      ref: facts(owner).ref,
      facts: facts(owner),
    })!
    // A manage key answers completions but must not stand in for the account's
    // inference credential, or the save flow would never mint a usable key.
    inventory.mockResolvedValue([
      { ...valid, capabilities: { ...valid.capabilities, inference: false } },
    ])
    expect((await ensureAccountKey(owner)).kind).toBe("created")
    expect(submit).toHaveBeenCalledOnce()
  })

  it.each([AuthTypeEnum.Cookie, AuthTypeEnum.AccessToken])(
    "only grants an explicit key command to a cookie-page adapter with Cookie auth (%s)",
    async (authType) => {
      const owner = { ...account(), authType }
      const capabilities = registry.getSiteTypeCapabilities(owner.siteType)
      const capability = vi
        .spyOn(registry, "getSiteTypeCapabilities")
        .mockReturnValue({
          ...capabilities,
          account: {
            ...capabilities.account,
            keyResourceManagement: {
              ...capabilities.account!.keyResourceManagement!,
              requiresCookiePage: true,
            },
          },
        })
      onTestFinished(() => capability.mockRestore())
      setup(owner)
      const key = getCreatedAccountRuntimeKey(owner, {
        ref: facts(owner).ref,
        facts: facts(owner),
      })!
      inventory.mockResolvedValue([key])
      const signal = new AbortController().signal
      expect(await ensureAccountKeyForUserCommand(owner, { signal })).toEqual({
        kind: "ready",
        runtimeKey: key,
      })
      const options = inventory.mock.calls[0]![1]
      expect(options.signal).toBe(signal)
      if (authType === AuthTypeEnum.Cookie)
        expect(options.protectionBypassExecution).toMatchObject({
          kind: "user_command",
          command: "manage_api_keys",
        })
      else expect(options.protectionBypassExecution).toBeUndefined()
    },
  )

  it("reuses an existing inference key without creating another", async () => {
    const owner = account()
    const { submit } = setup(owner)
    const valid = getCreatedAccountRuntimeKey(owner, {
      ref: facts(owner).ref,
      facts: facts(owner),
    })!
    inventory.mockResolvedValue([valid])
    expect(await ensureAccountKey(owner)).toEqual({
      kind: "ready",
      runtimeKey: valid,
    })
    expect(submit).not.toHaveBeenCalled()
  })

  it("shares concurrent ensure operations across inventory and dispatch", async () => {
    const owner = account()
    const { submit } = setup(owner)
    const results = await Promise.all([
      ensureAccountKey(owner),
      ensureAccountKey(owner),
    ])
    expect(results.map((item) => item.kind)).toEqual(["created", "created"])
    expect(inventory).toHaveBeenCalledTimes(1)
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it("requires a foreground owner before creating a response-only secret", async () => {
    const owner = account()
    const { capability, submit } = setup(owner)
    capability.inventorySecretAvailability = "create-response-only"
    expect(await ensureAccountKey(owner)).toEqual({
      kind: "input-required",
      reason: "one-time-secret",
    })
    expect(submit).not.toHaveBeenCalled()
    expect(
      (await ensureAccountKey(owner, { allowOneTimeSecret: true })).kind,
    ).toBe("created")
  })

  it("rechecks disclosure policy for a foreground caller waiting on background inventory", async () => {
    const owner = account()
    const { capability, submit } = setup(owner)
    capability.inventorySecretAvailability = "create-response-only"
    const read = createDeferred<never[]>()
    inventory.mockReturnValueOnce(read.promise)
    const background = ensureAccountKey(owner)
    const foreground = ensureAccountKey(owner, { allowOneTimeSecret: true })
    read.resolve([])
    expect(await background).toEqual({
      kind: "input-required",
      reason: "one-time-secret",
    })
    expect((await foreground).kind).toBe("created")
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it("lets a waiting caller cancel without aborting another owner's write", async () => {
    const owner = account()
    const { submit } = setup(owner)
    const read = createDeferred<never[]>()
    inventory.mockReturnValueOnce(read.promise)
    const background = ensureAccountKey(owner)
    const controller = new AbortController()
    const foreground = ensureAccountKey(owner, { signal: controller.signal })
    const cancelled = expect(foreground).rejects.toMatchObject({
      failure: { code: "aborted" },
    })
    controller.abort()
    await cancelled
    read.resolve([])
    expect((await background).kind).toBe("created")
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it("does not repeat confirmed creation while inventory has not caught up", async () => {
    const owner = account()
    const { submit } = setup(owner)
    const first = await ensureAccountKey(owner)
    expect(first.kind).toBe("created")
    expect(await ensureAccountKey(owner)).toEqual({
      kind: "input-required",
      reason: "editor",
    })
    expect(submit).toHaveBeenCalledTimes(1)
    const runtimeKey = getCreatedAccountRuntimeKey(owner, {
      ref: facts(owner).ref,
      facts: facts(owner),
    })!
    inventory.mockResolvedValue([runtimeKey])
    expect(await ensureAccountKey(owner)).toEqual({ kind: "ready", runtimeKey })
  })

  it("reads to reconcile an uncertain write and never automatically repeats it", async () => {
    const owner = account()
    const { submit } = setup(owner)
    submit.mockRejectedValue(
      new AccountKeyResourceError({ code: "mutation_state_uncertain" }),
    )
    await expect(ensureAccountKey(owner)).rejects.toMatchObject({
      failure: { code: "mutation_state_uncertain" },
    })
    await expect(ensureAccountKey(owner)).rejects.toMatchObject({
      failure: { code: "mutation_state_uncertain" },
    })
    expect(submit).toHaveBeenCalledTimes(1)
    const runtime = getCreatedAccountRuntimeKey(owner, {
      ref: facts(owner).ref,
      facts: facts(owner),
    })!
    inventory.mockResolvedValue([runtime])
    expect(await ensureAccountKey(owner)).toEqual({
      kind: "ready",
      runtimeKey: runtime,
    })
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it("recovers only the returned ref and preserves its observed model policy", async () => {
    const owner = account()
    setup(owner)
    const runtime = getCreatedAccountRuntimeKey(owner, {
      ref: facts(owner).ref,
      facts: facts(owner),
    })!
    inventory.mockResolvedValue([{ ...runtime, id: "different" }, runtime])
    expect(
      await resolveCreatedAccountRuntimeKey(owner, {
        ref: facts(owner).ref,
        facts: null,
      }),
    ).toEqual(runtime)
    // The provider cannot reveal the key again, but the matching creation response can.
    inventory.mockResolvedValue([
      {
        ...runtime,
        capabilities: {
          ...runtime.capabilities,
          copy: false,
          verify: false,
          export: false,
          fetchRuntimeModels: false,
        },
      },
    ])
    expect(
      await resolveCreatedAccountRuntimeKey(owner, {
        ref: facts(owner).ref,
        facts: null,
        createdSecret: {
          correlation: { kind: "account-key-resource", ref: facts(owner).ref },
          displayName: "Created key",
          secret: "sk-original-create-only",
          secretAvailability: "create-response-only",
          credential: {
            accountName: owner.name,
            apiType: "openai",
            baseUrl: owner.baseUrl,
            tagIds: [],
          },
        },
      }),
    ).toEqual({ ...runtime, secret: "sk-original-create-only" })
    inventory.mockResolvedValue([{ ...runtime, id: "different" }])
    expect(
      await resolveCreatedAccountRuntimeKey(owner, {
        ref: facts(owner).ref,
        facts: null,
      }),
    ).toBeNull()
    expect(
      await resolveCreatedAccountRuntimeKey(owner, { ref: null, facts: null }),
    ).toBeNull()
  })

  it("does not infer runtime permissions from creation facts without a runtime projection", () => {
    const owner = account()
    const managementFacts = { ...facts(owner), runtimeKey: undefined }
    expect(
      getCreatedAccountRuntimeKey(owner, {
        ref: managementFacts.ref,
        facts: managementFacts,
      }),
    ).toBeNull()
  })
})

describe("definite creation failure recovery", () => {
  it("allows a new group confirmation after a definitely not-applied failure", async () => {
    const owner = account()
    const { provision } = setup(owner, creationPolicies.SelectRequirement)
    provision.mockResolvedValueOnce({
      certainty: "not-applied",
      failure: { code: "validation_failed" },
    })
    const plan = await prepareDefaultAccountKeyCreation(owner)
    if (plan.kind !== "selection-required")
      throw new Error("Expected selection")
    await expect(plan.create("opaque-one")).rejects.toThrow()
    await expect(plan.create("opaque-two")).resolves.toMatchObject({
      ref: facts(owner).ref,
    })
    expect(provision).toHaveBeenCalledTimes(2)
  })
})

it.each(["possibly-applied", "partially-applied"] as const)(
  "never replays a %s creation after another group confirmation",
  async (certainty) => {
    const owner = account()
    const { provision } = setup(owner, creationPolicies.SelectRequirement)
    provision.mockResolvedValueOnce({
      certainty,
      failure: { code: "unavailable" },
    })
    const plan = await prepareDefaultAccountKeyCreation(owner)
    if (plan.kind !== "selection-required")
      throw new Error("Expected selection")
    await expect(plan.create("opaque-one")).rejects.toThrow()
    await expect(plan.create("opaque-two")).rejects.toThrow()
    expect(provision).toHaveBeenCalledTimes(1)
  },
)

it("prefers a readable existing key and treats an undisclosable key as coverage without duplicating it", async () => {
  const owner = { ...account(), siteType: "qulink" as const }
  const visible = buildAccountKeyResourceRuntimeKeyFromFacts(
    owner,
    facts(owner),
  )
  const hidden = buildAccountKeyResourceRuntimeKeyFromFacts(owner, {
    ...facts(owner),
    ref: { ...facts(owner).ref, resourceId: "free:8" },
    runtimeKey: { ...facts(owner).runtimeKey!, secretAvailable: false },
  })
  inventory
    .mockResolvedValueOnce([visible, hidden])
    .mockResolvedValueOnce([hidden])
  await expect(ensureAccountKey(owner)).resolves.toEqual({
    kind: "ready",
    runtimeKey: visible,
  })
  await expect(ensureAccountKey(owner)).resolves.toEqual({
    kind: "ready",
    runtimeKey: hidden,
  })
})
