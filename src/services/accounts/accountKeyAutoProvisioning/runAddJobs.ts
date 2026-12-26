import { accountPresentation } from "~/services/accounts/accountStorage/accountPresentation"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { accountRequestIdentityFingerprint } from "~/services/accounts/identity/accountIdentity"
import { prepareAccountKeyProvisioning } from "~/services/accounts/keys/accountKeyProvisioning"
import type { CreatedRuntimeSecret } from "~/services/accounts/keys/createdRuntimeSecret"
import {
  canCreateAccountKeyResources,
  getAccountKeyInventoryAvailability,
} from "~/services/accounts/keys/keyProductCapabilities"
import {
  AccountKeyResourceError,
  ACCOUNT_KEY_MUTATION_CERTAINTIES as Certainty,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as Failure,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { INVENTORY_SECRET_AVAILABILITIES as availability } from "~/services/apiAdapters/contracts/inventorySecret"
import {
  captureProfileFromAccountToken,
  creationProfileInput,
} from "~/services/apiCredentialProfiles/accountImport/accountTokenImport"
import { API_CREDENTIAL_PROFILE_CAPTURE_STATUSES as captures } from "~/services/apiCredentialProfiles/links/contracts"
import { ACCOUNT_KEY_AUTO_PROVISIONING_STORAGE_KEYS as keys } from "~/services/core/storageKeys"
import { ADD_JOB_STATUSES as Status } from "~/types/accountKeyAutoProvisioning"
import {
  getSessionStorageValues,
  removeSessionStorageValues,
  setSessionStorageValues,
} from "~/utils/browser/storage"

import {
  isAddJobActive,
  onAddJobsChanged,
  provisioningFingerprint,
  readAddJob,
  readAddJobs,
  updateAddJob,
  type AddJob,
} from "./addJobs"
import {
  AccountKeyRepairMessageTypes,
  onAccountKeyRepairMessage,
} from "./messaging"

const active = new Map<string, Promise<void>>()

/** A stopped inspection may finish after a manual repair and a new attempt. */
function updateAttempt(
  job: AddJob,
  change: Parameters<typeof updateAddJob>[1],
) {
  return updateAddJob(job.accountId, (current) =>
    current.fingerprint === job.fingerprint && current.attempt === job.attempt
      ? change(current)
      : undefined,
  )
}

/** Recheck the saved identity and provider permissions before every write. */
async function currentAccount(job: AddJob) {
  const account = await accountQueries.getAccountById(job.accountId)
  if (
    !account ||
    account.disabled ||
    (await accountRequestIdentityFingerprint(account)) !==
      job.identityFingerprint ||
    // A login renewal permits read-only reconciliation and delivery of an
    // existing response. New writes still require the original saved login.
    (job.status === Status.Queued &&
      (await provisioningFingerprint(account)) !== job.fingerprint)
  )
    return
  const display = accountPresentation.convertToDisplayData(account)
  return canCreateAccountKeyResources(display) ? display : undefined
}

/** Record the pending group only once the transport is ready to send its write. */
async function admitWrite(job: AddJob, key: string) {
  const eligible = await currentAccount(job)
  const updated = await updateAttempt(job, (current) => {
    if (!eligible)
      return isAddJobActive(current)
        ? { ...current, status: Status.Changed }
        : undefined
    return current.status === Status.Queued
      ? { ...current, status: Status.Writing, pending: key }
      : undefined
  })
  if (!eligible || !updated)
    throw new AccountKeyResourceError(
      { code: Failure.Unavailable },
      Certainty.NotApplied,
    )
}

type Delivery = {
  profileIds?: string[]
  unlinked?: boolean
  status?: typeof Status.Temporary | typeof Status.Lost
}

const cacheKey = (job: AddJob) => keys.ADD_SECRET_PREFIX + job.accountId

/** Cache only an undelivered response. Never fall back to persistent job metadata for plaintext. */
async function capture(
  job: AddJob,
  secret: CreatedRuntimeSecret,
): Promise<Delivery> {
  try {
    const result = await captureProfileFromAccountToken(
      creationProfileInput(secret),
    )
    return {
      profileIds: [...job.profileIds, result.profile.id],
      unlinked: job.unlinked || result.status !== captures.Captured,
    }
  } catch {
    const retained =
      job.status === Status.Retry ||
      (await setSessionStorageValues({ [cacheKey(job)]: secret }))
    return { status: retained ? Status.Temporary : Status.Lost }
  }
}

/** Retry only the failed capture, using this browser session's response. */
async function retryCapture(job: AddJob) {
  const key = cacheKey(job)
  const secret = (await getSessionStorageValues(key))[key] as
    CreatedRuntimeSecret | undefined
  const result: Delivery = secret
    ? await capture(job, secret)
    : { status: Status.Lost }
  await updateAttempt(job, (current) => ({
    ...current,
    status: current.stopRequested ? Status.Stopped : Status.Queued,
    ...result,
  }))
  if (!result.status)
    await removeSessionStorageValues(key).catch(() => {
      /* browser exit clears the session */
    })
}

/** Keep an uncertain write or an undelivered response available for explicit recovery. */
async function recordFailure(job: AddJob, error: unknown) {
  const rejected =
    error instanceof AccountKeyResourceError &&
    error.mutationCertainty === Certainty.NotApplied
  await updateAttempt(job, (current) => {
    if (!isAddJobActive(current)) return
    if (current.status === Status.Retry)
      return { ...current, status: Status.Temporary }
    if ((current.pending && !rejected) || current.status === Status.Checking)
      return { ...current, status: Status.Uncertain }
    return {
      ...current,
      status: current.stopRequested ? Status.Stopped : Status.Failed,
      pending: undefined,
    }
  })
}

/** Inspect missing groups, persist dispatch intent, and retain each confirmed result before proceeding. */
async function run(job: AddJob) {
  const { accountId } = job
  const finish = (status: AddJob["status"]) =>
    updateAttempt(job, (current) =>
      isAddJobActive(current)
        ? {
            ...current,
            status,
            ...(status === Status.Verified && { repairClaim: undefined }),
          }
        : undefined,
    )
  try {
    if (job.status === Status.Writing) {
      await finish(Status.Uncertain)
      return
    }
    const account = await currentAccount(job)
    if (!account) {
      // Unavailability proves neither coverage nor loss of a cached response.
      if (job.status === Status.Checking) await finish(Status.Uncertain)
      else if (job.status === Status.Retry) await finish(Status.Temporary)
      else await finish(Status.Changed)
      return
    }
    if (job.status === Status.Retry) {
      await retryCapture(job)
      const resumed = await readAddJob(accountId)
      if (resumed?.status !== Status.Queued || resumed.attempt !== job.attempt)
        return
      job = resumed
    }
    // A create may itself read inventory. Persist intent only when transport admits the write.
    let admit: (() => Promise<void>) | undefined
    const plan = await prepareAccountKeyProvisioning(account, job.mode, {
      backgroundAdd: true,
      beforeMutationDispatch: async () => admit?.(),
    })
    if (job.status === Status.Checking) {
      // Check only. A delayed inventory cannot disprove a previous dispatch.
      await finish(
        job.pending && plan.coveredKeys?.has(job.pending)
          ? Status.Verified
          : Status.Uncertain,
      )
      return
    }
    const remaining = plan.entries.filter(
      (entry) => !job.completed.includes(entry.key),
    )
    if (remaining.some((entry) => entry.editor)) {
      await finish(Status.Input)
      return
    }
    for (const entry of remaining) {
      if (!(await currentAccount(job))) {
        await finish(Status.Changed)
        return
      }
      admit = async () => {
        await admitWrite(job, entry.key)
        admit = undefined
      }
      const { createdSecret } = await entry.create()
      let delivery: Delivery = {}
      if (
        createdSecret?.secretAvailability === availability.CreateResponseOnly
      ) {
        delivery = await capture(job, createdSecret)
      } else if (
        !createdSecret &&
        getAccountKeyInventoryAvailability(account.siteType) ===
          availability.CreateResponseOnly
      ) {
        delivery = { status: Status.Lost }
      }
      const updated = await updateAttempt(job, (current) => ({
        ...current,
        status: current.stopRequested ? Status.Stopped : Status.Queued,
        pending: undefined,
        completed: [...current.completed, entry.key],
        ...delivery,
      }))
      if (updated?.status !== Status.Queued) return
      job = updated
    }
    await updateAttempt(job, (current) =>
      current.status === Status.Queued
        ? {
            ...current,
            status: Status.Saved,
            covered:
              plan.coveredCount -
              job.completed.filter((key) => plan.coveredKeys?.has(key)).length,
          }
        : undefined,
    )
  } catch (error) {
    await recordFailure(job, error)
  }
}

/** Service-worker wakes may overlap the change events produced by this worker. */
export async function resumeAddJobs() {
  const jobs = await readAddJobs()
  await Promise.all(
    jobs.map(async (job) => {
      if (job.status === Status.Temporary) {
        const key = cacheKey(job)
        if (!(await getSessionStorageValues(key))[key])
          await updateAddJob(job.accountId, (current) =>
            current.status === Status.Temporary
              ? { ...current, status: Status.Lost }
              : undefined,
          )
        return
      }
      if (!isAddJobActive(job)) return
      const key = JSON.stringify([job.accountId, job.fingerprint, job.attempt])
      if (!active.has(key))
        active.set(
          key,
          run(job).finally(() => active.delete(key)),
        )
      return active.get(key)
    }),
  )
}

/** Register synchronously to catch both account saves and startup recovery. */
export function setupAddJobs() {
  const resume = () =>
    void resumeAddJobs().catch(() => {
      /* Preserve durable work for the next wake. */
    })
  onAccountKeyRepairMessage(AccountKeyRepairMessageTypes.ResumeAdds, resume)
  onAddJobsChanged(resume)
  resume()
}
