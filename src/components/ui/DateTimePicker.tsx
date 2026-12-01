import { format } from "date-fns"
import { CalendarIcon, ChevronDownIcon } from "lucide-react"
import { useId, useState, type ComponentPropsWithoutRef } from "react"
import { useTranslation } from "react-i18next"

import { cn } from "~/lib/utils"

import { Button } from "./button"
import { DatePickerPopover, DatePickerPresets } from "./DatePickerPopover"
import { formatDatePickerValue, parseDatePickerValue } from "./datePickerValue"
import { Input } from "./input"
import { Label } from "./label"
import { Popover, PopoverTrigger } from "./popover"
import { useDatePickerLocale } from "./useDatePickerLocale"

interface DateTimePickerProps extends Omit<
  ComponentPropsWithoutRef<"button">,
  "onChange" | "value"
> {
  id: string
  label: string
  value: string
  onChange: (value: string | null) => void
  placeholder: string
  disabled?: boolean
  readOnly?: boolean
  invalid?: boolean
  describedBy?: string
  /** Batch changes when the caller recalculates results from the selected time. */
  commitOnClose?: boolean
  presets?: readonly { label: string; value: () => string | null }[]
}

/** Picks a local calendar date and an exact hour and minute. */
export function DateTimePicker({
  id,
  label,
  value,
  onChange,
  placeholder,
  disabled,
  readOnly,
  invalid,
  describedBy,
  className,
  commitOnClose = false,
  presets,
  ...triggerProps
}: DateTimePickerProps) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? i18n.language
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<string>()
  const displayValueSource = commitOnClose && open ? (draft ?? value) : value
  const valueId = useId()
  const timeId = useId()
  const locale = useDatePickerLocale(undefined, language)
  const [day, time = ""] = displayValueSource.split("T")
  const selected = parseDatePickerValue(day ?? "")
  // Format the wall-clock value without applying an offset or normalizing DST gaps.
  const displayDate =
    selected && time ? new Date(`${displayValueSource}Z`) : null
  const displayValue =
    displayDate && !Number.isNaN(displayDate.getTime())
      ? new Intl.DateTimeFormat(language, {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "UTC",
        }).format(displayDate)
      : placeholder

  const updateValue = (nextValue: string) => {
    if (commitOnClose) setDraft(nextValue)
    else onChange(nextValue)
  }

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && draft !== undefined) {
      setDraft(undefined)
      if (draft !== value) onChange(draft)
    }
    setOpen(nextOpen)
  }

  if (readOnly) {
    return (
      <output
        id={id}
        aria-label={label}
        aria-describedby={describedBy}
        className="block text-sm text-foreground"
      >
        {displayValue}
      </output>
    )
  }

  return (
    <Popover open={open && !disabled} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          {...triggerProps}
          id={id}
          type="button"
          variant="outline"
          disabled={disabled}
          aria-invalid={invalid}
          aria-describedby={[valueId, describedBy].filter(Boolean).join(" ")}
          aria-label={label}
          className={cn(
            "w-full justify-start text-left font-normal",
            className,
          )}
        >
          <CalendarIcon aria-hidden className="text-muted-foreground" />
          <span
            id={valueId}
            className={cn(
              "min-w-0 flex-1",
              !displayValueSource && "text-muted-foreground",
            )}
          >
            {displayValue}
          </span>
          <ChevronDownIcon aria-hidden className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <DatePickerPopover
        label={label}
        calendar={{
          mode: "single",
          required: true,
          locale,
          selected: selected ?? undefined,
          defaultMonth: selected ?? undefined,
          onSelect: (date) =>
            updateValue(
              `${formatDatePickerValue(date)}T${time || format(new Date(), "HH:mm")}`,
            ),
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-density-2 border-t border-border px-3 py-density-2">
          <Label htmlFor={timeId} size="sm">
            {t("common:datePicker.time")}
          </Label>
          <Input
            id={timeId}
            type="time"
            value={time.slice(0, 5)}
            disabled={!selected}
            size="sm"
            className="text-sm"
            onChange={(event) => {
              if (event.target.value)
                updateValue(`${day}T${event.target.value}`)
            }}
          />
        </div>
        {!!presets?.length && (
          <DatePickerPresets
            actions={presets.map((preset) => ({
              label: preset.label,
              onSelect: () => {
                onChange(preset.value())
                setDraft(undefined)
                setOpen(false)
              },
            }))}
          />
        )}
      </DatePickerPopover>
    </Popover>
  )
}
