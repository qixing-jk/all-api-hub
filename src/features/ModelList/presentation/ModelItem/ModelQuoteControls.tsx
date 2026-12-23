import { Copy } from "lucide-react"
import type { Ref } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import toast from "~/lib/notify"
import { cn } from "~/lib/utils"

/** Share the native search field while each surface owns focus and dismissal. */
export function QuoteSearchInput({
  ref,
  value,
  onChange,
  panel,
}: {
  ref: Ref<HTMLInputElement>
  value: string
  onChange: (query: string) => void
  panel?: boolean
}) {
  const { t } = useTranslation("modelList")
  const label = t("directory.placeholder")
  return (
    <input
      type="search"
      ref={ref}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={label}
      aria-label={label}
      className={cn(
        "h-8 min-w-0 flex-1 rounded-md border bg-card px-2 text-xs",
        panel && "max-sm:basis-full",
      )}
    />
  )
}

/** Copy the provider ID even when the selected quote uses a display alias. */
export function CopyQuoteId({ id }: { id: string }) {
  const { t } = useTranslation("modelList")
  /** Show the same feedback for both group and route IDs. */
  async function copy() {
    try {
      await navigator.clipboard.writeText(id)
      toast.success(t("common:secret.copied"))
    } catch {
      toast.error(t("common:feedback.copyFailed"))
    }
  }
  return (
    <Button
      type="button"
      size="icon-xs"
      variant="ghost"
      className="shrink-0"
      title={t("directory.copy")}
      aria-label={t("directory.copy")}
      onClick={copy}
    >
      <Copy aria-hidden />
    </Button>
  )
}
