import { useId, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  Button,
  Checkbox,
  FormField,
  Heading4,
  InlineMessage,
  Textarea,
} from "~/components/ui"
import type { DirectoryGate } from "~/services/integrations/aiApiDirectory/featureFlags"
import {
  previewDirectoryObservations,
  submitDirectoryObservations,
  type DirectoryObservationPreview,
} from "~/services/integrations/aiApiDirectory/observationContributor"

interface DirectoryObservationSectionProps {
  gate: DirectoryGate
  acceptedAt: string | null
  loading: boolean
  busy: boolean
  onOptInChange: (optIn: boolean) => Promise<void>
  onBlocked: () => Promise<void>
}

type Outcome =
  | Awaited<ReturnType<typeof submitDirectoryObservations>>
  | Exclude<
      Awaited<ReturnType<typeof previewDirectoryObservations>>["status"],
      "ready"
    >

/** Review the complete contribution body before explicitly sending it. */
export function DirectoryObservationSection({
  gate,
  acceptedAt,
  loading,
  busy,
  onOptInChange,
  onBlocked,
}: DirectoryObservationSectionProps) {
  const { t } = useTranslation("importExport")
  const headingId = useId()
  const optInId = useId()
  const [review, setReview] = useState<{
    acceptedAt: string
    preview: DirectoryObservationPreview
  } | null>(null)
  const [action, setAction] = useState<"preview" | "submit" | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const preview =
    gate.effectiveEnabled && review?.acceptedAt === acceptedAt
      ? review.preview
      : null
  const blocked = busy || loading || action !== null
  const gateMessage = {
    remoteOff: t("directory.observation.remoteOff"),
    unavailable: t("directory.observation.statusUnavailable"),
    version: t("directory.observation.version"),
    localOff: null,
    enabled: null,
  }[gate.reason]
  const messages: Record<Outcome, string> = {
    accepted: t("directory.observation.accepted"),
    duplicate: t("directory.observation.duplicate"),
    blocked: t("directory.observation.blocked"),
    empty: t("directory.observation.empty"),
    failed: t("directory.observation.failed"),
    tooLarge: t("directory.observation.tooLarge"),
    invalid: t("directory.observation.invalid"),
    forbidden: t("directory.observation.forbidden"),
    conflict: t("directory.observation.conflict"),
    unavailable: t("directory.observation.unavailable"),
    network: t("directory.observation.network"),
  }
  const succeeded = outcome === "accepted" || outcome === "duplicate"
  const rejected =
    outcome === "invalid" ||
    outcome === "forbidden" ||
    outcome === "conflict" ||
    outcome === "tooLarge"

  const generatePreview = async () => {
    if (blocked || !gate.effectiveEnabled || !acceptedAt) return
    setReview(null)
    setOutcome(null)
    setAction("preview")
    const result = await previewDirectoryObservations()
    if (result.status === "ready")
      setReview({ acceptedAt, preview: result.preview })
    else {
      setOutcome(result.status)
      if (result.status === "blocked") await onBlocked()
    }
    setAction(null)
  }

  const submitPreview = async () => {
    if (blocked || !preview || succeeded || rejected) return
    setOutcome(null)
    setAction("submit")
    const result = await submitDirectoryObservations(preview)
    setOutcome(result)
    if (result === "blocked") {
      setReview(null)
      await onBlocked()
    }
    setAction(null)
  }

  return (
    <section
      aria-labelledby={headingId}
      className="min-w-0 space-y-3 border-t border-border pt-4"
    >
      <div className="space-y-1">
        <Heading4 as="h3" id={headingId}>
          {t("directory.observation.title")}
        </Heading4>
        <p className="text-sm text-muted-foreground">
          {t("directory.observation.description")}
        </p>
      </div>
      {(loading || gateMessage) && (
        <InlineMessage role="status" tone={loading ? "neutral" : "warning"}>
          {loading ? t("directory.observation.checking") : gateMessage}
        </InlineMessage>
      )}
      {(gate.remoteEnabled || acceptedAt) && (
        <div className="flex items-start gap-3">
          <Checkbox
            id={optInId}
            className="mt-0.5"
            checked={acceptedAt !== null}
            disabled={blocked}
            onCheckedChange={(checked) => {
              setReview(null)
              setOutcome(null)
              void onOptInChange(checked === true)
            }}
          />
          <label htmlFor={optInId} className="text-sm">
            {t("directory.observation.enable")}
          </label>
        </div>
      )}
      {gate.effectiveEnabled && (
        <Button
          variant="outline"
          disabled={blocked}
          onClick={() => void generatePreview()}
        >
          {action === "preview"
            ? t("directory.observation.generating")
            : t("directory.observation.preview")}
        </Button>
      )}
      {preview && (
        <>
          <p className="text-sm text-muted-foreground" role="note">
            {t("directory.observation.summary", preview.summary)}
          </p>
          <FormField label={t("directory.observation.json")}>
            {(control) => (
              <Textarea
                {...control}
                className="font-mono"
                rows={10}
                readOnly
                value={preview.json}
              />
            )}
          </FormField>
          <p className="text-sm wrap-anywhere text-muted-foreground">
            {t("directory.observation.destination", { url: preview.endpoint })}
          </p>
          <Button
            disabled={blocked || succeeded || rejected}
            onClick={() => void submitPreview()}
          >
            {action === "submit"
              ? t("directory.observation.sending")
              : t("directory.observation.submit")}
          </Button>
        </>
      )}
      {outcome && (
        <InlineMessage
          role={succeeded || outcome === "empty" ? "status" : "alert"}
          tone={
            succeeded ? "success" : outcome === "empty" ? "neutral" : "warning"
          }
        >
          {messages[outcome]}
        </InlineMessage>
      )}
    </section>
  )
}
