import { useTranslation } from "react-i18next"

import { cn } from "~/lib/utils"

import { DatePicker } from "./DatePicker"
import { FormField } from "./FormField"

/** Editable date field for reports whose dates are limited to a known range. */
export function BoundedDateField({
  label,
  value,
  min,
  max,
  onChange,
  className,
  compactCalendar,
}: {
  label: string
  value: string
  min: string
  max: string
  onChange: (value: string) => void
  className?: string
  compactCalendar?: boolean
}) {
  const { t, i18n } = useTranslation()
  return (
    <FormField
      label={label}
      labelClassName={compactCalendar ? "sr-only" : undefined}
      className={cn(compactCalendar && "gap-y-0", className)}
      disabled={!min || !max}
    >
      {({ id }) => (
        <DatePicker
          id={id}
          value={value}
          onChange={onChange}
          language={i18n.resolvedLanguage ?? i18n.language}
          range={{
            min,
            max,
            invalidMessage: t("common:datePicker.outsideRange", { min, max }),
          }}
          labels={{
            trigger: label,
            placeholder: t("common:datePicker.placeholder"),
            naturalInput: {
              invalid: t("common:datePicker.naturalInput.invalid"),
              label,
              openCalendar: t("common:datePicker.naturalInput.openCalendar"),
              placeholder: "YYYY-MM-DD",
              preview: t("common:datePicker.naturalInput.preview"),
            },
          }}
          naturalInput
          compactCalendar={compactCalendar}
        />
      )}
    </FormField>
  )
}
