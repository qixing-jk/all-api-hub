import { Storage } from "@plasmohq/storage"

import {
  accountRequestIdentityFingerprint,
  savedReadFingerprint,
} from "~/services/accounts/identity/accountIdentity"
import {
  ACCOUNT_KEY_AUTO_PROVISIONING_STORAGE_KEYS as keys,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import type { SiteAccount } from "~/types"
import {
  ADD_JOB_ACTIONS as Action,
  ADD_JOB_STATUSES as Status,
  type AccountKeyAutoProvisionMode,
  type AddJobAction,
} from "~/types/accountKeyAutoProvisioning"
import {
  onStorageChanged,
  removeSessionStorageValues,
} from "~/utils/browser/storage"

import { withProvisioningLock } from "./provisioningLock"

export type AddJob = {
  accountId: string
  fingerprint: string
  identityFingerprint: string
  mode: AccountKeyAutoProvisionMode
  attempt?: number
  status: (typeof Status)[keyof typeof Status]
  completed: string[]
  covered?: number
  stopRequested?: boolean
  pending?: string
  /** Only the response from this write can recover a suspended job. */
  deliveryId?: string
  /** Digest of the input handoff allowed to settle this pending write. */
  repairClaim?: string
  profileIds: string[]
  unlinked?: boolean
  updatedAt: number
}
const storage = new Storage({ area: "local" })

/** Ignore balance refreshes while binding the work to the saved account and login. */
export const provisioningFingerprint = (account: SiteAccount) =>
  savedReadFingerprint(account, "account-key-add", 0)

/** Read local metadata only. A failed read must not be replaced by an empty queue. */
export async function readAddJobs(): Promise<AddJob[]> {
  const jobs = await storage.get<AddJob[]>(keys.ADD_JOBS)
  if (jobs !== undefined && !Array.isArray(jobs))
    throw new Error("Invalid account provisioning jobs")
  return jobs ?? []
}

/** Read the first matching record, just as the account transaction does. */
export async function readAddJob(accountId: string) {
  return (await readAddJobs()).find((job) => job.accountId === accountId)
}

/** Wake the worker and refresh lists only on changes to the local queue. */
export function onAddJobsChanged(refresh: () => void) {
  return onStorageChanged((changes, area) => {
    if (area === "local" && changes[keys.ADD_JOBS]) refresh()
  })
}

/** Called only inside the account transaction. Keep jobs out of the exported account envelope. */
export async function withNewAddJob(
  account: SiteAccount,
  mode: AccountKeyAutoProvisionMode,
): Promise<AddJob[]> {
  return [
    ...(await readAddJobs()),
    {
      accountId: account.id,
      fingerprint: await provisioningFingerprint(account),
      identityFingerprint: await accountRequestIdentityFingerprint(account),
      mode,
      status: Status.Queued,
      completed: [],
      profileIds: [],
      updatedAt: Date.now(),
    },
  ]
}

/** Mutate only a still-current job. Returning null removes it, undefined leaves it untouched. */
export function updateAddJob(
  accountId: string,
  change: (
    current: AddJob,
  ) => AddJob | null | undefined | Promise<AddJob | null | undefined>,
) {
  return withExtensionStorageWriteLock(
    STORAGE_LOCKS.ACCOUNT_STORAGE,
    async () => {
      const jobs = await readAddJobs()
      const index = jobs.findIndex((job) => job.accountId === accountId)
      if (index < 0) return
      const next = await change(jobs[index]!)
      if (next === undefined) return
      if (next === null) jobs.splice(index, 1)
      else jobs[index] = { ...next, updatedAt: Date.now() }
      await storage.set(keys.ADD_JOBS, jobs)
      return next === null ? null : jobs[index]
    },
  )
}

/** Only these states are eligible for worker pickup or interruption handling. */
export function isAddJobActive(job: AddJob) {
  return (
    job.status === Status.Queued ||
    job.status === Status.Writing ||
    job.status === Status.Retry ||
    job.status === Status.Checking
  )
}

/** Both recovery buttons resume creation under the same exclusive lock. */
export function canResumeAddJob(job: AddJob) {
  return job.status === Status.Stopped || job.status === Status.Failed
}

/** Preserve unresolved writes and responses that can still be saved. */
export function canDismissAddJob(job: AddJob) {
  return (
    !isAddJobActive(job) &&
    job.status !== Status.Uncertain &&
    job.status !== Status.Temporary
  )
}

/** Validate the action against the latest state, even when another page acted first. */
export function actOnAddJob(job: AddJob, action: AddJobAction) {
  const apply = () =>
    updateAddJob(job.accountId, (current) => {
      if (current.fingerprint !== job.fingerprint) return
      if (action === Action.Stop) {
        if (current.status === Status.Writing)
          return { ...current, stopRequested: true }
        if (current.status === Status.Queued)
          return { ...current, status: Status.Stopped }
        return
      }
      if (current.status !== job.status || isAddJobActive(current)) return
      const attempt = (current.attempt ?? 0) + 1
      // A read may overlap tab delivery. Keep the claim until coverage is
      // confirmed so proof of non-delivery can still restore the editor.
      if (action === Action.Check && current.status === Status.Uncertain)
        return { ...current, attempt, status: Status.Checking }
      if (action === Action.RetryCapture && current.status === Status.Temporary)
        return { ...current, attempt, status: Status.Retry }
      if (action === Action.Continue && canResumeAddJob(current))
        return {
          ...current,
          attempt,
          status: Status.Queued,
          stopRequested: false,
        }
      if (action === Action.Dismiss && canDismissAddJob(current)) return null
    })
  return action === Action.Continue || action === Action.RetryCapture
    ? withProvisioningLock(job.accountId, apply)
    : apply()
}

/** Remove local job state after account deletion. Profiles have an independent lifetime. */
export async function forgetAddJobs(ids: Set<string>) {
  if (!ids.size) return
  await withExtensionStorageWriteLock(
    STORAGE_LOCKS.ACCOUNT_STORAGE,
    async () => {
      const jobs = await readAddJobs()
      const remaining = jobs.filter((job) => !ids.has(job.accountId))
      if (remaining.length !== jobs.length)
        await storage.set(keys.ADD_JOBS, remaining)
      // A prior cleanup may have committed the queue but failed to clear the session.
      await removeSessionStorageValues(
        Array.from(ids, (id) => keys.ADD_SECRET_PREFIX + id),
      )
    },
  )
}
