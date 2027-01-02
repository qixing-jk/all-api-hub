import type { TFunction } from "i18next"
import { useEffect, useState, type ComponentProps } from "react"
import { useTranslation } from "react-i18next"

import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { Button } from "~/components/ui/button"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet"
import { CLAUDE_CODE_HUB_MANAGED_RESOURCE_FIELD_IDS } from "~/constants/claudeCodeHubManagedResource"
import { DONE_HUB_MANAGED_RESOURCE_FIELD_IDS } from "~/constants/doneHub"
import { NEW_API_MANAGED_RESOURCE_FIELD_IDS } from "~/constants/newApi"
import { SUB2API_MANAGED_RESOURCE_FIELD_IDS } from "~/constants/sub2api"
import { VELOERA_MANAGED_RESOURCE_FIELD_IDS } from "~/constants/veloera"
import {
  buildManagedResourceDetailFields,
  createManagedResourceDetailLabels,
} from "~/features/ManagedSiteChannels/detail/managedResourceDetailPresentation"
import {
  ManagedSiteChannelDetailView,
  type ManagedSiteChannelDetailField,
} from "~/features/ManagedSiteChannels/detail/ManagedSiteChannelDetailView"
import type { DuplicateChannelWarningDetails } from "~/features/ManagedSiteChannels/editor/ChannelDialog/context/ChannelDialogContext"
import {
  MANAGED_CHANNELS_COLUMN_IDS,
  type ManagedChannelsCell,
} from "~/features/ManagedSiteChannels/presentation/contracts"
import { presentManagedResourceRow } from "~/features/ManagedSiteChannels/presentation/managedResourcePresentation"
import { createManagedResourceRowMapper } from "~/features/ManagedSiteChannels/table/managedResourceRowMapper"
import {
  createManagedResourceColumns,
  getManagedResourcePresentationSemantics,
} from "~/features/ManagedSiteChannels/table/managedResourceTablePolicy"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions/registry"
import {
  MANAGED_RESOURCE_DISPLAY_FACT_KINDS,
  type ManagedResourceRef,
  type ResourceDisplayFacts,
} from "~/services/apiAdapters/contracts/managedResourceNative"
import { getManagedResourceRegistration } from "~/services/apiAdapters/managedResources/registry"

const modelsField = (
  models: readonly string[],
  t: TFunction,
  label = t("channelDialog:warnings.channelExists.modelsLabel", {
    count: models.length,
  }),
): ManagedSiteChannelDetailField => ({
  label,
  value: "",
  fullWidth: true,
  content: models.length ? (
    <ul className="flex flex-wrap gap-1.5">
      {models.map((model) => (
        <li
          key={model}
          className="rounded bg-muted px-2 py-0.5 font-mono text-xs"
        >
          {model}
        </li>
      ))}
    </ul>
  ) : null,
})

const modelFieldIds: ReadonlySet<string> = new Set([
  CLAUDE_CODE_HUB_MANAGED_RESOURCE_FIELD_IDS.Models,
  DONE_HUB_MANAGED_RESOURCE_FIELD_IDS.Models,
  NEW_API_MANAGED_RESOURCE_FIELD_IDS.Models,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Models,
  VELOERA_MANAGED_RESOURCE_FIELD_IDS.Models,
])

/** Uses the same policy labels and safe row projection as the channel-page modal. */
function presentNativeFields(
  facts: ResourceDisplayFacts,
  t: TFunction,
): ManagedSiteChannelDetailField[] {
  const { siteType, kind } = facts.ref
  const policy = getAccountSiteDefinition(siteType)?.managedResource
  if (!policy) return []
  const semantics = getManagedResourcePresentationSemantics(siteType)
  const fieldIds = policy.detailFieldIds
  const columns = createManagedResourceColumns(t, siteType, policy, {})
  const labels = createManagedResourceDetailLabels(siteType, kind, columns, t)
  const mapper = createManagedResourceRowMapper({ fieldIds, semantics })
  const row = presentManagedResourceRow(mapper.map(facts), t, semantics)
  const fields = fieldIds.flatMap((id): ManagedSiteChannelDetailField[] =>
    buildManagedResourceDetailFields(row, [id], labels).map((field) => {
      if (modelFieldIds.has(id) && field.value.kind === "groups") {
        return modelsField(field.value.values, t, field.label)
      }
      return { ...field, fullWidth: id === semantics.baseUrlFieldId }
    }),
  )
  const status = row.cells[MANAGED_CHANNELS_COLUMN_IDS.Status] as
    ManagedChannelsCell | undefined
  if (
    status?.kind === "status" &&
    !fieldIds.includes(MANAGED_CHANNELS_COLUMN_IDS.Status)
  )
    fields.push({
      label: t("channelDialog:warnings.channelExists.statusLabel"),
      value: status.value,
    })
  return fields
}

type DetailRead =
  | { phase: "loading" | "failed" }
  | { phase: "ready"; facts: ResourceDisplayFacts }

/** The native read runs only while its drawer is open. The match remains usable if it fails. */
function useNativeDuplicateDetail(ref: ManagedResourceRef) {
  const [result, setResult] = useState<DetailRead>({ phase: "loading" })
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const read = async () => {
      const workspace = await getManagedResourceRegistration(
        ref.siteType,
        ref.kind,
      )?.open({ signal })
      signal.throwIfAborted()
      if (!workspace) return null
      const facts = await workspace.get(ref, { signal })
      return {
        ...facts,
        fields: facts.fields.filter(
          (field) => field.kind !== MANAGED_RESOURCE_DISPLAY_FACT_KINDS.Secret,
        ),
      }
    }
    void read().then(
      (facts) => {
        if (!signal.aborted)
          setResult(facts ? { phase: "ready", facts } : { phase: "failed" })
      },
      () => {
        if (!signal.aborted) setResult({ phase: "failed" })
      },
    )
    return () => controller.abort()
  }, [ref])
  return result
}

/** Keeps match-time values visible while the native detail read loads or fails. */
function DuplicateChannelDetailFields({
  channel,
}: {
  channel: DuplicateChannelWarningDetails
}) {
  const { t } = useTranslation([
    "channelDialog",
    "managedSiteChannels",
    "common",
  ])
  const result = useNativeDuplicateDetail(channel.ref)
  const missingValue = t("common:labels.notAvailable")
  const fallback: ManagedSiteChannelDetailField[] = [
    {
      label: t("channelDialog:warnings.channelExists.idLabel"),
      value: channel.id,
    },
    {
      label: t("channelDialog:warnings.channelExists.typeLabel"),
      value: channel.type,
    },
    {
      label: t("channelDialog:warnings.channelExists.upstreamLabel"),
      value: channel.baseUrl,
      fullWidth: true,
    },
    modelsField(channel.models, t),
  ]
  if (channel.group.length)
    fallback.push({
      label: t("channelDialog:warnings.channelExists.groupLabel"),
      value: channel.group.join(", "),
    })
  if (channel.priority !== null)
    fallback.push({
      label: t("channelDialog:warnings.channelExists.priorityLabel"),
      value: String(channel.priority),
    })
  if (channel.weight !== null)
    fallback.push({
      label: t("channelDialog:warnings.channelExists.weightLabel"),
      value: String(channel.weight),
    })

  const native =
    result.phase === "ready" ? presentNativeFields(result.facts, t) : []
  const fields: ManagedSiteChannelDetailField[] = native.length
    ? native
    : fallback
  if (channel.status !== null && (!native.length || result.phase !== "ready"))
    fields.push({
      label: t("channelDialog:warnings.channelExists.statusLabel"),
      value: channel.status,
    })
  if (channel.modelMapping.length) {
    fields.push({
      label: t("channelDialog:warnings.channelExists.modelMappingLabel"),
      value: "",
      fullWidth: true,
      content: (
        <ul className="space-y-density-1">
          {channel.modelMapping.map(({ source, target }) => (
            <li
              key={source}
              className="flex flex-wrap items-baseline gap-x-1.5"
              aria-label={t(
                "channelDialog:warnings.channelExists.modelMappingDirection",
                { source, target },
              )}
            >
              <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                {source}
              </code>
              <span aria-hidden>→</span>
              <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                {target}
              </code>
            </li>
          ))}
        </ul>
      ),
    })
  }

  return (
    <div className="min-h-0 flex-1 space-y-density-4 overflow-y-auto overscroll-contain p-4 text-sm [overflow-wrap:anywhere]">
      <ManagedSiteChannelDetailView
        fields={fields}
        missingValue={missingValue}
      />
      {result.phase !== "ready" && (
        <p role="status" className="text-xs text-muted-foreground">
          {result.phase === "loading"
            ? t("channelDialog:opening.loading")
            : t("channelDialog:warnings.channelExists.detailsFallback")}
        </p>
      )}
      <p className="border-t border-border-subtle pt-3 text-xs text-muted-foreground">
        {t("channelDialog:warnings.channelExists.secretHint")}
      </p>
    </div>
  )
}

/** Shows the same native channel preview inside the duplicate workflow. */
export function DuplicateChannelDetailsSheet({
  open,
  onOpenChange,
  onCloseAutoFocus,
  channel,
  consoleUrl,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCloseAutoFocus?: ComponentProps<typeof SheetContent>["onCloseAutoFocus"]
  channel: DuplicateChannelWarningDetails
  consoleUrl?: string | null
}) {
  const { t } = useTranslation("channelDialog")
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className="w-full gap-0 sm:max-w-md"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <SheetHeader className="border-b border-border">
          <SheetDescription className="text-xs font-medium">
            {t("channelDialog:warnings.channelExists.detailsDescription")}
          </SheetDescription>
          <SheetTitle className="text-lg leading-snug [overflow-wrap:anywhere]">
            {consoleUrl ? (
              <a
                href={consoleUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline-offset-4 hover:text-primary hover:underline"
              >
                {channel.name}{" "}
                <WorkflowTransitionIcon
                  className="inline size-4 text-primary"
                  aria-hidden
                />
              </a>
            ) : (
              channel.name
            )}
          </SheetTitle>
          {consoleUrl && (
            <a
              href={consoleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-fit max-w-full items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
            >
              {t("channelDialog:warnings.channelExists.actions.openGateway")}
              <WorkflowTransitionIcon
                className="size-3.5 shrink-0"
                aria-hidden
              />
            </a>
          )}
        </SheetHeader>
        {open && (
          <DuplicateChannelDetailFields
            key={JSON.stringify([
              channel.ref.siteType,
              channel.ref.kind,
              channel.ref.scopeKey,
              channel.ref.resourceId,
            ])}
            channel={channel}
          />
        )}
        <SheetFooter className="border-t border-border sm:items-start">
          <SheetClose asChild>
            <Button variant="secondary">
              {t(
                "channelDialog:warnings.channelExists.actions.backToConfirmation",
              )}
            </Button>
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
