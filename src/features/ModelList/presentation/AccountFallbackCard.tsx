import { ChevronDown, CircleAlert, KeyRound, RefreshCw } from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"

import { Badge, Button } from "~/components/ui"
import type { AccountFallbackControls } from "~/features/ModelList/catalog/modelDataTypes"
import { cn } from "~/lib/utils"

import {
  FallbackKeyPicker,
  ManageKeysButton,
  PRIMARY_SOURCE_KINDS,
  type PrimarySource,
} from "./FallbackKeys"

interface AccountFallbackCardProps {
  accountId: string
  fallback: AccountFallbackControls
  primarySource: PrimarySource
  message: string | null
  formatError?: { pricingUrl: string | undefined }
  loginUrl?: string | null
  authenticationExpired: boolean
  onRetry: () => void
}

/** Keep the failed source actionable while the account's key inventory loads. */
export function AccountFallbackCard({
  accountId,
  fallback,
  primarySource,
  message,
  formatError,
  loginUrl,
  authenticationExpired,
  onRetry,
}: AccountFallbackCardProps) {
  const { t } = useTranslation("modelList")
  const [expanded, setExpanded] = useState(true)
  const drawerId = useId()
  const {
    runtimeKeys,
    isLoadingRuntimeKeys,
    isLoadingCatalog,
    catalogLoadErrorMessage,
    runtimeKeyLoadErrorMessage,
    hasLoadedRuntimeKeys,
  } = fallback
  const hasPrimary = primarySource.kind !== PRIMARY_SOURCE_KINDS.None
  const loadingKeys =
    isLoadingRuntimeKeys ||
    (!hasLoadedRuntimeKeys && !runtimeKeyLoadErrorMessage)
  const badge = loadingKeys
    ? t("common:status.loading")
    : runtimeKeyLoadErrorMessage || catalogLoadErrorMessage
      ? t("common:status.failed")
      : t("status.fallback.available", { count: runtimeKeys.length })
  return (
    <div className="mb-density-4 rounded-lg border border-border bg-card text-foreground">
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
        <div
          className="flex min-w-0 flex-[1_1_16rem] items-start gap-2"
          role={hasPrimary ? "alert" : "note"}
        >
          {hasPrimary ? (
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning-text" />
          ) : (
            <KeyRound className="mt-0.5 size-4 shrink-0 text-info-text" />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold">
                {authenticationExpired
                  ? t("status.authenticationExpiredTitle")
                  : hasPrimary
                    ? t("status.fallback.failed", {
                        source: primarySource.label,
                      })
                    : t("status.runtimeKeyScopedCatalogTitle")}
              </h3>
              {!hasPrimary ? (
                <Badge variant="info" size="sm">
                  {badge}
                </Badge>
              ) : formatError ? (
                <>
                  <Badge variant="warning" size="sm">
                    {t("status.incompatibleFormat")}
                  </Badge>
                  {formatError.pricingUrl && (
                    <a
                      className="text-xs text-link underline"
                      href={formatError.pricingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t("status.goToSitePricing")}
                    </a>
                  )}
                </>
              ) : fallback.statusCode ? (
                <Badge variant="warning" size="sm">
                  {fallback.statusCode}
                </Badge>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {!hasPrimary
                ? t("status.runtimeKeyScopedCatalogDescription")
                : primarySource.kind === PRIMARY_SOURCE_KINDS.Plaza
                  ? t("status.fallback.description")
                  : message}
            </p>
            {loginUrl && (
              <a
                className="text-sm text-link underline"
                href={loginUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("status.siteLogin")}
              </a>
            )}
          </div>
        </div>
        {hasPrimary ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="max-sm:gap-1 max-sm:text-xs max-sm:has-[>svg]:px-2"
              onClick={onRetry}
              disabled={isLoadingCatalog}
              leftIcon={<RefreshCw className="size-3.5" />}
            >
              {t("status.fallback.retry", { source: primarySource.label })}
            </Button>
            <Button
              size="sm"
              variant={expanded ? "secondary" : "ghost"}
              className={cn(
                "max-sm:gap-1 max-sm:text-xs max-sm:has-[>svg]:px-2",
                !expanded &&
                  "bg-primary-soft text-primary-soft-foreground hover:bg-primary-soft-hover",
              )}
              aria-expanded={expanded}
              aria-controls={drawerId}
              onClick={() => setExpanded(!expanded)}
            >
              <KeyRound className="size-3.5" />
              {t("status.fallback.title")}
              <Badge size="sm" variant="outline" className="bg-card px-1.5">
                {badge}
              </Badge>
              <ChevronDown
                className={cn("size-3.5", expanded && "rotate-180")}
              />
            </Button>
          </div>
        ) : (
          <ManageKeysButton accountId={accountId} />
        )}
      </div>
      {expanded && (
        <FallbackKeyDrawer
          drawerId={drawerId}
          accountId={accountId}
          fallback={fallback}
          primarySource={primarySource}
          authenticationExpired={authenticationExpired}
          loadingKeys={loadingKeys}
        />
      )}
    </div>
  )
}

/** Keep key selection and inventory recovery separate from primary-source retries. */
function FallbackKeyDrawer({
  drawerId,
  accountId,
  fallback,
  primarySource,
  authenticationExpired,
  loadingKeys,
}: Pick<
  AccountFallbackCardProps,
  "accountId" | "fallback" | "primarySource" | "authenticationExpired"
> & {
  drawerId: string
  loadingKeys: boolean
}) {
  const { t } = useTranslation("modelList")
  const {
    runtimeKeys,
    isLoadingRuntimeKeys,
    isLoadingCatalog,
    catalogLoadErrorMessage,
    runtimeKeyLoadErrorMessage,
  } = fallback
  const selected =
    runtimeKeys.length === 1
      ? runtimeKeys[0]
      : runtimeKeys.find((key) => key.id === fallback.selectedRuntimeKeyId)
  const busy = isLoadingCatalog || isLoadingRuntimeKeys
  const empty =
    !loadingKeys && !runtimeKeyLoadErrorMessage && !runtimeKeys.length
  const capability = fallback.supportsPricing
    ? t("status.fallback.priced")
    : t("status.fallback.discovery")
  return (
    <div
      id={drawerId}
      className="space-y-2.5 rounded-b-lg border-t border-border-subtle bg-surface-subtle/50 px-3.5 py-3 text-xs text-muted-foreground"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        {runtimeKeyLoadErrorMessage ? (
          <div
            role="alert"
            className="min-w-0 flex-[1_1_14rem] border-l-2 border-destructive pl-2 wrap-anywhere"
          >
            <p className="font-medium text-foreground">
              {runtimeKeyLoadErrorMessage}
            </p>
          </div>
        ) : empty ? (
          <div>
            <h4 className="text-sm font-semibold text-foreground">
              {t("status.fallback.noKeysTitle")}
            </h4>
            {t("status.fallback.noKeysDescription")}
          </div>
        ) : runtimeKeys.length ? (
          <p>
            {t("status.fallback.guide")}
            {primarySource.kind !== PRIMARY_SOURCE_KINDS.Plaza && (
              <> · {capability}</>
            )}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {!authenticationExpired && (
            <Button
              size={runtimeKeys.length ? "xs" : "sm"}
              variant={loadingKeys || runtimeKeys.length ? "ghost" : "outline"}
              loading={loadingKeys}
              disabled={busy}
              onClick={fallback.loadRuntimeKeys}
              leftIcon={<RefreshCw />}
            >
              {loadingKeys
                ? t("status.fallback.loadingKeys")
                : t("status.fallback.reloadKeys")}
            </Button>
          )}
          {primarySource.kind !== PRIMARY_SOURCE_KINDS.None &&
            !authenticationExpired && (
              <ManageKeysButton accountId={accountId} prominent={empty} />
            )}
        </div>
      </div>
      {runtimeKeys.length > 0 && (
        <>
          <FallbackKeyPicker
            keys={runtimeKeys}
            selectedId={selected?.id}
            disabled={busy}
            onSelect={fallback.setSelectedRuntimeKeyId}
          />
          {catalogLoadErrorMessage && (
            <div
              role="alert"
              className="border-l-2 border-destructive pl-2 wrap-anywhere"
            >
              <strong className="text-foreground">
                {t("status.fallback.catalogLoadFailedTitle")}
              </strong>{" "}
              {catalogLoadErrorMessage}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Button
              size="sm"
              onClick={() => void fallback.loadCatalog()}
              loading={isLoadingCatalog}
              disabled={busy || !selected}
            >
              {isLoadingCatalog
                ? t("status.loading")
                : catalogLoadErrorMessage
                  ? t("status.fallback.retryLoadWithKey")
                  : t("status.fallback.loadWithKey")}
            </Button>
            <span className="min-w-0 wrap-anywhere" aria-live="polite">
              {selected
                ? t("status.fallback.current", { name: selected.label })
                : t("status.fallback.selectHint")}
            </span>
          </div>
        </>
      )}
    </div>
  )
}
