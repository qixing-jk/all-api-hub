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

/** Share clipboard and toast behavior between the catalog and favorites. */
export function useCopyQuoteId() {
  const { t } = useTranslation("modelList")
  return async (id: string, keepBottomClear = false) => {
    const options =
      keepBottomClear && window.matchMedia("(max-width: 639px)").matches
        ? { position: "top-center" as const }
        : undefined
    try {
      await navigator.clipboard.writeText(id)
      toast.success(t("common:secret.copied"), options)
      return true
    } catch {
      toast.error(t("common:feedback.copyFailed"), options)
      return false
    }
  }
}

/** Copy the provider ID even when the selected quote uses a display alias. */
export function CopyQuoteId({ id }: { id: string }) {
  const { t } = useTranslation("modelList")
  const copy = useCopyQuoteId()
  return (
    <Button
      type="button"
      size="icon-xs"
      variant="ghost"
      className="shrink-0"
      title={t("directory.copy")}
      aria-label={t("directory.copy")}
      onClick={() => copy(id)}
    >
      <Copy aria-hidden />
    </Button>
  )
}
