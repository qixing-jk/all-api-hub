import { Database, RefreshCw, WifiOff, X } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Button, Spinner } from "~/components/ui"
import { ACCOUNT_FORM_SECTIONS } from "~/features/AccountManagement/components/AccountDialog/form/accountFormSections"
import { buildAccountLoginSettingsTarget } from "~/features/AccountManagement/credentialRecovery/accountLoginSettings"
import { getPersonalizedCatalogFallbackMessage } from "~/features/ModelList/catalog/modelDataDiagnostics"
import type { AccountFallbackControls } from "~/features/ModelList/catalog/modelDataTypes"
import {
  ALL_ACCOUNTS_SOURCE_VALUE,
  isProfileSourceValue,
  toAccountSourceValue,
  toProfileSourceValue,
} from "~/features/ModelList/catalog/modelManagementSources"
import {
  ModelSourceSelect,
  type ModelSourceSelectProps,
} from "~/features/ModelList/catalog/ModelSourceSelect"
import { FallbackKeyPicker } from "~/features/ModelList/presentation/FallbackKeys"
import { cn } from "~/lib/utils"
import {
  getStaticAccountSiteRouteUrl,
  SITE_ROUTE_KINDS,
} from "~/services/accounts/utils/siteRouteResolver"
import {
  MODEL_CATALOG_FAILURE_CATEGORIES,
  type ModelCatalogFailureCategory,
} from "~/services/modelList/pricingModel"
import type { DisplaySiteData } from "~/types"
import { buildOptionsMenuItemUrl } from "~/utils/navigation/optionsPage"

type CatalogAccount = Pick<
  DisplaySiteData,
  "id" | "name" | "baseUrl" | "siteType"
>

export interface FavoriteCatalog extends ModelSourceSelectProps {
  totalModels: number
  refreshAccountCount?: number
  incompleteCatalog?: { message: string; count: number }
  expiredAccounts?: CatalogAccount[]
  personalizedIssues?: {
    account: CatalogAccount
    category: ModelCatalogFailureCategory
  }[]
  providerCatalogFallbackAccounts?: CatalogAccount[]
  retryProfileRead?: () => void
  retryInitialAccountRead?: () => void
  accountReadFailed?: boolean
  keyChoice?: AccountFallbackControls
  canLoadAllAccounts: boolean
  suggestAllAccounts: boolean
  failureMessage?: string
  recovery?: {
    activeKey?: string | null
    message: string
    retryLabel: string
    retry: () => void
    retryKey?: { label: string; retry: () => void }
  }
  needsKeySelection?: boolean
  unsupportedSource?: boolean
  onOpenAccounts: () => void
  onOpenProfiles: () => void
}

/** A site login may leave the extension's saved credential expired. Keep this workbench open for retry. */
function CatalogAccountRecovery({
  account,
  showName,
  editOnly = false,
}: {
  account: CatalogAccount
  showName: boolean
  editOnly?: boolean
}) {
  const { t } = useTranslation(["modelList", "accountDialog"])
  const loginUrl =
    account.baseUrl &&
    getStaticAccountSiteRouteUrl(account, SITE_ROUTE_KINDS.Login)
  const edit = buildAccountLoginSettingsTarget(
    account.id,
    ACCOUNT_FORM_SECTIONS.AUTH,
  )
  const link = "font-medium text-link underline underline-offset-4"
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      {showName && <span className="break-all">{account.name}</span>}
      {!editOnly && loginUrl && (
        <a
          href={loginUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={link}
        >
          {t("status.siteLogin")}
          {showName && <span className="sr-only"> {account.name}</span>}
        </a>
      )}
      <a
        href={buildOptionsMenuItemUrl(edit.menuItemId, edit.params)}
        target="_blank"
        rel="noopener noreferrer"
        className={link}
      >
        {t("accountDialog:title.edit")}
        {(showName || editOnly) && (
          <span className="sr-only"> {account.name}</span>
        )}
      </a>
    </span>
  )
}

/** Load only an explicitly chosen key when the account catalog failed. */
function CatalogKeyChoice({ fallback }: { fallback: AccountFallbackControls }) {
  const { t } = useTranslation("modelList")
  if (fallback.runtimeKeyLoadErrorMessage || !fallback.runtimeKeys.length) {
    return (
      <>
        <span>
          {fallback.runtimeKeyLoadErrorMessage
            ? t("status.fallback.loadKeysFailedFallback")
            : t("status.fallback.noKeysTitle")}
        </span>
        <Button size="xs" variant="outline" onClick={fallback.loadRuntimeKeys}>
          {t("status.fallback.reloadKeys")}
        </Button>
      </>
    )
  }
  return (
    <>
      <span>
        {fallback.isActive
          ? t("status.fallback.switchKey")
          : t("status.fallback.guide")}
      </span>
      <span className="inline-flex w-44 max-w-full">
        <FallbackKeyPicker
          inline
          keys={fallback.runtimeKeys}
          selectedId={
            fallback.isActive
              ? (fallback.selectedRuntimeKeyId ?? undefined)
              : undefined
          }
          disabled={fallback.isLoadingCatalog}
          onSelect={fallback.loadCatalog}
        />
      </span>
    </>
  )
}

/** The catalog belongs to the workbench. The favorite list remains usable in every state. */
export function FavoriteCatalogBar({
  catalog,
  isOnline,
  isLoading,
  isRefreshing,
  hasModelData,
  onRetry,
  onDismiss,
  onShowSources,
}: {
  catalog: FavoriteCatalog
  isOnline: boolean
  isLoading: boolean
  isRefreshing: boolean
  hasModelData: boolean
  onRetry: () => void
  onDismiss?: () => void
  onShowSources?: () => void
}) {
  const { t } = useTranslation("modelList")
  const {
    accounts,
    profiles,
    selectedSourceValue,
    setSelectedSourceValue,
    totalModels,
    incompleteCatalog,
    recovery,
    expiredAccounts = [],
    personalizedIssues = [],
    providerCatalogFallbackAccounts = [],
  } = catalog
  const keyChoice = catalog.keyChoice
  const readFailed =
    !!catalog.retryInitialAccountRead || !!catalog.retryProfileRead
  const needsSetup = !accounts.length && !profiles.length
  const loading = isLoading || (isRefreshing && !!onDismiss)
  const allAccounts = selectedSourceValue === ALL_ACCOUNTS_SOURCE_VALUE
  const selectedSourceName =
    selectedSourceValue === ALL_ACCOUNTS_SOURCE_VALUE
      ? t("allAccounts")
      : (accounts.find(
          (account) => toAccountSourceValue(account.id) === selectedSourceValue,
        )?.name ??
        profiles.find(
          (profile) => toProfileSourceValue(profile.id) === selectedSourceValue,
        )?.name)
  const needsLogin = expiredAccounts.length > 0
  const scopeChanged =
    personalizedIssues.length > 0 || providerCatalogFallbackAccounts.length > 0
  const failed =
    !!selectedSourceValue &&
    (!hasModelData ||
      !!incompleteCatalog ||
      !!recovery ||
      scopeChanged ||
      needsLogin ||
      !!catalog.failureMessage)
  const empty = !failed && hasModelData && totalModels === 0
  const picker = (
    <ModelSourceSelect
      accounts={accounts}
      profiles={profiles}
      selectedSourceValue={selectedSourceValue}
      setSelectedSourceValue={setSelectedSourceValue}
    />
  )
  const barClass =
    "flex min-h-10 min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-t bg-surface-subtle px-3 py-1.5 text-xs"
  if (!isOnline) {
    return (
      <div className={barClass}>
        <span
          role="status"
          className="me-auto inline-flex items-center gap-2 text-muted-foreground"
        >
          <WifiOff className="size-4" />
          {t("favorites.offline")}
        </span>
        {catalog.canLoadAllAccounts && (
          <Button
            size="xs"
            variant="outline"
            onClick={onRetry}
            loading={loading}
            leftIcon={<RefreshCw />}
          >
            {t("favorites.retryConnection")}
          </Button>
        )}
      </div>
    )
  }
  // Keep actionable diagnostics visible even when the picker is closed.
  if (
    !readFailed &&
    !onDismiss &&
    !(loading && selectedSourceValue) &&
    !failed &&
    !empty
  ) {
    if (!selectedSourceValue || !onShowSources) return null
    return (
      <div className={barClass} role="status">
        <span className="min-w-0 flex-1 text-muted-foreground">
          {t("favorites.sourceScope", {
            source: selectedSourceName ?? t("favorites.unknownSource"),
          })}
        </span>
        <Button size="xs" variant="outline" onClick={onShowSources}>
          {t("favorites.changeSource")}
        </Button>
      </div>
    )
  }
  if (needsSetup && !readFailed && !loading) return null
  if (loading) {
    return (
      <div className={barClass} role="status">
        <Spinner size="sm" aria-hidden />
        <span className="font-semibold">{t("favorites.catalogSource")}</span>
        {isRefreshing ? t("common:status.refreshing") : t("status.loading")}
      </div>
    )
  }

  const warning = failed || empty || needsSetup || readFailed
  const selected = !needsSetup && !!selectedSourceValue
  const canRetry = (failed || empty) && !catalog.unsupportedSource
  return (
    <div className={barClass}>
      <div className="flex min-w-0 flex-1 basis-60 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="inline-flex items-center gap-2 font-semibold">
          <span
            aria-hidden
            className={cn(
              "size-1.5 rounded-full",
              warning
                ? "bg-warning-text"
                : hasModelData
                  ? "bg-success-text"
                  : "bg-primary",
            )}
          />
          {t("favorites.catalogSource")}
        </span>
        {selected
          ? picker
          : !readFailed && <span>{t("favorites.notSelected")}</span>}
        {catalog.retryInitialAccountRead && (
          <>
            <span role="alert">{t("favorites.accountReadFailed")}</span>
            <Button
              size="xs"
              variant="outline"
              onClick={catalog.retryInitialAccountRead}
              leftIcon={<RefreshCw />}
            >
              {t("favorites.reloadAccounts")}
            </Button>
          </>
        )}
        {catalog.retryProfileRead && (
          <>
            <span role="alert">{t("favorites.profileReadFailed")}</span>
            <Button
              size="xs"
              variant="outline"
              onClick={catalog.retryProfileRead}
              leftIcon={<RefreshCw />}
            >
              {t("favorites.reloadProfiles")}
            </Button>
          </>
        )}
        {failed && (
          <span
            role="alert"
            className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
          >
            {incompleteCatalog &&
              incompleteCatalog.count !== personalizedIssues.length && (
                <span className="break-all text-warning-text">
                  {incompleteCatalog.message}
                </span>
              )}
            {catalog.accountReadFailed ? (
              <span>{t("favorites.accountReadFailed")}</span>
            ) : (
              needsLogin && (
                <span>{t("status.authenticationExpiredTitle")}</span>
              )
            )}
            {personalizedIssues.map(({ account, category }) => (
              <span key={account.id} className="min-w-0 wrap-anywhere">
                {allAccounts && <strong>{account.name} · </strong>}
                {t("personalizedCatalogFallback.title")} ·{" "}
                {getPersonalizedCatalogFallbackMessage(category, t)}{" "}
                {(category === MODEL_CATALOG_FAILURE_CATEGORIES.AUTH ||
                  category === MODEL_CATALOG_FAILURE_CATEGORIES.PERMISSION) && (
                  <CatalogAccountRecovery
                    account={account}
                    showName={false}
                    editOnly
                  />
                )}
              </span>
            ))}
            {providerCatalogFallbackAccounts.length > 0 && (
              <span className="min-w-0 wrap-anywhere">
                {allAccounts ? (
                  <>
                    {t("providerCatalogFallbackNotice.allAccountsDescription")}{" "}
                    <strong>
                      {providerCatalogFallbackAccounts
                        .map((account) => account.name)
                        .join(", ")}
                    </strong>
                  </>
                ) : (
                  t("providerCatalogFallbackNotice.description")
                )}
              </span>
            )}
            {expiredAccounts.map((account) => (
              <CatalogAccountRecovery
                key={account.id}
                account={account}
                showName={
                  selectedSourceValue === ALL_ACCOUNTS_SOURCE_VALUE &&
                  incompleteCatalog?.count !== 1
                }
              />
            ))}
            {recovery?.activeKey && (
              <strong className="min-w-0 wrap-anywhere">
                {t("status.fallback.keyCatalog")} · {recovery.activeKey}
              </strong>
            )}
            {!incompleteCatalog &&
              !needsLogin &&
              (recovery?.message ??
                catalog.failureMessage ??
                (!scopeChanged &&
                  (catalog.unsupportedSource
                    ? t("status.unsupportedSourceTitle")
                    : t("status.genericLoadFailedTitle"))))}
            {keyChoice && <CatalogKeyChoice fallback={keyChoice} />}
            {recovery?.retryKey && (
              <span className="min-w-0 wrap-anywhere text-warning-text">
                {t("status.fallback.catalogLoadFailedTitle")} ·{" "}
                {recovery.retryKey.label}
              </span>
            )}
          </span>
        )}
        {empty && <span role="status">{t("emptyCatalogTitle")}</span>}
        {hasModelData && totalModels > 0 && (
          <span role="status" className="text-muted-foreground tabular-nums">
            {t("totalModels", { count: totalModels })}
          </span>
        )}
        {!selected && !needsSetup && !readFailed && (
          <span className="text-muted-foreground">
            {t("favorites.sourceHint")}
          </span>
        )}
      </div>
      {canRetry && recovery?.retryKey && (
        <Button
          size="xs"
          variant="outline"
          onClick={recovery.retryKey.retry}
          leftIcon={<RefreshCw />}
          className="max-w-full"
        >
          <span className="truncate">
            {t("status.fallback.retry", { source: recovery.retryKey.label })}
          </span>
        </Button>
      )}
      {canRetry && (
        <Button
          size="xs"
          variant="outline"
          onClick={recovery?.retry ?? onRetry}
          leftIcon={catalog.needsKeySelection ? <Database /> : <RefreshCw />}
        >
          {catalog.needsKeySelection
            ? t("favorites.catalog")
            : !allAccounts && personalizedIssues.length > 0
              ? t("personalizedCatalogFallback.retry")
              : catalog.retryInitialAccountRead &&
                  isProfileSourceValue(selectedSourceValue)
                ? t("favorites.retryProfileCatalog")
                : (recovery?.retryLabel ?? t("common:actions.retry"))}
        </Button>
      )}
      {!selected && !(needsSetup && readFailed) && (
        <div className="flex max-w-full flex-wrap items-center gap-1.5">
          {catalog.canLoadAllAccounts && (
            <Button
              size="xs"
              variant="outline"
              className="min-h-7"
              leftIcon={<Database />}
              onClick={() => setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE)}
            >
              {t("favorites.loadAll")}
            </Button>
          )}
          {picker}
        </div>
      )}
      {onDismiss && !readFailed && !failed && !empty && (
        <Button
          size="xs"
          variant="ghost"
          onClick={onDismiss}
          aria-label={t("common:actions.close")}
        >
          <X />
        </Button>
      )}
    </div>
  )
}
