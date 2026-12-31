import { RotateCw } from "lucide-react"
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type RefObject,
} from "react"
import { useTranslation } from "react-i18next"

import { Storage } from "@plasmohq/storage"

import { Button, Checkbox, Heading5, Label, Notice } from "~/components/ui"
import { getKeyResourcePresentationPolicy } from "~/features/KeyManagement/presentation/keyResourcePresentationPolicy"
import toast from "~/lib/notify"
import { getManagedSiteCapabilities } from "~/services/apiAdapters/registry"
import { LINKED_CHANNEL_CLEANUP_STORAGE_KEY } from "~/services/core/storageKeys"
import { getCurrentManagedSiteType } from "~/services/managedSites/configuration/runtimeConfig"
import {
  getLinkedChannelCleanupSnapshot,
  runLinkedChannelCleanup,
  type LinkedChannelCleanupTask,
} from "~/services/managedSites/linkedChannelCleanup"
import { getManagedSiteLabel } from "~/services/managedSites/utils/managedSite"

/** Explicitly limits linked deletion to the currently configured managed site. */
export function LinkedChannelCleanupOption({
  checked,
  onCheckedChange,
  disabled,
}: {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
}) {
  const { t } = useTranslation("keyManagement")
  const id = useId()
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    let active = true
    void getCurrentManagedSiteType()
      .then((type) => getManagedSiteCapabilities(type).config.get())
      .then((config) => {
        if (active) {
          setAvailable(Boolean(config))
          onCheckedChange(Boolean(config))
        }
      })
      .catch(() => {
        if (active) {
          setAvailable(false)
          onCheckedChange(false)
        }
      })
    return () => {
      active = false
    }
  }, [onCheckedChange])
  if (!available) return null
  return (
    <div className="space-y-density-2">
      <div className="flex items-start gap-x-2 gap-y-density-2">
        <Checkbox
          id={id}
          checked={checked}
          disabled={disabled}
          onCheckedChange={(value) => onCheckedChange(value === true)}
        />
        <Label htmlFor={id}>{t("linkedCleanup.option")}</Label>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("linkedCleanup.description")}
      </p>
    </div>
  )
}

/** Deleting another key can add a warning before the next pending list refresh. */
export type LinkedCleanupNotices = Map<string, { id: string; count: number }>

/** Pending work remains visible even after its source key has disappeared. */
export function LinkedChannelCleanupPending({
  cleanupNotices,
  unconfirmedCleanup,
}: {
  cleanupNotices?: RefObject<LinkedCleanupNotices | null>
  unconfirmedCleanup?: { acknowledge: () => void; revoked: boolean } | null
}) {
  const { t } = useTranslation(["keyManagement", "settings"])
  const [tasks, setTasks] = useState<LinkedChannelCleanupTask[]>([])
  const [snapshotUnreadable, setSnapshotUnreadable] = useState(false)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const refreshGeneration = useRef(0)
  const [retryFailure, setRetryFailure] = useState<
    "pending" | "source" | "readback" | null
  >(null)
  const attemptedIds = useRef(new Set<string>())
  const readSnapshot = useCallback(async () => {
    // A read started before the warning was issued cannot retire it.
    const issued = new Map(cleanupNotices?.current)
    const snapshot = await getLinkedChannelCleanupSnapshot()
    return { ...snapshot, issued }
  }, [cleanupNotices])
  const acceptSnapshot = useCallback(
    ({ stored, pending, issued }: Awaited<ReturnType<typeof readSnapshot>>) => {
      const counts = new Map(
        stored.map((item) => [item.id, item.targets.length]),
      )
      for (const [taskId, notice] of issued) {
        if (
          cleanupNotices?.current?.get(taskId) === notice &&
          counts.get(taskId) !== notice.count
        ) {
          cleanupNotices.current.delete(taskId)
          toast.dismiss(notice.id)
        }
      }
      // A different deletion can become retryable during execution or readback.
      for (const id of attemptedIds.current) {
        if (!pending.some((item) => item.id === id))
          attemptedIds.current.delete(id)
      }
      setSnapshotUnreadable(false)
      setTasks(pending)
      const waitingForSource = pending.some(
        (task) => attemptedIds.current.has(task.id) && !task.sourceDeleted,
      )
      setRetryFailure(
        waitingForSource
          ? "source"
          : attemptedIds.current.size
            ? "pending"
            : null,
      )
      unconfirmedCleanup?.acknowledge()
    },
    [unconfirmedCleanup, cleanupNotices],
  )
  useEffect(() => {
    let active = true
    const refresh = () => {
      const current = ++refreshGeneration.current
      // A poll can omit just the task currently locked by this retry.
      const isCurrent = () =>
        active && !busyRef.current && current === refreshGeneration.current
      void readSnapshot().then(
        (items) => {
          if (isCurrent()) acceptSnapshot(items)
        },
        () => {
          // A remounted page has no deletion result or previous rows to fall back on.
          if (isCurrent()) setSnapshotUnreadable(true)
        },
      )
    }
    const storage = new Storage({ area: "local" })
    storage.watch({ [LINKED_CHANNEL_CLEANUP_STORAGE_KEY]: refresh })
    refresh()
    const timer = setInterval(refresh, 1000)
    return () => {
      clearInterval(timer)
      active = false
      storage.unwatch({ [LINKED_CHANNEL_CLEANUP_STORAGE_KEY]: refresh })
    }
  }, [acceptSnapshot, readSnapshot])
  if (!tasks.length && !unconfirmedCleanup && !snapshotUnreadable) return null
  const hasUnconfirmedSource = tasks.some((task) => !task.sourceDeleted)
  const revocations = tasks.filter(
    (task) =>
      getKeyResourcePresentationPolicy(task.source?.ref?.siteType).actions
        ?.deleteIsRevocation,
  )
  const confirmed = tasks.some((task) => task.sourceDeleted)
  const description = (() => {
    if (!confirmed)
      return revocations.length
        ? t("linkedCleanup.retryBeforeRevocation")
        : t("linkedCleanup.retryDescription")
    if (revocations.length && hasUnconfirmedSource)
      return t("linkedCleanup.retryMixedRevocation")
    if (revocations.length === tasks.length)
      return t("linkedCleanup.retryAfterRevocation")
    if (revocations.length) return t("linkedCleanup.retryAfterInvalidation")
    return hasUnconfirmedSource
      ? t("linkedCleanup.retryDescriptionMixed")
      : t("linkedCleanup.retryDescriptionAfterSourceDeleted")
  })()
  const targetItems = tasks.flatMap((task) =>
    task.targets.map((target) => ({
      key: `${task.id}:${target.ref.resourceId}`,
      siteLabel: getManagedSiteLabel(t, task.siteType),
      name: target.name,
    })),
  )
  return (
    <Notice
      tone="warning"
      role="alert"
      aria-live="assertive"
      data-slot="linked-cleanup-pending"
      className="mb-density-4"
      title={
        tasks.length ? (
          <Heading5>
            {t("linkedCleanup.pending", { count: targetItems.length })}
          </Heading5>
        ) : undefined
      }
      description={
        <>
          {unconfirmedCleanup ? (
            <span className="block">
              {unconfirmedCleanup.revoked
                ? t("linkedCleanup.revokedUnconfirmed")
                : t("linkedCleanup.cleanupUnconfirmed")}
            </span>
          ) : !tasks.length && !retryFailure ? (
            <span className="block">
              {t("linkedCleanup.statusUnavailable")}
            </span>
          ) : null}
          {tasks.length > 0 && (!unconfirmedCleanup || hasUnconfirmedSource) ? (
            <span className="block">{description}</span>
          ) : null}
          {retryFailure && !busy ? (
            <span className="mt-density-2 block font-medium text-warning-soft-foreground">
              {retryFailure === "readback"
                ? t("linkedCleanup.retryReadbackFailed")
                : retryFailure === "source"
                  ? t("linkedCleanup.retrySourceUnconfirmed")
                  : t("linkedCleanup.retryFailed")}
            </span>
          ) : null}
        </>
      }
      actionsLayout="inline"
      actions={
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          loading={busy}
          leftIcon={<RotateCw className="size-3.5" aria-hidden="true" />}
          onClick={async () => {
            busyRef.current = true
            setBusy(true)
            setRetryFailure(null)
            try {
              // Include tasks saved since the last poll. A failed refresh must
              // still allow retrying known tasks, rechecked under their own locks.
              const fresh = await readSnapshot().catch(() => null)
              if (fresh) acceptSnapshot(fresh)
              else if (!tasks.length) {
                setRetryFailure("readback")
                return
              }
              const retryTasks = fresh?.pending ?? tasks
              attemptedIds.current = new Set(retryTasks.map((task) => task.id))
              for (const task of retryTasks) {
                try {
                  await runLinkedChannelCleanup(task)
                } catch {
                  /* Keep pending work visible and surface retry failure below. */
                }
              }
              if (retryTasks.length) acceptSnapshot(await readSnapshot())
            } catch {
              setRetryFailure("readback")
            } finally {
              // An in-flight poll may have excluded the tasks while retry held their locks.
              refreshGeneration.current++
              setBusy(false)
              busyRef.current = false
            }
          }}
        >
          {busy ? t("linkedCleanup.retrying") : t("linkedCleanup.retry")}
        </Button>
      }
    >
      {targetItems.length ? (
        <ul className="mt-density-2 flex flex-wrap gap-1.5">
          {targetItems.map((item) => (
            <li
              key={item.key}
              className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-sm border border-border/70 bg-card px-2 py-0.5 text-xs leading-normal text-foreground"
            >
              <span className="shrink-0 text-2xs font-medium text-muted-foreground">
                {item.siteLabel}
              </span>
              <span
                aria-hidden="true"
                className="h-2.5 w-px shrink-0 bg-border-strong"
              />
              <span className="truncate font-medium" title={item.name}>
                {item.name}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </Notice>
  )
}
