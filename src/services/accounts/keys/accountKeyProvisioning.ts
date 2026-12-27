import type { AddJob } from "~/services/accounts/accountKeyAutoProvisioning/addJobs"
import { checkAddJobBeforeRepair } from "~/services/accounts/accountKeyAutoProvisioning/repairGuard"
import {
  ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING,
  getAccountSiteProductProfile,
} from "~/services/accounts/accountSiteProfile"
import {
  accountKeySourceSignature,
  prepareDefaultAccountKeyCreation,
  type AccountKeyCreationOptions,
  type AccountKeyCreationPlan,
  type AccountKeyCreationResult,
} from "~/services/accounts/keys/accountKeyCreation"
import { analyzeAccountKeyProvisioningSnapshot } from "~/services/accounts/keys/accountKeyInventoryReconciliation"
import {
  isActiveAccountRuntimeKey,
  isInferenceCapableAccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import {
  createDisplayAccountApiContext,
  fetchDisplayAccountRuntimeKeys,
} from "~/services/accounts/utils/apiServiceRequest"
import {
  AccountKeyResourceError,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as Failure,
  ACCOUNT_KEY_REQUIREMENT_PROVISIONING_KINDS as ProvisioningKinds,
  type AccountKeyResourceEditor,
  type AccountKeyResourceSession,
  type EditableResourceProjection,
  type ResourceOperationOptions,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { NATIVE_RESOURCE_MUTATION_CERTAINTIES as Certainty } from "~/services/apiAdapters/contracts/resourceNative"
import type { DisplaySiteData } from "~/types"
import {
  ACCOUNT_KEY_AUTO_PROVISION_MODES as Modes,
  type AccountKeyAutoProvisionMode,
} from "~/types/accountKeyAutoProvisioning"

export type AccountKeyProvisioningEntry = {
  readonly key: string
  readonly label: string
  readonly editor?: AccountKeyResourceEditor
  create(values?: EditableResourceProjection): Promise<AccountKeyCreationResult>
}

export type AccountKeyProvisioningPlan = {
  readonly coveredCount: number
  readonly coveredKeys?: ReadonlySet<string>
  readonly entries: readonly AccountKeyProvisioningEntry[]
}

type Options = Omit<AccountKeyCreationOptions, "intent"> & {
  backgroundAdd?: boolean
  inputJob?: AddJob
}

const DEFAULT_REQUIREMENT_KEY = "default"
const WriteState = {
  Pending: "pending",
  Applied: "applied",
  Uncertain: "uncertain",
} as const
const writeGuards = new Map<
  string,
  (typeof WriteState)[keyof typeof WriteState]
>()
type WriteGuards = typeof writeGuards

type AccountKeyProvisioningSource = {
  readonly identity: string
  readonly label: string
  readonly session: AccountKeyResourceSession
  hasUsableRuntimeKey(options: ResourceOperationOptions): Promise<boolean>
  prepareDefaultCreation(
    options: ResourceOperationOptions,
  ): Promise<AccountKeyCreationPlan>
}

/** Local resource sessions share planning without retaining guards across preview restarts. */
export function createAccountKeyProvisioningPlanner(
  source: AccountKeyProvisioningSource,
) {
  const guards: WriteGuards = new Map()
  return (mode: AccountKeyAutoProvisionMode, options: Options = {}) =>
    preparePlan(source, mode, options, guards)
}

/** Holds only write state, never a response-only secret, across foreground reopenings. */
const assertWritable = (guards: WriteGuards, identity: string) => {
  const guard = guards.get(identity)
  if (guard)
    throw new AccountKeyResourceError({
      code:
        guard === WriteState.Uncertain
          ? Failure.MutationStateUncertain
          : Failure.Unavailable,
    })
}

/** A confirmed or uncertain write belongs to this plan and must never be replayed. */
function once(
  guards: WriteGuards,
  identity: string,
  operation: (
    values: EditableResourceProjection | undefined,
    markWriteStarted: () => void,
  ) => Promise<AccountKeyCreationResult>,
) {
  let pending: Promise<AccountKeyCreationResult> | undefined
  return (values?: EditableResourceProjection) =>
    (pending ??= Promise.resolve().then(async () => {
      assertWritable(guards, identity)
      guards.set(identity, WriteState.Pending)
      let writeStarted = false
      try {
        const result = await operation(values, () => {
          writeStarted = true
        })
        guards.set(identity, WriteState.Applied)
        return result
      } catch (error) {
        if (
          (error instanceof AccountKeyResourceError &&
            error.failure.code === Failure.MutationStateUncertain) ||
          (writeStarted &&
            !(
              error instanceof AccountKeyResourceError &&
              error.mutationCertainty === Certainty.NotApplied
            ))
        ) {
          guards.set(identity, WriteState.Uncertain)
          if (
            error instanceof AccountKeyResourceError &&
            error.failure.code === Failure.MutationStateUncertain
          )
            throw error
          throw new AccountKeyResourceError(
            { code: Failure.MutationStateUncertain },
            Certainty.PossiblyApplied,
          )
        } else {
          guards.delete(identity)
          pending = undefined
        }
        throw error
      }
    }))
}

/** Prepares every foreground interaction before writing; adapters own placement identities. */
export async function prepareAccountKeyProvisioning(
  account: DisplaySiteData,
  mode: AccountKeyAutoProvisionMode,
  { inputJob, ...options }: Options = {},
): Promise<AccountKeyProvisioningPlan> {
  options.signal?.throwIfAborted()
  const guard = options.backgroundAdd
    ? undefined
    : await checkAddJobBeforeRepair(account, inputJob)
  const admit = guard?.beforeMutationDispatch
  if (admit) {
    const previous = options.beforeMutationDispatch
    // Only the standalone repair check can be reconstructed in the background.
    options.beforeMutationDispatch = previous
      ? async () => {
          await previous()
          await admit()
        }
      : admit
  }
  const { accountKeyResources, request } = createDisplayAccountApiContext(
    account,
    options.protectionBypassExecution,
  )
  if (!accountKeyResources)
    throw new AccountKeyResourceError({ code: Failure.Unavailable })
  if (options.beforeMutationDispatch)
    request.beforeMutationDispatch = options.beforeMutationDispatch
  const session = await accountKeyResources.open(
    {
      account,
      request,
    },
    options,
  )
  // Preserve the previous default one-time flow: any existing key suppresses another creation.
  const keepExisting =
    options.backgroundAdd &&
    mode === Modes.Default &&
    getAccountSiteProductProfile(account.siteType).createdToken
      .secretHandling ===
      ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING.OneTimeSecretDialog
  const plan = await preparePlan(
    {
      identity: accountKeySourceSignature(account),
      label: account.name,
      session,
      hasUsableRuntimeKey: async (operationOptions) =>
        (
          await fetchDisplayAccountRuntimeKeys(account, {
            ...options,
            ...operationOptions,
          })
        ).some(
          (key) =>
            keepExisting ||
            (isActiveAccountRuntimeKey(key) &&
              isInferenceCapableAccountRuntimeKey(key)),
        ),
      prepareDefaultCreation: (operationOptions) =>
        prepareDefaultAccountKeyCreation(account, {
          ...options,
          ...operationOptions,
        }),
    },
    mode,
    options,
    options.backgroundAdd ? new Map() : writeGuards,
    inputJob?.completed,
  )
  if (!guard) return plan
  return {
    ...plan,
    entries: plan.entries.map((entry) => ({
      ...entry,
      create: (values) => guard.run(() => entry.create(values), entry.key),
    })),
  }
}

/** Plans against adapter facts while keeping coverage, validation and write guards in one owner. */
async function preparePlan(
  source: AccountKeyProvisioningSource,
  mode: AccountKeyAutoProvisionMode,
  options: Options,
  guards: WriteGuards,
  completed: readonly string[] = [],
): Promise<AccountKeyProvisioningPlan> {
  options.signal?.throwIfAborted()
  const { session } = source
  const identity = (key: string) => JSON.stringify([source.identity, key])
  const scope = await session.resolveDefaultScope(options)
  const editorEntry = (
    key: string,
    label: string,
    editor: AccountKeyResourceEditor,
  ): AccountKeyProvisioningEntry => ({
    key,
    label,
    editor,
    create: once(guards, identity(key), async (values, markWriteStarted) => {
      options.signal?.throwIfAborted()
      const projection = values ?? editor.initialValues
      const validation = editor.validate(projection)
      if (!validation.valid)
        throw new AccountKeyResourceError({
          code: Failure.ValidationFailed,
          fieldIssues: validation.issues,
        })
      markWriteStarted()
      const created = await editor.submit(projection, options)
      return { ...created, ref: created.facts?.ref ?? null }
    }),
  })

  if (mode === Modes.AllGroups && session.provisioning) {
    const provisioning = session.provisioning
    const snapshot = await provisioning.inspect(options)
    const analysis = analyzeAccountKeyProvisioningSnapshot(snapshot)
    if (analysis.incomplete)
      throw new AccountKeyResourceError(
        snapshot.partialFailure ?? { code: Failure.Unavailable },
      )
    const entries: AccountKeyProvisioningEntry[] = []
    if (!snapshot.requirements.length) {
      // Compatible New API deployments may expose no selectable groups. Only
      // a complete empty inventory may enter the native default-key workflow.
      if (
        !snapshot.items.length &&
        snapshot.emptyRequirementsAction === "default-creation"
      )
        return preparePlan(source, Modes.Default, options, guards, completed)
      throw new AccountKeyResourceError({ code: Failure.Unavailable })
    }
    for (const requirement of snapshot.requirements) {
      options.signal?.throwIfAborted()
      if (analysis.coveredRequirementKeys.has(requirement.requirementKey)) {
        guards.delete(identity(requirement.requirementKey))
        continue
      }
      // A prior page may have confirmed this group before inventory caught up.
      if (completed.includes(requirement.requirementKey)) continue
      assertWritable(guards, identity(requirement.requirementKey))
      if (requirement.provisioning.kind === ProvisioningKinds.InputRequired) {
        entries.push(
          editorEntry(
            requirement.requirementKey,
            requirement.displayName,
            await session.openCreateEditor(
              scope.scopeKey,
              options,
              undefined,
              requirement.requirementKey,
            ),
          ),
        )
      } else {
        entries.push({
          key: requirement.requirementKey,
          label: requirement.displayName,
          create: once(
            guards,
            identity(requirement.requirementKey),
            async (_values, markWriteStarted) => {
              options.signal?.throwIfAborted()
              markWriteStarted()
              const result = await provisioning.provision(
                requirement.requirementKey,
                options,
              )
              if (result.certainty !== Certainty.Applied)
                throw new AccountKeyResourceError(
                  {
                    ...result.failure,
                    ...(result.certainty !== Certainty.NotApplied
                      ? { code: Failure.MutationStateUncertain }
                      : {}),
                  },
                  result.certainty === Certainty.NotApplied
                    ? Certainty.NotApplied
                    : Certainty.PossiblyApplied,
                )
              const { ref, createdSecret } = result.value
              // Capture the response before any optional detail read can stall or lose it.
              if (options.backgroundAdd)
                return { ref, facts: null, createdSecret }
              let facts: AccountKeyCreationResult["facts"] = null
              try {
                facts = await (
                  await session.openCollection(ref.scopeKey, options)
                ).get(ref, options)
              } catch {
                /* A failed detail read cannot undo a confirmed write. */
              }
              return { ref, facts, ...(createdSecret ? { createdSecret } : {}) }
            },
          ),
        })
      }
    }
    return {
      coveredCount: analysis.coveredRequirementKeys.size,
      coveredKeys: analysis.coveredRequirementKeys,
      entries,
    }
  }

  if (await source.hasUsableRuntimeKey(options)) {
    guards.delete(identity(DEFAULT_REQUIREMENT_KEY))
    return {
      coveredCount: 1,
      coveredKeys: new Set([DEFAULT_REQUIREMENT_KEY]),
      entries: [],
    }
  }
  if (completed.includes(DEFAULT_REQUIREMENT_KEY))
    return { coveredCount: 0, entries: [] }
  assertWritable(guards, identity(DEFAULT_REQUIREMENT_KEY))
  const defaultPlan = await source.prepareDefaultCreation(options)
  if (defaultPlan.kind === "ready")
    return {
      coveredCount: 0,
      entries: [
        {
          key: DEFAULT_REQUIREMENT_KEY,
          label: source.label,
          create: once(
            guards,
            identity(DEFAULT_REQUIREMENT_KEY),
            (_values, markWriteStarted) => {
              options.signal?.throwIfAborted()
              markWriteStarted()
              return defaultPlan.create()
            },
          ),
        },
      ],
    }
  // Both manual defaults and ambiguous requirement selection use the native editor.
  return {
    coveredCount: 0,
    entries: [
      editorEntry(
        DEFAULT_REQUIREMENT_KEY,
        source.label,
        await session.openCreateEditor(scope.scopeKey, options),
      ),
    ],
  }
}
