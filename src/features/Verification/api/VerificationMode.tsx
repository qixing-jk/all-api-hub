import { useContext, useId } from "react"
import { useTranslation } from "react-i18next"

import {
  InlineMessage,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import { cn } from "~/lib/utils"
import {
  API_VERIFICATION_MODES,
  type ApiVerificationMode,
} from "~/services/verification/aiApiVerification"
import { getApiVerificationModeLabel } from "~/services/verification/aiApiVerification/i18n"
import { IDENTITY_TEST_ID } from "~/services/verification/modelQuality/identityConstants"

import { VerificationSelectionContext } from "./VerificationSelectionContext"

/** The shared preference remains editable for ordinary generation tests. */
export function VerificationModeHint() {
  const { t } = useTranslation("aiApiVerification")
  const selection = useContext(VerificationSelectionContext)
  return selection?.selectedTestId === IDENTITY_TEST_ID ? (
    <InlineMessage role="note" size="sm">
      {t("verifyDialog.tools.identity.fixedMode")}
    </InlineMessage>
  ) : null
}

/** Select the generation mode to test without automatic mode negotiation. */
export function VerificationModeSelect({
  value,
  onChange,
  disabled,
  labelRowClassName,
}: {
  value: ApiVerificationMode
  onChange: (value: ApiVerificationMode) => void
  disabled?: boolean
  /**
   * Extra classes for the label row.
   *
   * Callers whose sibling fields reserve a taller label row can pass the same
   * height here so paired controls keep a shared baseline.
   */
  labelRowClassName?: string
}) {
  const { t } = useTranslation("aiApiVerification")
  const id = useId()

  return (
    <div className="space-y-density-1-5">
      <div className={cn("flex items-center", labelRowClassName)}>
        <label htmlFor={id} className="text-xs text-muted-foreground">
          {t("verifyDialog.meta.mode")}
        </label>
      </div>
      <Select
        value={value}
        onValueChange={(mode) => onChange(mode as ApiVerificationMode)}
        disabled={disabled}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.values(API_VERIFICATION_MODES).map((mode) => (
            <SelectItem key={mode} value={mode}>
              {getApiVerificationModeLabel(t, mode)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <VerificationModeHint />
    </div>
  )
}
