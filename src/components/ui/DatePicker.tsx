import type { Locale } from "date-fns"
import dayjs from "dayjs"
import { CalendarIcon } from "lucide-react"
import { useEffect, useId, useMemo, useState, type FocusEvent } from "react"

import { cn } from "~/lib/utils"

import { Button } from "./button"
import {
  isNoExpirationNaturalInput,
  parseNaturalDatePickerValue,
} from "./datePickerNaturalInput"
import { DatePickerPopover, DatePickerPresets } from "./DatePickerPopover"
import { formatDatePickerValue, parseDatePickerValue } from "./datePickerValue"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "./input-group"
import { Popover, PopoverAnchor, PopoverTrigger } from "./popover"
import { useDatePickerLocale } from "./useDatePickerLocale"

export interface DatePickerNaturalInputLabels {
  invalid: string
  label: string
  openCalendar: string
  placeholder: string
  preview: string
}

export interface DatePickerLabels {
  trigger: string
  placeholder: string
  expiryPresets?: {
    noExpiration: string
    in7Days: string
    in30Days: string
    in90Days: string
    in1Year: string
  }
  naturalInput?: DatePickerNaturalInputLabels
}

export interface DatePickerProps {
  id?: string
  value: string
  onChange: (value: string) => void
  labels: DatePickerLabels
  disabled?: boolean
  className?: string
  locale?: Locale
  language?: string
  portalContainer?: HTMLElement | null
  naturalInput?: boolean
  compactCalendar?: boolean
  range?: { min: string; max: string; invalidMessage: string }
}

/**
 * Shadcn-style single-date picker that stores values as local YYYY-MM-DD dates.
 */
export function DatePicker({
  id,
  value,
  onChange,
  labels,
  disabled: disabledProp,
  className,
  locale,
  language,
  portalContainer,
  naturalInput = false,
  compactCalendar = false,
  range,
}: DatePickerProps) {
  const [open, setOpen] = useState(false)
  const [naturalInputValue, setNaturalInputValue] = useState("")
  const calendarLocale = useDatePickerLocale(locale, language)
  const generatedFeedbackId = useId()
  const selectedDate = useMemo(() => parseDatePickerValue(value), [value])
  const minDate = range ? parseDatePickerValue(range.min) : null
  const maxDate = range ? parseDatePickerValue(range.max) : null
  const disabled =
    disabledProp ||
    Boolean(range && (!minDate || !maxDate || minDate > maxDate))
  const triggerLabel = selectedDate ? value : labels.placeholder
  const accessibleTriggerLabel = `${labels.trigger}: ${triggerLabel}`
  const naturalInputLabels = naturalInput ? labels.naturalInput : undefined
  const trimmedNaturalInputValue = naturalInputValue.trim()
  const parsedNaturalInputValue = useMemo(() => {
    if (!naturalInputLabels) {
      return null
    }

    if (trimmedNaturalInputValue.length === 0) return ""

    if (isNoExpirationNaturalInput(trimmedNaturalInputValue)) {
      return ""
    }

    return parseNaturalDatePickerValue(trimmedNaturalInputValue)
  }, [naturalInputLabels, trimmedNaturalInputValue])
  const inputOutsideRange =
    range &&
    parsedNaturalInputValue !== null &&
    (parsedNaturalInputValue < range.min || parsedNaturalInputValue > range.max)
  const acceptedInput = inputOutsideRange ? null : parsedNaturalInputValue
  const naturalInputHasFeedback =
    Boolean(naturalInputLabels) &&
    trimmedNaturalInputValue.length > 0 &&
    (!range || trimmedNaturalInputValue !== value)
  const naturalInputIsInvalid =
    naturalInputHasFeedback && acceptedInput === null
  const naturalInputPreviewDate = acceptedInput
    ? parseDatePickerValue(acceptedInput)
    : null
  const calendarDefaultMonth =
    naturalInputPreviewDate ?? selectedDate ?? maxDate ?? new Date()
  const naturalInputFeedbackId = `${id ?? generatedFeedbackId}-feedback`
  const expiryPresets = range ? undefined : labels.expiryPresets

  useEffect(() => {
    if (!naturalInput) return

    setNaturalInputValue(selectedDate ? value : "")
  }, [naturalInput, selectedDate, value])

  const selectDate = (date: Date | undefined) => {
    const nextValue = date ? formatDatePickerValue(date) : ""
    onChange(nextValue)
    setNaturalInputValue(nextValue)
    setOpen(false)
  }

  const selectPreset = (date: dayjs.Dayjs) => {
    const nextValue = formatDatePickerValue(date.toDate())
    onChange(nextValue)
    setNaturalInputValue(nextValue)
    setOpen(false)
  }

  const applyNaturalInput = () => {
    if (!naturalInputLabels || acceptedInput === null) return

    onChange(acceptedInput)
    setNaturalInputValue(acceptedInput)
    setOpen(false)
  }

  const handleNaturalInputBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!naturalInputLabels) return

    const nextTarget = event.relatedTarget
    if (
      nextTarget instanceof Node &&
      event.currentTarget.contains(nextTarget)
    ) {
      return
    }
    if (
      nextTarget instanceof Element &&
      nextTarget.closest('[data-slot="popover-content"]')
    ) {
      return
    }
    if (nextTarget instanceof Node && portalContainer?.contains(nextTarget)) {
      return
    }

    if (acceptedInput !== null) {
      onChange(acceptedInput)
      setNaturalInputValue(acceptedInput)
      return
    }

    setNaturalInputValue(selectedDate ? value : "")
  }

  const clearValue = () => {
    onChange("")
    setNaturalInputValue("")
    setOpen(false)
  }

  const calendarPopover = (
    <DatePickerPopover
      label={labels.trigger}
      container={portalContainer}
      calendar={{
        mode: "single",
        selected: selectedDate ?? undefined,
        defaultMonth: calendarDefaultMonth,
        onSelect: selectDate,
        locale: calendarLocale,
        ...(minDate && maxDate
          ? {
              required: true as const,
              startMonth: minDate,
              endMonth: maxDate,
              disabled: [{ before: minDate }, { after: maxDate }],
            }
          : {}),
      }}
    >
      {expiryPresets && (
        <DatePickerPresets
          actions={[
            {
              label: expiryPresets.in7Days,
              onSelect: () => selectPreset(dayjs().add(7, "day")),
            },
            {
              label: expiryPresets.in30Days,
              onSelect: () => selectPreset(dayjs().add(30, "day")),
            },
            {
              label: expiryPresets.in90Days,
              onSelect: () => selectPreset(dayjs().add(90, "day")),
            },
            {
              label: expiryPresets.in1Year,
              onSelect: () => selectPreset(dayjs().add(1, "year")),
            },
            { label: expiryPresets.noExpiration, onSelect: clearValue },
          ]}
        />
      )}
    </DatePickerPopover>
  )

  if (naturalInputLabels) {
    const calendarLabel = `${labels.trigger}: ${naturalInputLabels.openCalendar}`
    const feedbackText = naturalInputIsInvalid
      ? ((inputOutsideRange ? range?.invalidMessage : undefined) ??
        naturalInputLabels.invalid)
      : naturalInputHasFeedback && acceptedInput !== null
        ? naturalInputLabels.preview.replace(
            "{{date}}",
            acceptedInput || expiryPresets?.noExpiration || labels.placeholder,
          )
        : null

    return (
      <div className={cn("space-y-density-1", className)}>
        <Popover open={open && !disabled} onOpenChange={setOpen}>
          <PopoverAnchor asChild>
            <InputGroup
              onBlur={handleNaturalInputBlur}
              className={cn(
                compactCalendar &&
                  "min-h-[30px] w-[9.25rem] rounded-lg border-border bg-surface-subtle shadow-none dark:bg-surface-subtle",
              )}
            >
              <InputGroupInput
                title={compactCalendar ? labels.trigger : undefined}
                className={cn(
                  compactCalendar &&
                    "h-7 min-h-0 px-1 py-0 text-sm tabular-nums",
                )}
                id={id}
                value={naturalInputValue}
                onChange={(event) => setNaturalInputValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault()
                    applyNaturalInput()
                  }
                }}
                placeholder={naturalInputLabels.placeholder}
                aria-label={id ? undefined : naturalInputLabels.label}
                aria-describedby={
                  feedbackText ? naturalInputFeedbackId : undefined
                }
                aria-invalid={naturalInputIsInvalid}
                disabled={disabled}
              />
              <InputGroupAddon
                align={compactCalendar ? "inline-start" : "inline-end"}
                className={cn(
                  "max-w-1/2 shrink-0 gap-density-1 py-0 ps-1 pe-2 before:h-4 before:border-s before:border-border",
                  compactCalendar &&
                    "gap-0 px-0 before:hidden has-[>button]:ml-0",
                )}
              >
                <PopoverTrigger asChild disabled={disabled}>
                  <InputGroupButton
                    size={compactCalendar ? "icon-sm" : "xs"}
                    title={compactCalendar ? calendarLabel : undefined}
                    className={cn(
                      "mr-0 font-normal text-muted-foreground hover:text-foreground",
                      compactCalendar && "size-7",
                    )}
                    aria-label={calendarLabel}
                    disabled={disabled}
                  >
                    <CalendarIcon aria-hidden />
                    {!compactCalendar && naturalInputLabels.openCalendar}
                  </InputGroupButton>
                </PopoverTrigger>
              </InputGroupAddon>
            </InputGroup>
          </PopoverAnchor>
          {calendarPopover}
        </Popover>
        {feedbackText && (
          <p
            id={naturalInputFeedbackId}
            aria-live="polite"
            className={cn(
              "text-xs",
              naturalInputIsInvalid
                ? "text-destructive-text"
                : "text-muted-foreground",
            )}
          >
            {feedbackText}
          </p>
        )}
      </div>
    )
  }

  return (
    <Popover open={open && !disabled} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        <Button
          id={id}
          type="button"
          variant="outline"
          aria-label={accessibleTriggerLabel}
          disabled={disabled}
          className={cn(
            "w-full justify-start gap-x-2 gap-y-density-2 text-left font-normal",
            !selectedDate && "text-muted-foreground",
            className,
          )}
        >
          <CalendarIcon className="h-4 w-4 shrink-0" />
          <span className="truncate">{triggerLabel}</span>
        </Button>
      </PopoverTrigger>
      {calendarPopover}
    </Popover>
  )
}
