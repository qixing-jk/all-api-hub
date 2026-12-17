import { useCallback, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { InlineMessage } from "~/components/ui"

/** Keep the outcome and optional control ID, never a copy of the secret. */
export function useCopyFeedback() {
  const { t } = useTranslation("common")
  const [result, setResult] = useState<{ success: boolean; target?: string }>()
  const success = result?.success
  const attempt = useRef(0)
  const clear = useCallback(() => {
    attempt.current++
    setResult(undefined)
  }, [])
  /** Return false on denial so callers can preserve the draft. */
  async function copy(value: string, target?: string) {
    clear()
    const current = attempt.current
    try {
      await navigator.clipboard.writeText(value)
      if (current !== attempt.current) return false
      setResult({ success: true, target })
      return true
    } catch {
      if (current === attempt.current) setResult({ success: false })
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
    copiedTarget: result?.target,
    feedback: success !== undefined && renderFeedback(),
    fieldFeedback: success !== undefined ? renderFeedback : undefined,
  }
}
