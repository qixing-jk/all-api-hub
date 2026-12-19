import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { useCurrentTime } from "~/hooks/useCurrentTime"
import toast from "~/lib/notify"
import {
  hasUsageHistoryIssue,
  isUsageHistoryFresh,
  needsUsageHistorySync,
} from "~/services/history/usageHistory/freshness"
import { sendUsageHistoryMessage } from "~/services/history/usageHistory/messaging"
import { UsageHistoryMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import {
  USAGE_HISTORY_SCHEDULE_MODE,
  USAGE_HISTORY_SYNC_STATES,
  type UsageHistoryPreferences,
} from "~/types/usageHistory"
import { getErrorMessage } from "~/utils/core/error"

import type { useUsageAnalyticsData } from "../data/useUsageAnalyticsData"

export const USAGE_SYNC_MODES = {
  Manual: "manual",
  PageOpen: "pageOpen",
  PendingOnly: "pendingOnly",
} as const

type UsageSyncMode = (typeof USAGE_SYNC_MODES)[keyof typeof USAGE_SYNC_MODES]

type Run = {
  runId: string
  total: number
  completed: number
  cancelling: boolean
}

/** Share one serialized background run across header, page entry and the health sheet. */
export function useUsageSync(
  data: ReturnType<typeof useUsageAnalyticsData>,
  config: UsageHistoryPreferences,
  preview: boolean,
  preferencesReady: boolean,
) {
  const { t } = useTranslation("usageAnalytics")
  const [open, setOpen] = useState(false)
  const [reloading, setReloading] = useState(false)
  const [run, setRun] = useState<Run | null>(null)
  const active = useRef<string | null>(null)
  const checked = useRef(false)
  const { store, loadData, enabledAccounts } = data
  const now = useCurrentTime()
  const ids = useMemo(() => enabledAccounts.map((a) => a.id), [enabledAccounts])
  const status = (id: string) => store?.accounts[id]?.status
  const stale = useMemo(() => {
    if (!store) return []
    return ids.filter((id) =>
      needsUsageHistorySync(store.accounts[id]?.status, now),
    )
  }, [ids, store, now])
  const issues = ids.filter((id) => hasUsageHistoryIssue(status(id)))
  // Unsupported accounts affect health but are not automatic retry targets.
  const problemCount = ids.filter((id) => {
    const current = status(id)
    return (
      hasUsageHistoryIssue(current) ||
      current?.state === USAGE_HISTORY_SYNC_STATES.Unsupported
    )
  }).length
  const fresh = ids.filter((id) => isUsageHistoryFresh(status(id), now)).length
  const latest = Math.max(0, ...ids.map((id) => status(id)?.lastSuccessAt ?? 0))
  const sync = useCallback(
    async (
      accountIds: string[],
      mode: UsageSyncMode = USAGE_SYNC_MODES.Manual,
    ) => {
      if (active.current || preview || !accountIds.length) return
      const pageOpen = mode === USAGE_SYNC_MODES.PageOpen
      const runId = crypto.randomUUID()
      active.current = runId
      setRun({
        runId,
        total: accountIds.length,
        completed: 0,
        cancelling: false,
      })
      try {
        const result = await sendUsageHistoryMessage(
          UsageHistoryMessageTypes.SyncNow,
          {
            runId,
            accountIds,
            pageOpen,
            pendingOnly: mode === USAGE_SYNC_MODES.PendingOnly,
          },
        )
        if (!result?.success) throw Error(result?.error)
        if (result.data && !pageOpen && !result.data.cancelled) {
          const { totals, perAccount } = result.data
          const partial = perAccount.filter((account) => account.partial).length
          if (partial || totals.error || totals.skipped || totals.unsupported)
            toast.warning(
              t("messages.warning.syncCompletedWithIssues", {
                ...totals,
                success: totals.success - partial,
                partial,
              }),
              {
                action: {
                  label: t("syncTab.actions.viewStatus"),
                  onClick: () => setOpen(true),
                },
              },
            )
          else toast.success(t("messages.success.syncCompleted", totals))
        }
      } catch (error) {
        toast.error(
          t("messages.error.syncFailed", { error: getErrorMessage(error) }),
        )
      } finally {
        setRun(null)
        setReloading(true)
        try {
          await loadData({ trackAnalytics: !pageOpen })
        } finally {
          active.current = null
          setReloading(false)
        }
      }
    },
    [preview, loadData, t],
  )
  useEffect(() => {
    if (
      checked.current ||
      !preferencesReady ||
      preview ||
      !store ||
      data.isLoading ||
      data.loadError
    )
      return
    checked.current = true
    if (
      config.enabled &&
      config.scheduleMode !== USAGE_HISTORY_SCHEDULE_MODE.MANUAL
    )
      void sync(stale, USAGE_SYNC_MODES.PageOpen)
  }, [
    config,
    data.isLoading,
    data.loadError,
    preferencesReady,
    preview,
    store,
    stale,
    sync,
  ])
  const runId = run?.runId
  useEffect(() => {
    if (!runId) return
    const timer = setInterval(() => {
      void sendUsageHistoryMessage(UsageHistoryMessageTypes.ControlSync, {
        runId,
      })
        .then((progress) => {
          if (progress)
            setRun((prev) =>
              prev?.runId === runId && progress.completed > prev.completed
                ? { ...prev, completed: progress.completed }
                : prev,
            )
        })
        .catch(() => {
          /* The owning request reports runtime failures. */
        })
    }, 750)
    return () => clearInterval(timer)
  }, [runId])
  const cancel = async () => {
    if (!run || run.cancelling) return
    setRun({ ...run, cancelling: true })
    try {
      const progress = await sendUsageHistoryMessage(
        UsageHistoryMessageTypes.ControlSync,
        {
          runId: run.runId,
          cancel: true,
        },
      )
      if (progress) return
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
    setRun((current) =>
      current?.runId === run.runId
        ? { ...current, cancelling: false }
        : current,
    )
  }
  return {
    run,
    busy: Boolean(run) || reloading,
    sync,
    cancel,
    ids,
    stale,
    issues,
    problemCount,
    fresh,
    latest,
    open,
    setOpen,
    preview,
    config,
  }
}
