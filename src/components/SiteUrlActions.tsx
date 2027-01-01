import { Copy } from "lucide-react"
import { useTranslation } from "react-i18next"

import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { IconButton } from "~/components/ui"
import toast from "~/lib/notify"
import { PRODUCT_ANALYTICS_ACTION_IDS } from "~/services/productAnalytics/contracts"
import { createTab } from "~/utils/browser/tabs"
import { tryParseHttpUrl } from "~/utils/core/urlParsing"

/** Preserve the saved address for copying, but only open a parsed HTTP(S) URL. */
export function useSiteUrlActions(baseUrl?: string, isAccount = true) {
  const { t } = useTranslation(["modelList", "common"])
  const url = baseUrl?.trim()
  const siteUrl = tryParseHttpUrl(url)
  const copy = async () => {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      toast.success(t("messages.siteUrlCopied"))
    } catch {
      toast.error(t("common:feedback.copyFailed"))
    }
  }

  return {
    url,
    copy,
    openSite: siteUrl
      ? () => void createTab(siteUrl.toString(), true)
      : undefined,
    copyAction: isAccount
      ? PRODUCT_ANALYTICS_ACTION_IDS.CopyAccountSiteUrl
      : PRODUCT_ANALYTICS_ACTION_IDS.CopyBaseUrl,
    openAction: isAccount
      ? PRODUCT_ANALYTICS_ACTION_IDS.OpenAccountSite
      : undefined,
  }
}

/** Render compact URL commands on a model card or inside the account picker. */
export function SiteUrlActions({
  actions,
  inSelector = false,
}: {
  actions: ReturnType<typeof useSiteUrlActions>
  inSelector?: boolean
}) {
  const { t } = useTranslation("modelList")
  const { url, copy, copyAction, openSite, openAction } = actions
  if (!url) return null

  const actionProps = {
    variant: "ghost",
    size: inSelector ? "none" : "xs",
    className: inSelector
      ? "size-8 rounded-none focus-visible:ring-inset focus-visible:ring-offset-0"
      : undefined,
  } as const

  return (
    <div
      className={
        inSelector
          ? "inline-flex shrink-0 items-center divide-x divide-border border-s border-border"
          : "inline-flex min-w-0 items-center gap-0.5"
      }
    >
      <IconButton
        {...actionProps}
        aria-label={t("actions.copySiteUrl")}
        onClick={copy}
        analyticsAction={copyAction}
      >
        <Copy className="size-3.5 text-muted-foreground" />
      </IconButton>
      {openSite && (
        <IconButton
          {...actionProps}
          aria-label={t("actions.openSite")}
          onClick={openSite}
          analyticsAction={openAction}
        >
          <WorkflowTransitionIcon className="size-3.5 text-muted-foreground" />
        </IconButton>
      )}
    </div>
  )
}
