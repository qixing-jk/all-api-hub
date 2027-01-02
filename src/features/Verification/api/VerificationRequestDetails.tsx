import { Copy } from "lucide-react"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Button, CollapsibleSection, Heading6 } from "~/components/ui"
import {
  feedbackToneStyles,
  type FeedbackTone,
} from "~/components/ui/feedbackTone"
import { cn } from "~/lib/utils"

import { formatLatency, safeJsonStringify } from "./utils"
import { VerificationOutputText } from "./VerificationOutputText"

const REQUEST_FIELDS = ["input", "output"] as const
type RequestField = (typeof REQUEST_FIELDS)[number]
type RequestFields = Partial<Record<RequestField, unknown>>
type RequestPreview = {
  failed: boolean
  message: string
  status?: number
  latencyMs: number
  /** Override the default failed/ok indicator when a response can still be unusable. */
  tone?: FeedbackTone
  /** Short status chip rendered next to the HTTP status. */
  badge?: ReactNode
}
export type VerificationRequestDetailsProps = RequestFields & {
  label?: string
  preview?: RequestPreview
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /** Host-owned explanation or recovery, shown above the raw exchange. */
  footer?: ReactNode
}

/** One disclosure per exchange. Hosts supply values, never a replacement renderer. */
export function VerificationRequestDetails({
  label,
  preview,
  input,
  output,
  open,
  defaultOpen,
  onOpenChange,
  footer,
}: VerificationRequestDetailsProps) {
  const { t } = useTranslation("aiApiVerification")
  const title = label ?? t("verifyDialog.generation.requestDetails")
  return (
    <section
      className="@container/requests"
      aria-label={title}
      data-verification-request=""
    >
      <CollapsibleSection
        open={open}
        defaultOpen={defaultOpen}
        onOpenChange={onOpenChange}
        className="-mx-2"
        buttonClassName="py-density-3 [&>span]:flex-1"
        panelClassName="mt-0 space-y-density-3 rounded-none border-0 bg-transparent pt-0"
        title={
          preview ? <RequestSummary title={title} preview={preview} /> : title
        }
      >
        {footer}
        <VerificationRequestFields input={input} output={output} />
      </CollapsibleSection>
    </section>
  )
}

/** The error, status and time stay visible while the raw exchange is collapsed. */
function RequestSummary({
  title,
  preview,
}: {
  title: string
  preview: RequestPreview
}) {
  const { t } = useTranslation("aiApiVerification")
  const { failed, status, message, latencyMs, tone, badge } = preview
  const { Icon, indicator } =
    feedbackToneStyles[tone ?? (failed ? "warning" : "success")]
  return (
    <span className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-density-3 gap-y-density-1 @md/requests:grid-cols-[auto_auto_minmax(0,1fr)_auto]">
      <span className="flex min-w-0 items-center gap-density-2 text-sm font-medium [overflow-wrap:anywhere] whitespace-normal text-foreground tabular-nums">
        <Icon aria-hidden="true" className={cn("size-4 shrink-0", indicator)} />
        {title}
      </span>
      <span className="flex min-w-0 items-center gap-density-1 font-medium tabular-nums">
        <span className="shrink-0">
          {status
            ? "HTTP " + status
            : t("verifyDialog.tools.identity.requestFailed")}
        </span>
        {badge}
      </span>
      <span
        dir="auto"
        className="col-span-full row-start-2 truncate text-sm text-muted-foreground @md/requests:col-auto @md/requests:row-auto"
        title={message}
      >
        {message}
      </span>
      <span className="text-muted-foreground tabular-nums">
        {formatLatency(latencyMs)}
      </span>
    </span>
  )
}

/** Display and copy exactly the same formatted values from the live result. */
function VerificationRequestFields(fields: RequestFields) {
  const { t } = useTranslation("aiApiVerification")
  const [feedback, setFeedback] = useState<{
    side: RequestField
    message: string
  }>()
  const copy = async (side: RequestField, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setFeedback({ side, message: t("verifyDialog.details.copied") })
    } catch {
      setFeedback({ side, message: t("common:feedback.copyFailed") })
    }
  }
  return (
    <>
      {REQUEST_FIELDS.map((side) => {
        const value = fields[side]
        if (value === undefined) return null
        const text = safeJsonStringify(value)
        return (
          <section
            key={side}
            data-verification-field={side}
            className="space-y-2"
          >
            <div className="flex items-center justify-between gap-density-2">
              <Heading6 className="text-xs text-muted-foreground">
                {side === "input"
                  ? t("verifyDialog.details.input")
                  : t("verifyDialog.details.output")}
              </Heading6>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => copy(side, text)}
              >
                <Copy className="size-3.5" aria-hidden="true" />
                {side === "input"
                  ? t("verifyDialog.details.copyInput")
                  : t("verifyDialog.details.copyOutput")}
              </Button>
            </div>
            {feedback?.side === side && (
              <p role="status" className="text-xs text-muted-foreground">
                {feedback.message}
              </p>
            )}
            <VerificationOutputText text={text} />
          </section>
        )
      })}
    </>
  )
}
