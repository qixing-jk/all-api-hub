import { useCallback, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { InlineMessage } from "~/components/ui"

/** Keep only the outcome, never a copy of the secret, in clipboard feedback. */
export function useCopyFeedback() {
  const { t } = useTranslation("common")
  const [success, setSuccess] = useState<boolean>()
  const attempt = useRef(0)
  const clear = useCallback(() => {
    attempt.current++
    setSuccess(undefined)
  }, [])
  /** Return false on denial so callers can preserve the draft. */
  async function copy(value: string) {
    clear()
    const current = attempt.current
    try {
      await navigator.clipboard.writeText(value)
      if (current !== attempt.current) return false
      setSuccess(true)
      return true
    } catch {
      if (current === attempt.current) setSuccess(false)
      return false
    }
  }
  /** A short trailing label leaves the full width available to subsequent lines. */
  function renderFeedback(trailing?: ReactNode) {
    return (
      <InlineMessage
        role={success ? "status" : "alert"}
        tone={success ? "success" : "destructive"}
        size="sm"
      >
        {trailing}
        {success ? t("secret.copied") : t("secret.copyError")}
      </InlineMessage>
    )
  }
  return {
    copy,
    clear,
    feedback: success !== undefined && renderFeedback(),
    fieldFeedback: success !== undefined ? renderFeedback : undefined,
  }
}
