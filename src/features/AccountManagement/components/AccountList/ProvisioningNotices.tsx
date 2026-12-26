import { CircleCheck, Info, LoaderCircle, X } from "lucide-react"
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react"
import { useTranslation } from "react-i18next"

import { Button, IconButton, Notice } from "~/components/ui"
import { useAccountKeyProvisioning } from "~/features/TokenProvisioning/creation/useAccountKeyProvisioning"
import toast from "~/lib/notify"
import {
  actOnAddJob,
  canDismissAddJob,
  canResumeAddJob,
  isAddJobActive,
  onAddJobsChanged,
  readAddJobs,
  type AddJob,
} from "~/services/accounts/accountKeyAutoProvisioning/addJobs"
import {
  AccountKeyRepairMessageTypes,
  sendAccountKeyRepairMessage,
} from "~/services/accounts/accountKeyAutoProvisioning/messaging"
import { accountRequestIdentityFingerprint } from "~/services/accounts/identity/accountIdentity"
import { canCreateAccountKeyResources } from "~/services/accounts/keys/keyProductCapabilities"
import {
  AccountKeyResourceError,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as Failure,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import type { DisplaySiteData } from "~/types"
import {
  ADD_JOB_ACTIONS as Action,
  ADD_JOB_STATUSES as Status,
  type AddJobAction,
} from "~/types/accountKeyAutoProvisioning"
import { openApiCredentialProfilesPage, openKeysPage } from "~/utils/navigation"

const Jobs = createContext<ReadonlyMap<string, AddJob>>(new Map())

/** Ignore late reads and wake the background at most once per mounted list. */
function useProvisioningJobs() {
  const [jobs, setJobs] = useState(new Map<string, AddJob>())
  useEffect(() => {
    let revision = 0
    let wokeWorker = false
    const refresh = () => {
      const request = ++revision
      void readAddJobs()
        .then((items) => {
          if (request !== revision) return
          setJobs(new Map(items.map((item) => [item.accountId, item])))
          if (
            !wokeWorker &&
            items.some(
              (item) =>
                isAddJobActive(item) || item.status === Status.Temporary,
            )
          ) {
            wokeWorker = true
            void sendAccountKeyRepairMessage(
              AccountKeyRepairMessageTypes.ResumeAdds,
            ).catch(() => {
              /* Retry on next open. */
            })
          }
        })
        .catch(() => {
          /* Keep the last readable result. */
        })
    }
    const unsubscribe = onAddJobsChanged(refresh)
    refresh()
    return () => {
      revision++
      unsubscribe()
    }
  }, [])
  return jobs
}

/** One subscription per list, including filtered accounts without a mounted row. */
export function ProvisioningNotices({
  accounts,
  visibleIds,
  children,
}: {
  accounts: DisplaySiteData[]
  visibleIds: readonly string[]
  children: ReactNode
}) {
  const jobs = useProvisioningJobs()
  return (
    <Jobs.Provider value={jobs}>
      {jobs.size > 0 &&
        accounts
          .filter(
            (account) =>
              jobs.has(account.id) && !visibleIds.includes(account.id),
          )
          .map((account) => (
            <div key={account.id} className="px-3 pb-2 sm:px-4">
              <AccountProvisioningNotice account={account} hiddenByFilter />
            </div>
          ))}
      {children}
    </Jobs.Provider>
  )
}

/** Render jobs for this account only, with no work or dialog state for unrelated rows. */
export function AccountProvisioningNotice({
  account,
  hiddenByFilter,
}: {
  account: DisplaySiteData
  hiddenByFilter?: boolean
}) {
  const job = useContext(Jobs).get(account.id)
  return job ? (
    <JobNotice account={account} job={job} hiddenByFilter={hiddenByFilter} />
  ) : null
}

/** Render the status independently of the actions and credential links. */
function JobMessage({ job }: { job: AddJob }) {
  const { t } = useTranslation(["accountDialog", "keyManagement"])

  switch (job.status) {
    case Status.Queued:
    case Status.Writing:
      return job.stopRequested
        ? t("backgroundKeys.stopping")
        : t("backgroundKeys.running")
    case Status.Checking:
    case Status.Retry:
      return t("keyManagement:provisioning.preparing")
    case Status.Saved:
      return job.profileIds.length > 0
        ? null
        : t("keyManagement:provisioning.completed", {
            created: job.completed.length,
            covered: job.covered ?? 0,
          })
    case Status.Input:
      return t("backgroundKeys.input")
    case Status.Stopped:
      return t("keyManagement:provisioning.cancelled")
    case Status.Uncertain:
      return t("backgroundKeys.uncertain")
    case Status.Verified:
      return t("backgroundKeys.verified")
    case Status.Temporary:
      return t("backgroundKeys.temporary")
    case Status.Lost:
      return t("backgroundKeys.lost")
    case Status.Changed:
      return t("backgroundKeys.changed")
    case Status.Failed:
      return t("backgroundKeys.failed")
  }
}

/** Never enable a new row using the previous account's asynchronous comparison. */
function useRecoveryIdentity(account: DisplaySiteData, job: AddJob) {
  const required =
    job.status === Status.Input ||
    job.status === Status.Uncertain ||
    job.status === Status.Temporary
  const [checked, setChecked] = useState<{
    account: DisplaySiteData
    fingerprint?: string
  }>()
  useEffect(() => {
    if (!required) return
    let current = true
    void accountRequestIdentityFingerprint(account).then(
      (fingerprint) => {
        if (current) setChecked({ account, fingerprint })
      },
      () => {
        if (current) setChecked({ account })
      },
    )
    return () => {
      current = false
    }
  }, [account, required])
  if (!required) return true
  if (checked?.account !== account) return
  return (
    !!checked.fingerprint && checked.fingerprint === job.identityFingerprint
  )
}

/** Offer explicit recovery without automatically opening a dialog or touching the clipboard. */
function JobNotice({
  job,
  account,
  hiddenByFilter,
}: {
  job: AddJob
  account: DisplaySiteData
  hiddenByFilter?: boolean
}) {
  const { t } = useTranslation([
    "accountDialog",
    "account",
    "keyManagement",
    "common",
  ])
  const manual = useAccountKeyProvisioning()
  const active = isAddJobActive(job)
  const saved = job.status === Status.Saved
  const hasProfiles = job.profileIds.length > 0
  const act = (action: AddJobAction) =>
    void actOnAddJob(job, action).catch((error: unknown) => {
      if (
        error instanceof AccountKeyResourceError &&
        error.failure.code === Failure.Unavailable
      ) {
        toast.info(t("backgroundKeys.busy"), { position: "top-center" })
        return
      }
      toast.error(t("keyManagement:native.editor.feedback.error"))
    })
  const recovery = () => {
    if (job.status === Status.Input)
      return {
        label: t("keyManagement:provisioning.continue"),
        run: () =>
          manual.open(account, job.mode, {
            inputJob: job,
            onCompleted: () => act(Action.Dismiss),
          }),
      }
    if (canResumeAddJob(job))
      return {
        label:
          job.status === Status.Stopped
            ? t("keyManagement:provisioning.continue")
            : t("common:actions.retry"),
        run: () => act(Action.Continue),
      }
    if (job.status === Status.Uncertain)
      return {
        label: t("backgroundKeys.check"),
        run: () => act(Action.Check),
      }
    if (job.status === Status.Temporary)
      return {
        label: t("backgroundKeys.retry"),
        run: () => act(Action.RetryCapture),
      }
  }
  const action = recovery()
  const identityMatches = useRecoveryIdentity(account, job)
  const needsAccess: boolean =
    !!action && !canCreateAccountKeyResources(account)
  const hint =
    identityMatches === false
      ? t("backgroundKeys.restoreIdentity")
      : needsAccess
        ? account.disabled
          ? t("backgroundKeys.enableAccount")
          : t("backgroundKeys.checkAccess")
        : undefined
  const blocked = !identityMatches || !!hint
  const success = saved && !job.unlinked
  return (
    <>
      <Notice
        size="sm"
        tone={active ? "info" : success ? "success" : "warning"}
        className="mt-2 scroll-my-2"
        data-provisioning-status={job.status}
        data-provisioning-blocked={blocked || undefined}
        icon={
          active ? (
            <LoaderCircle className="size-4 text-primary motion-safe:animate-spin" />
          ) : success ? (
            <CircleCheck className="size-4 text-success" />
          ) : (
            <Info className="size-4 text-warning-text" />
          )
        }
        description={
          <span className="min-w-0 break-words">
            {hiddenByFilter && <strong>{account.name} · </strong>}
            <JobMessage job={job} />
            {hint && (
              <span className="block font-medium text-foreground">{hint}</span>
            )}{" "}
            {hasProfiles &&
              (job.unlinked
                ? t("backgroundKeys.unlinked")
                : t("backgroundKeys.stored"))}
          </span>
        }
        actionsLayout="inline"
        actions={
          <>
            {hasProfiles && (
              <Button
                size="xs"
                variant="link"
                onClick={() =>
                  void openApiCredentialProfilesPage({
                    profileId:
                      job.profileIds.length === 1
                        ? job.profileIds[0]
                        : undefined,
                  })
                }
              >
                {t("keyManagement:actions.openApiProfiles")}
              </Button>
            )}
            {(job.status === Status.Queued || job.status === Status.Writing) &&
              !job.stopRequested && (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => act(Action.Stop)}
                >
                  {t("backgroundKeys.stop")}
                </Button>
              )}
            {action && (
              <Button
                size="xs"
                variant="link"
                disabled={blocked}
                onClick={action.run}
              >
                {action.label}
              </Button>
            )}
            {!active && (!saved || !hasProfiles) && (
              <Button
                size="xs"
                variant="link"
                onClick={() => void openKeysPage(account.id)}
              >
                {t("account:actions.keyManagement")}
              </Button>
            )}
            {canDismissAddJob(job) && (
              <IconButton
                variant="ghost"
                size="xs"
                aria-label={t("common:actions.close")}
                onClick={() => act(Action.Dismiss)}
              >
                <X className="size-3.5" />
              </IconButton>
            )}
          </>
        }
      />
      {manual.dialog}
    </>
  )
}
