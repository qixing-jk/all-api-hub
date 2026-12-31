import { RotateCw } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { useTranslation } from "react-i18next"

import { Storage } from "@plasmohq/storage"

import { Button, Checkbox, Heading5, Label, Notice } from "~/components/ui"
import { getManagedSiteCapabilities } from "~/services/apiAdapters/registry"
import { LINKED_CHANNEL_CLEANUP_STORAGE_KEY } from "~/services/core/storageKeys"
import { getCurrentManagedSiteType } from "~/services/managedSites/configuration/runtimeConfig"
import {
  getPendingLinkedChannelCleanupTasks,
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

/** Pending work remains visible even after its source key has disappeared. */
export function LinkedChannelCleanupPending() {
  const { t } = useTranslation(["keyManagement", "settings"])
  const [tasks, setTasks] = useState<LinkedChannelCleanupTask[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    let generation = 0
    const refresh = () => {
      const current = ++generation
      void getPendingLinkedChannelCleanupTasks().then((items) => {
        if (active && current === generation) setTasks(items)
      })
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
  }, [])
  if (!tasks.length || busy) return null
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
        <Heading5>
          {t("linkedCleanup.pending", { count: targetItems.length })}
        </Heading5>
      }
      description={t("linkedCleanup.retryDescription")}
      actionsLayout="inline"
      actions={
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          leftIcon={<RotateCw className="size-3.5" aria-hidden="true" />}
          onClick={async () => {
            setBusy(true)
            try {
              for (const task of tasks) {
                try {
                  await runLinkedChannelCleanup(task)
                } catch {
                  /* Keep pending work visible. */
                }
              }
            } finally {
              setTasks(await getPendingLinkedChannelCleanupTasks())
              setBusy(false)
            }
          }}
        >
          {t("linkedCleanup.retry")}
        </Button>
      }
    >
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
    </Notice>
  )
}
