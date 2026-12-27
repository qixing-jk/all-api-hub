import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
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
import {
  ACCOUNT_KEY_AUTO_PROVISIONING_STORAGE_KEYS as keys,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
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
async function currentAccount(job: AddJob, locked = false) {
  // The migrating reader can take the storage lock itself.
  const account = locked
    ? (await accountConfigStore.read()).accounts.find(
        (item) => item.id === job.accountId,
      )
    : await accountQueries.getAccountById(job.accountId)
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
  const updated = await updateAttempt(job, async (current) => {
    if (current.status !== Status.Queued) return
    if (!(await currentAccount(current, true)))
      return { ...current, status: Status.Changed }
    return {
      ...current,
      status: Status.Writing,
      pending: key,
      deliveryId: crypto.randomUUID(),
    }
  })
  if (!updated || updated.status !== Status.Writing)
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

/** Only accept session data for this exact provider write. */
async function retainedResponse(job: AddJob) {
  if (!job.deliveryId) return
  const key = cacheKey(job)
  const cached = (await getSessionStorageValues(key))[key] as
    { deliveryId: string; secret: CreatedRuntimeSecret } | undefined
  return cached?.deliveryId === job.deliveryId ? cached.secret : undefined
}

/** Serialize session retention with deletion and reject superseded writes. */
async function retainResponse(job: AddJob, secret: CreatedRuntimeSecret) {
  let retained = false
  const retain = () =>
    updateAttempt(job, async (current) => {
      if (current.status !== Status.Writing || !current.deliveryId) return
      retained = await setSessionStorageValues({
        [cacheKey(job)]: { deliveryId: current.deliveryId, secret },
      })
    })
  // Retry a transient read with the same ownership and deletion checks.
  await retain().catch(retain)
  return retained
}

/** Cache only an undelivered response. Never fall back to persistent job metadata for plaintext. */
async function capture(
  job: AddJob,
  secret: CreatedRuntimeSecret,
): Promise<Delivery> {
  try {
    // Deletion can finish while the provider request is in flight. Admit
    // library capture against the same queue and account snapshot as deletion.
    let owned = false
    let sameIdentity = false
    await updateAttempt(job, async (current) => {
      if (current.status !== Status.Writing && current.status !== Status.Retry)
        return
      const account = (await accountConfigStore.read()).accounts.find(
        (item) => item.id === current.accountId,
      )
      if (!account) return
      owned = true
      sameIdentity =
        (await accountRequestIdentityFingerprint(account)) ===
        current.identityFingerprint
    })
    if (!owned) return {}
    const input = creationProfileInput(secret)
    if (!sameIdentity) {
      // Allow recovery under the original login. When session storage is
      // unavailable, preserve the response without linking the replacement.
      if (job.status === Status.Retry || (await retainResponse(job, secret)))
        return { status: Status.Temporary }
      delete input.locator
    }
    const result = await captureProfileFromAccountToken(input)
    return {
      profileIds: [...job.profileIds, result.profile.id],
      unlinked:
        job.unlinked || !sameIdentity || result.status !== captures.Captured,
    }
  } catch {
    if (job.status === Status.Retry) return { status: Status.Temporary }
    const retained = await retainResponse(job, secret)
    return { status: retained ? Status.Temporary : Status.Lost }
  }
}

/** Retry only the failed capture, using this browser session's response. */
async function retryCapture(job: AddJob) {
  const key = cacheKey(job)
  const secret = await retainedResponse(job)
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
          }
        : undefined,
    )
  if (job.status === Status.Writing) {
    // If the session read fails, leave Writing intact until the next wake.
    const response = await retainedResponse(job)
    await updateAttempt(job, (current) => {
      if (
        current.status !== Status.Writing ||
        current.deliveryId !== job.deliveryId
      )
        return
      if (!response || !current.pending)
        return { ...current, status: Status.Uncertain }
      return {
        ...current,
        status: Status.Temporary,
        completed: [...current.completed, current.pending],
        pending: undefined,
      }
    })
    return
  }
  try {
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
      const pending = job.pending
      if (!pending || !plan.coveredKeys?.has(pending)) {
        await finish(Status.Uncertain)
        return
      }
      await updateAttempt(job, (current) => {
        if (current.status !== Status.Checking || current.pending !== pending)
          return
        const completed = [...current.completed, pending]
        const remaining = plan.entries.some(
          (entry) => !completed.includes(entry.key),
        )
        return {
          ...current,
          completed,
          pending: undefined,
          repairClaim: undefined,
          status: remaining ? Status.Stopped : Status.Verified,
        }
      })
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
  const jobs = await withExtensionStorageWriteLock(
    STORAGE_LOCKS.ACCOUNT_STORAGE,
    async () => {
      const current = await readAddJobs()
      // A deletion can commit before the session cleanup succeeds.
      try {
        const session = await getSessionStorageValues(null)
        const owned = new Set(current.map(cacheKey))
        const orphaned = Object.keys(session).filter(
          (key) => key.startsWith(keys.ADD_SECRET_PREFIX) && !owned.has(key),
        )
        if (orphaned.length) await removeSessionStorageValues(orphaned)
      } catch {
        // Retry on the next wake without blocking active accounts.
      }
      return current
    },
  )
  await Promise.all(
    jobs.map(async (job) => {
      if (job.status === Status.Temporary) {
        if (!(await retainedResponse(job)))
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
