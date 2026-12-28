import { Copy } from "lucide-react"
import { useTranslation } from "react-i18next"

import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { Button, InlineMessage } from "~/components/ui"
import { cn } from "~/lib/utils"

import { SUBMISSION_FEEDBACK } from "./submissionFeedback"
import type { useFeedbackSubmission } from "./useFeedbackSubmission"

/** Presents report-sharing actions and their recovery feedback. */
export function FeedbackFormFooter({
  submission,
  needsCopy,
  onClose,
}: {
  submission: ReturnType<typeof useFeedbackSubmission>
  needsCopy: boolean
  onClose: () => void
}) {
  const { t } = useTranslation("accountDialog")
  const { feedback, opening, manualCopy, copy, open } = submission
  const offerRetry =
    feedback === SUBMISSION_FEEDBACK.UNAVAILABLE ||
    feedback === SUBMISSION_FEEDBACK.UNCONFIRMED
  const copyBeforeOpening = needsCopy && !manualCopy && !offerRetry
  const failed =
    feedback === SUBMISSION_FEEDBACK.COPY_FAILED ||
    feedback === SUBMISSION_FEEDBACK.OPEN_FAILED
  const feedbackMessages = {
    [SUBMISSION_FEEDBACK.COPIED]: t("checkInFeedback.copied"),
    [SUBMISSION_FEEDBACK.COPY_FAILED]: t("checkInFeedback.copyFailed"),
    [SUBMISSION_FEEDBACK.OPEN_FAILED]: t("checkInFeedback.openFailed"),
    [SUBMISSION_FEEDBACK.OPENED]: t("checkInFeedback.opened"),
    [SUBMISSION_FEEDBACK.UNAVAILABLE]: t("checkInFeedback.githubHint"),
    [SUBMISSION_FEEDBACK.UNCONFIRMED]: t("checkInFeedback.paste"),
    [SUBMISSION_FEEDBACK.PASTE]: t("checkInFeedback.paste"),
  }
  return (
    <div className="space-y-density-3">
      {feedback && (
        <InlineMessage
          tone={failed ? "destructive" : offerRetry ? "warning" : "success"}
          role={failed ? "alert" : "status"}
          size="sm"
        >
          {feedbackMessages[feedback]}
        </InlineMessage>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        {t("checkInFeedback.disclosure")}
      </p>
      {needsCopy && !offerRetry && (
        <InlineMessage tone="warning" size="sm" role="status">
          {t("checkInFeedback.longReport")}
        </InlineMessage>
      )}
      <div className="grid grid-cols-2 items-center gap-x-2 gap-y-density-2 sm:flex sm:flex-wrap sm:justify-end">
        <Button
          type="button"
          variant="ghost"
          className="mr-auto"
          onClick={onClose}
        >
          {t("common:actions.close")}
        </Button>
        {!copyBeforeOpening && (
          <Button
            type="button"
            variant="outline"
            onClick={() => void copy()}
            leftIcon={<Copy className="h-4 w-4" />}
          >
            {offerRetry
              ? t("checkInFeedback.githubRecopy")
              : t("checkInFeedback.copy")}
          </Button>
        )}
        <Button
          type="button"
          onClick={() => void open(manualCopy)}
          className={cn(
            "h-auto min-h-(--density-control) whitespace-normal",
            !copyBeforeOpening && "col-span-2",
          )}
          loading={opening}
          leftIcon={<WorkflowTransitionIcon className="h-4 w-4" />}
        >
          {offerRetry
            ? t("checkInFeedback.githubRetry")
            : manualCopy
              ? t("checkInFeedback.manualCopied")
              : needsCopy
                ? t("checkInFeedback.copyAndOpen")
                : t("checkInFeedback.open")}
        </Button>
      </div>
    </div>
  )
}
