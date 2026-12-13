import type { ReactNode } from "react"

import { InlineMessage } from "~/components/ui"
import type { FeedbackTone } from "~/components/ui/feedbackTone"

export type VerificationFailure = {
  message: string
  displayMessage?: string
  httpStatus?: number
}

/** The result precedes optional evidence and raw exchanges in every host. */
export function VerificationResultMessage({
  message,
  tone = "destructive",
  role = tone === "destructive" ? "alert" : "status",
  httpStatus,
  children,
}: {
  message: ReactNode
  tone?: FeedbackTone
  role?: "alert" | "status"
  httpStatus?: number
  children?: ReactNode
}) {
  return (
    <InlineMessage role={role} tone={tone} data-verification-message="">
      <p className="text-sm font-medium text-foreground">
        {httpStatus ? (
          <span className="mr-2 tabular-nums">HTTP {httpStatus}</span>
        ) : null}
        <span dir="auto" className="whitespace-pre-line">
          {message}
        </span>
      </p>
      {children}
    </InlineMessage>
  )
}
