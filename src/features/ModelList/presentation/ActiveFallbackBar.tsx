import { KeyRound, LayoutGrid } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Badge, Button } from "~/components/ui"
import type { AccountFallbackControls } from "~/features/ModelList/catalog/modelDataTypes"

import {
  FallbackKeyPicker,
  ManageKeysButton,
  PRIMARY_SOURCE_KINDS,
  type PrimarySource,
} from "./FallbackKeys"

/** Keep the catalog's actual key visible even during a failed or pending switch. */
export function ActiveFallbackBar({
  accountId,
  fallback,
  primarySource,
  supportsPricing,
  isLoading,
}: {
  accountId: string
  fallback: AccountFallbackControls
  primarySource: PrimarySource
  supportsPricing: boolean
  isLoading: boolean
}) {
  const { t } = useTranslation("modelList")
  const failedKey = fallback.runtimeKeys.find(
    (key) => key.id === fallback.failedRuntimeKeyId,
  )
  return (
    <div className="mb-density-3 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-foreground">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {primarySource.kind === PRIMARY_SOURCE_KINDS.None ? (
          <span className="flex max-w-full min-w-0 items-center gap-1.5 font-semibold">
            <KeyRound className="size-3.5 shrink-0 text-info-text" />
            <span
              className="truncate"
              title={fallback.activeRuntimeKeyName ?? undefined}
            >
              {t("status.fallback.keyCatalog")} ·{" "}
              {fallback.activeRuntimeKeyName}
            </span>
          </span>
        ) : (
          <div className="flex max-w-full min-w-0 items-center rounded-md bg-surface-subtle p-0.5">
            <Button
              variant="ghost"
              size="xs"
              disabled={isLoading}
              loading={isLoading && !fallback.isLoadingCatalog}
              onClick={fallback.retryPrimary}
              leftIcon={<LayoutGrid />}
            >
              {primarySource.label}
              <Badge size="sm" variant="warning" className="px-1">
                {t("common:actions.retry")}
              </Badge>
            </Button>
            <span className="flex min-w-0 items-center gap-1.5 rounded bg-card px-2 py-1 font-semibold text-primary-soft-foreground shadow-xs">
              <span className="size-1.5 shrink-0 rounded-full bg-primary" />
              <span
                className="truncate"
                title={fallback.activeRuntimeKeyName ?? undefined}
              >
                {t("status.fallback.title")} · {fallback.activeRuntimeKeyName}
              </span>
            </span>
          </div>
        )}
        <Badge variant={supportsPricing ? "info" : "secondary"} size="sm">
          {supportsPricing
            ? t("status.fallback.priced")
            : t("status.fallback.discovery")}
        </Badge>
        <div className="ml-auto flex w-full min-w-0 items-center gap-1 sm:w-auto">
          <FallbackKeyPicker
            inline
            keys={fallback.runtimeKeys}
            selectedId={fallback.selectedRuntimeKeyId ?? undefined}
            disabled={isLoading}
            onSelect={(id) => {
              if (id !== fallback.selectedRuntimeKeyId)
                void fallback.loadCatalog(id)
            }}
          />
          <ManageKeysButton accountId={accountId} />
        </div>
      </div>
      {fallback.catalogLoadErrorMessage && (
        <div
          role="alert"
          className="mt-2 flex flex-wrap items-center gap-x-2 border-l-2 border-destructive pl-2 wrap-anywhere"
        >
          <strong>
            {t("status.fallback.catalogLoadFailedTitle")} · {failedKey?.label}
          </strong>
          {fallback.catalogLoadErrorMessage}
          <Button
            variant="link"
            size="xs"
            disabled={isLoading}
            onClick={() => void fallback.loadCatalog(failedKey?.id)}
          >
            {t("common:actions.retry")}
          </Button>
        </div>
      )}
    </div>
  )
}
