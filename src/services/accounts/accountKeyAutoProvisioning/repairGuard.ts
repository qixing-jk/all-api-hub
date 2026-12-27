import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import {
  accountRequestIdentityFingerprint,
  fingerprintAccountState,
} from "~/services/accounts/identity/accountIdentity"
import {
  AccountKeyResourceError,
  ACCOUNT_KEY_MUTATION_CERTAINTIES as Certainty,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as Failure,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import type { DisplaySiteData, SiteAccount } from "~/types"
import { ADD_JOB_STATUSES as Status } from "~/types/accountKeyAutoProvisioning"

import {
  canResumeAddJob,
  isAddJobActive,
  readAddJob,
  updateAddJob,
  type AddJob,
} from "./addJobs"
import {
  provisioningUnavailable,
  withProvisioningLock,
} from "./provisioningLock"

const revisionFields = [
  "status",
  "accountId",
  "identityFingerprint",
  "fingerprint",
  "updatedAt",
  "repairClaim",
] as const

const sameJob = (current: AddJob | undefined, expected: AddJob) =>
  !!current &&
  revisionFields.every((field) => current[field] === expected[field])

/** Both sides of the handoff require the same enabled, saved account. */
async function savedIdentity(accountId: string) {
  const saved = await accountQueries.getAccountById(accountId)
  if (!saved || saved.disabled) throw provisioningUnavailable()
  return accountRequestIdentityFingerprint(saved)
}

const repairFingerprint = (
  requestId: string,
  job: AddJob,
  target: string,
  key?: string,
) =>
  fingerprintAccountState(
    JSON.stringify([
      requestId,
      revisionFields.map((field) => job[field]),
      target,
      key,
    ]),
  )

const sameOwner = (current: AddJob, input: AddJob) =>
  current.identityFingerprint === input.identityFingerprint &&
  current.fingerprint === input.fingerprint

/** A rejected second submission must guide the user to the first write's recovery. */
function assertNoPendingInput(current: AddJob | undefined, input: AddJob) {
  if (
    current?.status === Status.Uncertain &&
    sameOwner(current, input) &&
    current.pending
  )
    throw new AccountKeyResourceError(
      { code: Failure.MutationStateUncertain },
      Certainty.NotApplied,
    )
}

/** Only the originating request can clear its claim. Verified coverage or replacement wins. */
function settleInput(
  input: AddJob,
  key: string,
  claim: string,
  applied: boolean,
) {
  return updateAddJob(input.accountId, (current) => {
    if (!applied && current.repairClaim !== claim)
      assertNoPendingInput(current, input)
    if (
      (current.status !== Status.Uncertain &&
        current.status !== Status.Checking) ||
      !sameOwner(current, input) ||
      current.repairClaim !== claim ||
      current.pending !== key
    )
      return
    return {
      ...current,
      status: Status.Input,
      completed: applied
        ? [...current.completed, current.pending]
        : current.completed,
      pending: undefined,
      repairClaim: undefined,
    }
  })
}

/**
 * The sending page may have closed, releasing its lock. Claim the exact input
 * revision under the account storage lock before handing a write to the tab.
 * Only a missing receiver may re-enter this same dispatch.
 */
export function createRepairAdmission(
  accountId: string | undefined,
  requestId: string | undefined,
  expected: string,
  key: string | undefined,
) {
  let claimed: AddJob | undefined
  const tryAdmit = async () => {
    if (!accountId || !requestId) return false
    try {
      const job = await readAddJob(accountId)
      if (!job) return false
      const target = await savedIdentity(accountId)
      if (claimed)
        return (
          sameJob(job, claimed) &&
          job.pending === key &&
          target === claimed.identityFingerprint
        )
      if ((await repairFingerprint(requestId, job, target, key)) !== expected)
        return false
      // An independent manual repair must never consume another owner's job.
      if (job.status !== Status.Input)
        return (
          job.status === Status.Uncertain &&
          job.identityFingerprint !== target &&
          key === undefined
        )
      if (
        !key ||
        job.identityFingerprint !== target ||
        job.completed.includes(key)
      )
        return false
      const updated = await updateAddJob(accountId, (current) =>
        sameJob(current, job)
          ? {
              ...current,
              status: Status.Uncertain,
              pending: key,
              repairClaim: expected,
            }
          : undefined,
      )
      if (!updated) return false
      claimed = updated
      return (await savedIdentity(accountId)) === target
    } catch {
      // An unreadable account or queue cannot authorize a delayed write.
      return false
    }
  }
  // Only this dispatcher knows whether it acquired the claim. A duplicate
  // handoff can have the same digest without owning the write.
  const release = async () => {
    if (claimed && key)
      await settleInput(claimed, key, expected, false).catch(() => undefined)
  }
  return {
    async admit() {
      const allowed = await tryAdmit()
      if (!allowed) await release()
      return allowed
    },
    release,
  }
}

/** A saved row can change owners while an editor or inventory request is open. */
export async function checkAddJobBeforeRepair(
  account: SiteAccount | DisplaySiteData,
  inputJob?: AddJob,
) {
  let job = await readAddJob(account.id)
  if (inputJob) assertNoPendingInput(job, inputJob)
  if (inputJob && (inputJob.status !== Status.Input || !sameJob(job, inputJob)))
    throw provisioningUnavailable()

  // An explicit repair for another identity must leave the original pending
  // write intact. An active worker still owns this row until it settles.
  const uncertain = job?.status === Status.Uncertain
  const target =
    inputJob || uncertain
      ? await accountRequestIdentityFingerprint(account)
      : undefined
  if (
    job &&
    (isAddJobActive(job) ||
      (uncertain &&
        (!job.identityFingerprint || target === job.identityFingerprint)))
  ) {
    throw new AccountKeyResourceError({
      code: job.pending ? Failure.MutationStateUncertain : Failure.Unavailable,
    })
  }
  if (inputJob && target !== inputJob.identityFingerprint)
    throw provisioningUnavailable()

  const assertSavedIdentity = async () => {
    if ((await savedIdentity(account.id)) !== target)
      throw provisioningUnavailable()
  }
  if (target) await assertSavedIdentity()

  const assertCurrent = async () => {
    if (job) {
      const current = await readAddJob(account.id)
      if (inputJob) assertNoPendingInput(current, inputJob)
      if (!sameJob(current, job)) throw provisioningUnavailable()
    }
    if (target) await assertSavedIdentity()
  }
  // The account lock serializes entries, including adapters that retain the
  // operation guard when opening their resource session.
  let input: { key: string; claim?: string } | undefined
  const run = async <T>(write: () => Promise<T>, key?: string) => {
    if (
      !job ||
      (!target && !canResumeAddJob(job) && job.status !== Status.Temporary)
    )
      return write()
    return withProvisioningLock(account.id, async () => {
      await assertCurrent()
      if (!inputJob) return write()
      if (!key || job?.completed.includes(key)) throw provisioningUnavailable()
      input = { key }
      let result: T
      try {
        result = await write()
      } catch (error) {
        if (
          input.claim &&
          error instanceof AccountKeyResourceError &&
          error.mutationCertainty === Certainty.NotApplied
        ) {
          const restored = await settleInput(inputJob, key, input.claim, false)
          if (restored) job = restored
        }
        throw error
      }
      if (input.claim) {
        // Preserve a confirmed response (including a one-time secret) if
        // settlement fails. The durable job then still requires a check.
        const settled = await settleInput(
          inputJob,
          key,
          input.claim,
          true,
        ).catch(() => undefined)
        if (settled) job = settled
      }
      return result
    })
  }
  // A tab handoff reserves its claim at the receiver. A local transport
  // must reserve it here, before the initiating page can disappear.
  let localClaim: string | undefined
  const admitDirect = async () => {
    await assertCurrent()
    if (!input || input.claim || !job || !target) return
    const requestId = crypto.randomUUID()
    const claim = await repairFingerprint(requestId, job, target, input.key)
    const admission = createRepairAdmission(
      account.id,
      requestId,
      claim,
      input.key,
    )
    if (!(await admission.admit())) throw provisioningUnavailable()
    input.claim = claim
    localClaim = claim
  }
  const beforeMutationDispatch =
    job && target
      ? Object.assign(admitDirect, {
          repairHandoff: async (requestId: string) => {
            if (!job) throw provisioningUnavailable()
            // The transport has confirmed that this request may be handed
            // off. Only release the claim held by this exact direct attempt.
            if (inputJob && input && localClaim && input.claim === localClaim) {
              const restored = await settleInput(
                inputJob,
                input.key,
                localClaim,
                false,
              )
              if (!restored) throw provisioningUnavailable()
              job = restored
              localClaim = undefined
            }
            const fingerprint = await repairFingerprint(
              requestId,
              job,
              target,
              input?.key,
            )
            if (input) input.claim = fingerprint
            return {
              repairFingerprint: fingerprint,
              repairRequirementKey: input?.key,
            }
          },
        })
      : undefined
  return { run, beforeMutationDispatch }
}
