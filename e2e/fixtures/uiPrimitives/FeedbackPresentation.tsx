import React from "react"

import {
  Button,
  InlineMessage,
  Notice,
  NoticeActionButton,
} from "~/components/ui"
import { Alert } from "~/components/ui/Alert"
import { NOTICE_ACTION_LAYOUTS } from "~/components/ui/Notice"
import { FeedbackFormFooter } from "~/features/CheckInFeedback/FeedbackFormFooter"
import { SUBMISSION_FEEDBACK } from "~/features/CheckInFeedback/submissionFeedback"
import { Footer as PricingFooter } from "~/features/ModelList/presentation/Footer"

/** Actual presentation consumers with deterministic report-sharing results. */
export function FeedbackPresentation() {
  const [copied, setCopied] = React.useState(false)
  return (
    <>
      <section aria-label="Report sharing" className="space-y-3">
        <h2 className="text-base font-medium">签到反馈</h2>
        <FeedbackFormFooter
          needsCopy
          onClose={() => undefined}
          submission={{
            feedback: copied
              ? SUBMISSION_FEEDBACK.COPIED
              : SUBMISSION_FEEDBACK.COPY_FAILED,
            opening: false,
            manualCopy: true,
            previewOpen: true,
            rawOpen: true,
            setPreviewOpen: () => undefined,
            setRawOpen: () => undefined,
            copy: async () => {
              setCopied(true)
              return true
            },
            open: async () => undefined,
          }}
        />
      </section>
      <section aria-label="Pricing guidance">
        <PricingFooter />
      </section>
    </>
  )
}

/** Exercise wrapping, custom/absent icons and pending inline actions with real styles. */
export function InlineFeedbackExamples() {
  const [pending, setPending] = React.useState(true)
  const [retried, setRetried] = React.useState(false)
  return (
    <section aria-label="Inline feedback" className="space-y-3">
      <InlineMessage tone="warning" size="sm" aria-label="Retry feedback">
        <p>
          The previous execution record could not be loaded; the rest of the
          information is still available.{" "}
          <NoticeActionButton
            disabled={pending}
            onClick={() => setRetried(true)}
          >
            Retry loading execution history
          </NoticeActionButton>
        </p>
      </InlineMessage>
      <InlineMessage tone="success">
        <p>Copied. Paste the report into the issue.</p>
      </InlineMessage>
      <InlineMessage tone="destructive" role="alert">
        <p>Saving failed. Your edited values remain available.</p>
      </InlineMessage>
      <InlineMessage role="note" icon={null}>
        This static guidance has no icon.
      </InlineMessage>
      <InlineMessage
        role="note"
        icon={
          <span className="size-4" aria-hidden>
            i
          </span>
        }
      >
        <p>A custom icon uses the same first-line alignment.</p>
      </InlineMessage>
      <NoticeActionButton onClick={() => setPending(false)}>
        Finish loading
      </NoticeActionButton>
      {retried && <p role="status">Retry requested</p>}
    </section>
  )
}

/** Keep short, wrapped and stacked notices under the same geometry contract. */
export function NoticeAlignmentExamples() {
  return (
    <section aria-label="Notice alignment" className="space-y-4">
      <h2 className="text-base font-medium">Notice actions</h2>
      <Notice
        size="sm"
        aria-label="Short notice"
        description="Detection is taking longer."
        actionsLayout={NOTICE_ACTION_LAYOUTS.Inline}
        actions={<Button size="sm">Open guide</Button>}
      />
      <Notice
        aria-label="Detailed notice"
        title="Sign in to continue checking in to this account"
        description="Your session expired. Open the website and sign in before retrying the pending action."
        actionsLayout={NOTICE_ACTION_LAYOUTS.Inline}
        actions={<Button size="sm">Open website</Button>}
      />
      <Notice
        size="sm"
        aria-label="Child copy notice"
        actionsLayout={NOTICE_ACTION_LAYOUTS.Inline}
        actions={<Button size="sm">Troubleshooting guide</Button>}
      >
        <p className="text-xs leading-normal">
          自动识别耗时较长？点击打开排查文档
        </p>
      </Notice>
      <Notice
        icon={null}
        aria-label="Iconless notice"
        description="Continue when ready."
        actionsLayout={NOTICE_ACTION_LAYOUTS.Inline}
        actions={<Button size="sm">Continue</Button>}
      />
      <Notice
        size="sm"
        aria-label="Long action notice"
        description="Continue setup."
        actionsLayout={NOTICE_ACTION_LAYOUTS.Inline}
        actions={
          <Button size="sm">
            Open the troubleshooting guide for account detection
          </Button>
        }
      />
      <Notice
        aria-label="Stacked notice"
        title="Detection interrupted"
        description="Choose where to continue."
        actions={
          <>
            <Button size="sm">Side panel</Button>
            <Button size="sm">Full page</Button>
          </>
        }
      />
      <Notice
        aria-label="No action notice"
        description="No action is required."
      />
    </section>
  )
}

/** Cover the action-bearing Alert shapes used by retry and onboarding flows. */
export function AlertAlignmentExamples() {
  return (
    <section aria-label="Alert alignment" className="space-y-4">
      <h2 className="text-base font-medium">Alert actions</h2>
      <Alert
        aria-label="Retry"
        description="Status could not be loaded."
        action={<Button>Retry</Button>}
      />
      <Alert
        aria-label="Report"
        title="Unable to load report"
        description="Previously loaded data is still shown. Retry to load the latest available records for these accounts."
        action={<Button size="sm">Retry</Button>}
      />
      <Alert
        aria-label="Compact"
        compact
        description="Read the guide to continue."
        action={<Button size="sm">Open guide</Button>}
      />
      <Alert
        aria-label="No icon"
        compact
        showIcon={false}
        description="No leading icon."
        action={<Button size="sm">Continue</Button>}
      />
    </section>
  )
}
