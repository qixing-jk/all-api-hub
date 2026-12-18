import {
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  WandSparkles,
} from "lucide-react"
import { useEffect, useState, type ComponentProps } from "react"
import { useTranslation } from "react-i18next"

import { SizingText } from "~/components/SizingText"
import Tooltip from "~/components/Tooltip"
import { Button, ConfirmDialog } from "~/components/ui"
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
import { cn } from "~/lib/utils"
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
  const [hideGenerateHint, setHideGenerateHint] = useState(false)
  const [generateLabel, setGenerateLabel] = useState<HTMLSpanElement | null>(
    null,
  )
  const [iconOnly, setIconOnly] = useState(false)
  useEffect(() => {
    // Follow the rendered container query without replacing the focused trigger.
    if (!generateLabel) return
    const update = () => setIconOnly(generateLabel.offsetWidth === 0)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(generateLabel)
    return () => observer.disconnect()
  }, [generateLabel])
  const reveal = visible
    ? t("importExport:webdav.hidePassword")
    : t("importExport:webdav.showPassword")
  const formatLabels = {
    [SECRET_FORMAT.Random]: t("secret.random"),
    [SECRET_FORMAT.Grouped]: t("secret.grouped"),
  }
  const formatLabel = formatLabels[format]
  const showGroups = visible && /^(?:[a-z0-9]{4}-){4}[a-z0-9]{4}$/.test(value)
  const groupedText =
    "px-3 font-mono text-sm @max-[15rem]:px-1 @max-[15rem]:text-xs"
  /** Generate only after any replacement confirmation. */
  function generate() {
    setConfirming(false)
    // Focus returns here after confirmation. Keep the new strength visible.
    setHideGenerateHint(true)
    const generated = generateSecret(format)
    setRevealedGeneration(generated)
    onGenerate(generated)
    setVisible(true)
  }
  return (
    <div className="@container min-w-0">
      <InputGroup
        className={
          showGroups ? "grid grid-cols-[minmax(0,1fr)_auto]" : undefined
        }
      >
        <InputGroupInput
          {...input}
          containerClassName={cn(
            "@container overflow-hidden",
            showGroups &&
              "peer col-start-1 row-start-1 flex self-stretch opacity-0 focus-within:opacity-100",
          )}
          className={
            showGroups
              ? groupedText
              : "px-3 font-mono text-sm @max-[12rem]:pr-0.5 @max-[12rem]:pl-1.5"
          }
          type={visible ? "text" : "password"}
          value={value}
          autoComplete="new-password"
          spellCheck={false}
          autoCapitalize="none"
          onChange={(event) => onEdit(event.currentTarget.value)}
        />
        {/* Wrap revealed groups at hyphens. Focus restores native editing in the same cell. */}
        {showGroups && (
          <span
            aria-hidden
            className="@container pointer-events-none col-start-1 row-start-1 min-w-0 select-none peer-focus-within:invisible"
          >
            <span
              className={cn(
                groupedText,
                "block leading-tight text-balance",
                input.disabled && "opacity-50",
              )}
            >
              {value}
            </span>
          </span>
        )}
        <InputGroupAddon
          align="inline-end"
          className="shrink-0 gap-1 py-0 pr-1 has-[>button]:mr-0 @max-[22rem]:gap-0 @max-[22rem]:pr-0.5"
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
          <div className="flex items-center before:h-4 before:border-s before:border-border @min-[22rem]:ms-1">
            {/* Escape the dialog's scrolling body so the hint doesn't flip over the strength. */}
            <Tooltip
              content={t("secret.generate")}
              position="bottom"
              portalContainer={
                generateLabel?.closest<HTMLElement>('[role="dialog"]') ??
                undefined
              }
              disabled={!iconOnly || confirming || hideGenerateHint}
              anchorAsChild
              delay={350}
              pointerTransparent
            >
              <InputGroupButton
                disabled={input.disabled}
                aria-label={t("secret.generate")}
                onPointerLeave={() => setHideGenerateHint(false)}
                onBlur={() => setHideGenerateHint(false)}
                className="shrink-0 whitespace-nowrap @max-[22rem]:size-(--density-control-xs) @max-[22rem]:has-[>svg]:px-0 @min-[22rem]:text-foreground"
                onClick={
                  replacement && value ? () => setConfirming(true) : generate
                }
              >
                <WandSparkles aria-hidden />
                <span
                  ref={setGenerateLabel}
                  className="hidden @min-[22rem]:block"
                >
                  {t("secret.generate")}
                </span>
              </InputGroupButton>
            </Tooltip>
            <Popover open={choosing} onOpenChange={setChoosing}>
              <PopoverTrigger asChild>
                <InputGroupButton
                  size="icon-xs"
                  disabled={input.disabled}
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
          </div>
        </InputGroupAddon>
      </InputGroup>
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
    </div>
  )
}

/** Keep the field label stationary even when a translated strength changes width. */
export function SecretStrength({ value }: { value: string }) {
  const { t } = useTranslation("common")
  const strength = secretStrength(value)
  const bars =
    strength === SECRET_STRENGTH.Weak
      ? 1
      : strength === SECRET_STRENGTH.Medium
        ? 2
        : 3
  const labels = {
    [SECRET_STRENGTH.Weak]: t("secret.weakShort"),
    [SECRET_STRENGTH.Medium]: t("secret.medium"),
    [SECRET_STRENGTH.Strong]: t("secret.strong"),
  }
  const weak = strength === SECRET_STRENGTH.Weak
  return (
    <span className="ms-auto grid shrink-0 justify-items-end text-xs whitespace-nowrap text-muted-foreground tabular-nums">
      {/* Match the visible advice at 40 label ems (30rem at default text size). */}
      {Object.values(labels).map((label) => (
        <SizingText
          key={label}
          className="col-start-1 row-start-1 ps-[4.75rem] @max-[22rem]:ps-8 @max-[16rem]:ps-5"
          text={`888 · ${label}`}
        />
      ))}
      <SizingText
        className="col-start-1 row-start-1 hidden ps-[4.75rem] @min-[40em]:block"
        text={`888 · ${t("secret.weak")}`}
      />
      {value && (
        <span className="col-start-1 row-start-1 flex items-center gap-2 @max-[22rem]:gap-1">
          <span aria-hidden className="flex gap-1 @max-[22rem]:gap-0.5">
            {[1, 2, 3].map((step) => (
              <span
                key={step}
                className={cn(
                  "h-1 w-5 rounded-full @max-[22rem]:w-2 @max-[16rem]:w-1",
                  step > bars
                    ? "bg-border"
                    : bars === 1
                      ? "bg-destructive-indicator"
                      : bars === 2
                        ? "bg-warning-indicator"
                        : "bg-success-indicator",
                )}
              />
            ))}
          </span>
          <span>
            {value.length} ·{" "}
            {weak ? (
              <>
                <span className="@min-[40em]:hidden" title={t("secret.weak")}>
                  {labels[strength]}
                </span>
                <span className="hidden @min-[40em]:inline">
                  {t("secret.weak")}
                </span>
              </>
            ) : (
              labels[strength]
            )}
          </span>
        </span>
      )}
    </span>
  )
}
