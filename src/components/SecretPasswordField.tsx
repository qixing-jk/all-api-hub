import {
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  WandSparkles,
} from "lucide-react"
import { useEffect, useState, type ComponentProps, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { SizingText } from "~/components/SizingText"
import { Button, ConfirmDialog, InlineMessage } from "~/components/ui"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "~/components/ui/input-group"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
import toast from "~/lib/notify"
import {
  generateSecret,
  SECRET_FORMAT,
  SECRET_STRENGTH,
  secretStrength,
  type SecretFormat,
} from "~/utils/crypto/secretGenerator"

const GENERATED_REVEAL_MS = 12_000
const FORMAT_TOAST_MS = 1_400

type SecretProps = Omit<
  ComponentProps<"input">,
  "value" | "onChange" | "type"
> & {
  value: string
  onEdit: (value: string) => void
  onGenerate: (value: string) => void
  copy: (value: string) => Promise<boolean>
  onCopied?: () => void
  copyFeedback?: (trailing: ReactNode) => ReactNode
  replacement?: { title: string; description: string; action: string }
}

/** A generated value is a draft until its consumer applies its own save policy. */
export function SecretPasswordField({
  value,
  onEdit,
  onGenerate,
  copy,
  onCopied,
  replacement,
  copyFeedback,
  ...input
}: SecretProps) {
  const { t } = useTranslation("common")
  const [visible, setVisible] = useState(false)
  const [revealedGeneration, setRevealedGeneration] = useState<string>()
  useEffect(() => {
    if (!revealedGeneration) return
    /** Mask the previous generation on timeout, edit or undo. */
    function hide() {
      setVisible(false)
      setRevealedGeneration(undefined)
    }
    if (revealedGeneration !== value) {
      hide()
      return
    }
    const timer = setTimeout(hide, GENERATED_REVEAL_MS)
    return () => clearTimeout(timer)
  }, [revealedGeneration, value])
  const [format, setFormat] = useState<SecretFormat>(SECRET_FORMAT.Random)
  const [choosing, setChoosing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const strength = secretStrength(value)
  const bars =
    strength === SECRET_STRENGTH.Weak
      ? 1
      : strength === SECRET_STRENGTH.Medium
        ? 2
        : 3
  // Reserve three digits and the wrapping weak-password advice in either feedback state.
  const meterSizingText = `888 · ${t("secret.weak")}`
  const strengthLabel = (
    <span>
      {value.length} ·{" "}
      {strength === SECRET_STRENGTH.Weak
        ? t("secret.weak")
        : strength === SECRET_STRENGTH.Medium
          ? t("secret.medium")
          : t("secret.strong")}
    </span>
  )
  const reveal = visible
    ? t("importExport:webdav.hidePassword")
    : t("importExport:webdav.showPassword")
  const formatLabels = {
    [SECRET_FORMAT.Random]: t("secret.random"),
    [SECRET_FORMAT.Grouped]: t("secret.grouped"),
  }
  const formatLabel = formatLabels[format]
  /** Generate only after any replacement confirmation. */
  function generate() {
    setConfirming(false)
    const generated = generateSecret(format)
    setRevealedGeneration(generated)
    onGenerate(generated)
    setVisible(true)
  }
  const action = (
    <InputGroupButton
      variant="secondary"
      disabled={input.disabled}
      className="ml-1 rounded-r-none border-r-0"
      onClick={replacement && value ? () => setConfirming(true) : generate}
    >
      <WandSparkles aria-hidden />
      {t("secret.generate")}
    </InputGroupButton>
  )
  return (
    <div className="min-w-0 space-y-1.5">
      <InputGroup className="flex-wrap [&>div:first-child]:basis-80">
        <InputGroupInput
          {...input}
          className="px-1.5 font-mono text-sm"
          type={visible ? "text" : "password"}
          value={value}
          autoComplete="new-password"
          spellCheck={false}
          autoCapitalize="none"
          onChange={(event) => onEdit(event.currentTarget.value)}
        />
        <InputGroupAddon
          align="inline-end"
          className="ml-auto max-w-full flex-wrap gap-0"
        >
          <InputGroupButton
            size="icon-xs"
            disabled={input.disabled}
            aria-label={reveal}
            title={reveal}
            onClick={() => {
              setRevealedGeneration(undefined)
              setVisible(!visible)
            }}
          >
            {visible ? <EyeOff /> : <Eye />}
          </InputGroupButton>
          <InputGroupButton
            size="icon-xs"
            disabled={input.disabled || !value}
            title={t("secret.copy")}
            aria-label={t("secret.copy")}
            onClick={async () => {
              if (await copy(value)) onCopied?.()
            }}
          >
            <Copy />
          </InputGroupButton>
          {action}
          {replacement && !!value && (
            <ConfirmDialog
              intent="warning"
              isOpen={confirming}
              onClose={() => setConfirming(false)}
              onConfirm={generate}
              title={replacement.title}
              description={replacement.description}
              cancelLabel={t("actions.cancel")}
              hideCancelOnNarrow
              confirmLabel={replacement.action}
              size="md"
            />
          )}
          <Popover open={choosing} onOpenChange={setChoosing}>
            <PopoverTrigger asChild>
              <InputGroupButton
                size="icon-xs"
                disabled={input.disabled}
                variant="secondary"
                className="rounded-l-none"
                title={formatLabel}
                aria-label={formatLabel}
              >
                <ChevronDown />
              </InputGroupButton>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              className="grid w-fit max-w-[calc(100vw-2rem)] gap-1 p-1"
            >
              {Object.values(SECRET_FORMAT).map((key) => (
                <Button
                  type="button"
                  key={key}
                  aria-pressed={format === key}
                  size="sm"
                  className="justify-start text-left"
                  variant={format === key ? "secondary" : "ghost"}
                  onClick={() => {
                    setFormat(key)
                    toast.success(formatLabels[key], {
                      position: "top-center",
                      duration: FORMAT_TOAST_MS,
                    })
                    setChoosing(false)
                  }}
                >
                  <Check
                    aria-hidden
                    className={format === key ? "" : "invisible"}
                  />
                  <span>
                    {formatLabels[key]}
                    <span className="block text-xs font-normal text-muted-foreground">
                      {key === SECRET_FORMAT.Random
                        ? t("secret.randomHelp")
                        : t("secret.groupedHelp")}
                    </span>
                  </span>
                </Button>
              ))}
            </PopoverContent>
          </Popover>
        </InputGroupAddon>
      </InputGroup>
      <div className="grid grid-cols-1 items-center text-xs text-muted-foreground">
        {/* The meter and clipboard status share a row. Size it for wrapping at the actual field width. */}
        <SizingText
          className="col-start-1 row-start-1 pl-[4.75rem]"
          text={meterSizingText}
        />
        <InlineMessage
          aria-hidden
          className="invisible col-start-1 row-start-1"
          size="sm"
          role="presentation"
        >
          <SizingText className="float-right ml-2" text={meterSizingText} />
          <SizingText text={t("secret.copyError")} />
        </InlineMessage>
        {copyFeedback ? (
          <div className="col-start-1 row-start-1">
            {copyFeedback(
              value && (
                <span className="float-right ml-2">{strengthLabel}</span>
              ),
            )}
          </div>
        ) : (
          <div className="col-start-1 row-start-1 flex items-center justify-end gap-2">
            {value && (
              <span aria-hidden className="flex gap-1">
                {[1, 2, 3].map((step) => (
                  <span
                    key={step}
                    className={
                      "h-1 w-5 rounded-full " +
                      (step > bars
                        ? "bg-border"
                        : bars === 1
                          ? "bg-destructive-indicator"
                          : bars === 2
                            ? "bg-warning-indicator"
                            : "bg-success-indicator")
                    }
                  />
                ))}
              </span>
            )}
            {value && strengthLabel}
          </div>
        )}
      </div>
    </div>
  )
}
