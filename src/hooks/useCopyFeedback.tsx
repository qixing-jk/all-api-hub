import { useCallback, useRef, useState } from "react"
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
  return {
    copy,
    clear,
    copiedTarget: result?.target,
    feedback: success !== undefined && (
      <InlineMessage
        role={success ? "status" : "alert"}
        tone={success ? "success" : "destructive"}
        size="sm"
      >
        {success ? t("secret.copied") : t("secret.copyError")}
      </InlineMessage>
    ),
  }
}
