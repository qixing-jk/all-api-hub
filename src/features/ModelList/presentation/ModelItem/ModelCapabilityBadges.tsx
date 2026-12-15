import {
  Braces,
  Brain,
  Eye,
  FileText,
  Image,
  Paperclip,
  Video,
  Volume2,
  Wrench,
  type LucideIcon,
} from "lucide-react"
import { useId } from "react"
import { useTranslation } from "react-i18next"

import { Badge, IconButton } from "~/components/ui"
import { HoverPopover } from "~/components/ui/HoverPopover"
import { PopoverTitle } from "~/components/ui/popover"
import {
  getModelCapabilityBadges,
  MODEL_CAPABILITY_FILTER_LABEL_KEYS,
  MODEL_CAPABILITY_FILTER_VALUES,
  type ModelCapabilitySelectionValue,
} from "~/features/ModelList/filtering/modelCapabilityFilters"
import { cn } from "~/lib/utils"
import type { ModelMetadata } from "~/services/models/modelMetadata/types"

interface ModelCapabilityBadgesProps {
  modelMetadata?: ModelMetadata
  className?: string
}

const CAPABILITY_ICONS: Record<ModelCapabilitySelectionValue, LucideIcon> = {
  [MODEL_CAPABILITY_FILTER_VALUES.IMAGE_INPUT]: Eye,
  [MODEL_CAPABILITY_FILTER_VALUES.IMAGE_OUTPUT]: Image,
  [MODEL_CAPABILITY_FILTER_VALUES.AUDIO_INPUT]: Volume2,
  [MODEL_CAPABILITY_FILTER_VALUES.AUDIO_OUTPUT]: Volume2,
  [MODEL_CAPABILITY_FILTER_VALUES.VIDEO_INPUT]: Video,
  [MODEL_CAPABILITY_FILTER_VALUES.VIDEO_OUTPUT]: Video,
  [MODEL_CAPABILITY_FILTER_VALUES.PDF]: FileText,
  [MODEL_CAPABILITY_FILTER_VALUES.REASONING]: Brain,
  [MODEL_CAPABILITY_FILTER_VALUES.TOOL_CALL]: Wrench,
  [MODEL_CAPABILITY_FILTER_VALUES.STRUCTURED_OUTPUT]: Braces,
  [MODEL_CAPABILITY_FILTER_VALUES.ATTACHMENT]: Paperclip,
}

const CAPABILITY_GROUPS: Array<{
  id: "input" | "output" | "capabilities"
  capabilities: ModelCapabilitySelectionValue[]
}> = [
  {
    id: "input",
    capabilities: [
      MODEL_CAPABILITY_FILTER_VALUES.IMAGE_INPUT,
      MODEL_CAPABILITY_FILTER_VALUES.AUDIO_INPUT,
      MODEL_CAPABILITY_FILTER_VALUES.VIDEO_INPUT,
      MODEL_CAPABILITY_FILTER_VALUES.PDF,
    ],
  },
  {
    id: "output",
    capabilities: [
      MODEL_CAPABILITY_FILTER_VALUES.IMAGE_OUTPUT,
      MODEL_CAPABILITY_FILTER_VALUES.AUDIO_OUTPUT,
      MODEL_CAPABILITY_FILTER_VALUES.VIDEO_OUTPUT,
    ],
  },
  {
    id: "capabilities",
    capabilities: [
      MODEL_CAPABILITY_FILTER_VALUES.REASONING,
      MODEL_CAPABILITY_FILTER_VALUES.TOOL_CALL,
      MODEL_CAPABILITY_FILTER_VALUES.STRUCTURED_OUTPUT,
      MODEL_CAPABILITY_FILTER_VALUES.ATTACHMENT,
    ],
  },
]

/**
 * Groups metadata-backed capabilities by how the model uses them.
 */
export function ModelCapabilityBadges({
  modelMetadata,
  className,
}: ModelCapabilityBadgesProps) {
  const { t } = useTranslation("modelList")
  const capabilityBadges = getModelCapabilityBadges(modelMetadata)
  const capabilityDescriptions: Record<ModelCapabilitySelectionValue, string> =
    {
      [MODEL_CAPABILITY_FILTER_VALUES.IMAGE_INPUT]: t(
        "modelCapabilityFilter.descriptions.imageInput",
      ),
      [MODEL_CAPABILITY_FILTER_VALUES.IMAGE_OUTPUT]: t(
        "modelCapabilityFilter.descriptions.imageOutput",
      ),
      [MODEL_CAPABILITY_FILTER_VALUES.AUDIO_INPUT]: t(
        "modelCapabilityFilter.descriptions.audioInput",
      ),
      [MODEL_CAPABILITY_FILTER_VALUES.AUDIO_OUTPUT]: t(
        "modelCapabilityFilter.descriptions.audioOutput",
      ),
      [MODEL_CAPABILITY_FILTER_VALUES.VIDEO_INPUT]: t(
        "modelCapabilityFilter.descriptions.videoInput",
      ),
      [MODEL_CAPABILITY_FILTER_VALUES.VIDEO_OUTPUT]: t(
        "modelCapabilityFilter.descriptions.videoOutput",
      ),
      [MODEL_CAPABILITY_FILTER_VALUES.PDF]: t(
        "modelCapabilityFilter.descriptions.pdf",
      ),
      [MODEL_CAPABILITY_FILTER_VALUES.REASONING]: t(
        "modelCapabilityFilter.descriptions.reasoning",
      ),
      [MODEL_CAPABILITY_FILTER_VALUES.TOOL_CALL]: t(
        "modelCapabilityFilter.descriptions.toolCall",
      ),
      [MODEL_CAPABILITY_FILTER_VALUES.STRUCTURED_OUTPUT]: t(
        "modelCapabilityFilter.descriptions.structuredOutput",
      ),
      [MODEL_CAPABILITY_FILTER_VALUES.ATTACHMENT]: t(
        "modelCapabilityFilter.descriptions.attachment",
      ),
    }
  const groupLabels: Record<(typeof CAPABILITY_GROUPS)[number]["id"], string> =
    {
      input: t("modelCapabilityFilter.groups.input"),
      output: t("modelCapabilityFilter.groups.output"),
      capabilities: t("modelCapabilityFilter.groups.capabilities"),
    }

  if (capabilityBadges.length === 0) {
    return null
  }

  return (
    <div
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-x-3 gap-y-density-1-5",
        className,
      )}
    >
      {CAPABILITY_GROUPS.map(({ id, capabilities }) => {
        const visibleCapabilities = capabilities.filter((capability) =>
          capabilityBadges.includes(capability),
        )

        if (visibleCapabilities.length === 0) {
          return null
        }

        return (
          <div
            key={id}
            className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-density-1-5"
          >
            <span className="shrink-0 text-3xs font-medium text-muted-foreground sm:text-xs">
              {groupLabels[id]}
            </span>
            {visibleCapabilities.map((capability) => {
              const Icon = CAPABILITY_ICONS[capability]
              const label = t(MODEL_CAPABILITY_FILTER_LABEL_KEYS[capability])
              const description = capabilityDescriptions[capability]
              const accessibleLabel = `${label}: ${description}`

              return (
                <Badge
                  key={capability}
                  variant="outline"
                  size="sm"
                  className="border-border-strong bg-surface-subtle text-3xs text-secondary-foreground sm:text-xs dark:bg-card/70"
                  title={accessibleLabel}
                  aria-label={accessibleLabel}
                >
                  <Icon aria-hidden="true" className="h-3 w-3" />
                  {label}
                </Badge>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

/** Missing metadata does not mean the model has no capabilities. */
export function ModelCapabilityPopover({
  modelMetadata,
}: Pick<ModelCapabilityBadgesProps, "modelMetadata">) {
  const { t } = useTranslation("modelList")
  const count = getModelCapabilityBadges(modelMetadata).length
  const titleId = useId()
  const label = t("modelCapabilityFilter.label")

  return (
    <HoverPopover
      align="end"
      side="top"
      openDelayMs={150}
      contentAriaLabelledBy={titleId}
      contentClassName="w-72 max-w-(--radix-popper-available-width) space-y-density-2"
      renderTrigger={(triggerProps) => (
        <IconButton
          type="button"
          variant="ghost"
          size="none"
          className={cn(
            "h-5.5 shrink-0 gap-1 rounded-full border border-border bg-surface-subtle px-1.75 text-secondary-foreground hover:border-primary/35 hover:bg-primary-soft hover:text-link dark:hover:bg-primary-soft",
            count === 0 && "border-dashed bg-transparent text-muted-foreground",
          )}
          aria-label={label}
          disableAutoTooltip
          disableAutoTitle
          {...triggerProps}
        >
          <Brain className="size-3.25" aria-hidden="true" />
          {count > 0 && (
            <span className="text-xs tabular-nums" aria-hidden="true">
              {count}
            </span>
          )}
        </IconButton>
      )}
    >
      <PopoverTitle id={titleId}>{label}</PopoverTitle>
      {count > 0 ? (
        <ModelCapabilityBadges
          modelMetadata={modelMetadata}
          className="flex-col items-start gap-y-density-2"
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("modelCapabilityFilter.missing")}
        </p>
      )}
    </HoverPopover>
  )
}
