import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"

/** Switching views keeps the catalog search intact. */
export function FavoriteNavigation({
  count,
  isWorkbenchView,
  handleBrowseCatalog,
  handleOpenWorkbench,
}: {
  count: number
  isWorkbenchView: boolean
  handleBrowseCatalog: () => void
  handleOpenWorkbench: () => void
}) {
  const { t } = useTranslation("modelList")
  return (
    <div className="inline-flex items-center rounded-lg bg-surface-subtle p-0.5 text-xs">
      <button
        type="button"
        aria-pressed={!isWorkbenchView}
        onClick={handleBrowseCatalog}
        className="rounded-md px-2 py-1.5 text-muted-foreground hover:text-foreground aria-pressed:bg-card aria-pressed:font-semibold aria-pressed:text-foreground aria-pressed:shadow-sm"
      >
        {t("favorites.catalog")}
      </button>
      <button
        type="button"
        aria-pressed={isWorkbenchView}
        onClick={handleOpenWorkbench}
        className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-muted-foreground hover:text-foreground aria-pressed:bg-card aria-pressed:font-semibold aria-pressed:text-foreground aria-pressed:shadow-sm"
      >
        {t("favorites.title")}{" "}
        <span className="text-warning-text tabular-nums">{count}</span>
      </button>
    </div>
  )
}

/** A location request can still be limited by the current source or filters. */
export function FavoriteLocation({
  locatedId,
  isLoading,
  hasModelData,
  found,
  onAllAccounts,
  handleOpenWorkbench,
  onClear,
}: {
  locatedId: string
  isLoading: boolean
  hasModelData: boolean
  found: boolean
  onAllAccounts?: () => void
  handleOpenWorkbench: () => void
  onClear: () => void
}) {
  const { t } = useTranslation("modelList")
  return (
    <div className="my-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-surface-subtle px-3 py-2 text-sm wrap-anywhere">
      <span role="status" className="me-auto">
        {isLoading
          ? t("status.loading")
          : !hasModelData
            ? t("favorites.catalogRequired")
            : found
              ? t("favorites.found", { id: locatedId })
              : t("favorites.miss", { id: locatedId })}
      </span>
      {!found && !isLoading && onAllAccounts && (
        <Button variant="outline" size="sm" onClick={onAllAccounts}>
          {t("allAccounts")}
        </Button>
      )}
      <Button variant="link" size="sm" onClick={handleOpenWorkbench}>
        {t("favorites.back")}
      </Button>
      <Button variant="ghost" size="sm" onClick={onClear}>
        {t("favorites.clear")}
      </Button>
    </div>
  )
}
