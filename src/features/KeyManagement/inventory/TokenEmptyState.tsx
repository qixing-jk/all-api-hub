import { Globe2, KeyRound, Plus, RefreshCw, TriangleAlert } from "lucide-react"
import { useTranslation } from "react-i18next"

import { EmptyState } from "~/components/ui"
import { KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE } from "~/features/KeyManagement/constants"
import { getKeyResourcePresentationPolicy } from "~/features/KeyManagement/presentation/keyResourcePresentationPolicy"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { getExternalKeyManagementUrl } from "~/services/accounts/utils/siteRouteResolver"
import type { DisplaySiteData } from "~/types"
import { createTab } from "~/utils/browser/tabs"
import { createLogger } from "~/utils/core/logger"
import { SITE_SUPPORT_ERROR_TYPES } from "~/utils/navigation/feedbackLinks"
import { openSiteSupportRequestPage } from "~/utils/navigation/feedbackPages"

const logger = createLogger("TokenList")

/**
 * Empty state content for no tokens or filtered results.
 * @param props Component props container.
 * @param props.selectedAccount Currently selected account identifier.
 * @param props.totalCount Known resources before filtering.
 * @param props.handleAddToken Callback to open the add-token flow.
 * @param props.canCreateTokens Whether the current account scope supports token creation.
 * @param props.displayData Account display data used to determine empty states.
 * @param props.currentAccountLoadError Error message shown when the selected account fails to load.
 * @param props.currentAccountUnsupportedKeyManagement Whether the selected account site type lacks a key-management route.
 * @param props.onRetryCurrentAccount Optional callback to retry loading the selected account.
 * @param props.onAddAccount Optional callback to open the add-account flow.
 * @param props.onRequestAccountSelection Optional callback to focus the account selector.
 * @param props.searchTerm Active search text, if any.
 * @param props.onSearchAllKeys Check remaining readable keys in the current filters.
 * @param props.statusFilterLabel Selected status filter label, if any.
 * @param props.accountFilterLabels Selected account-chip filter labels, if any.
 * @param props.otherFilterLabels Other active filter labels, if any.
 * @param props.onClearFilters Clears active search, status, and account filters.
 */
export function TokenEmptyState({
  selectedAccount,
  totalCount,
  handleAddToken,
  canCreateTokens = true,
  displayData,
  currentAccountLoadError,
  currentAccountUnsupportedKeyManagement = false,
  onRetryCurrentAccount,
  onAddAccount,
  onRequestAccountSelection,
  searchTerm = "",
  onSearchAllKeys,
  statusFilterLabel,
  accountFilterLabels = [],
  otherFilterLabels = [],
  onClearFilters,
}: {
  selectedAccount: string
  totalCount: number
  handleAddToken: () => void
  canCreateTokens?: boolean
  displayData: DisplaySiteData[]
  currentAccountLoadError?: string | null
  currentAccountUnsupportedKeyManagement?: boolean
  onRetryCurrentAccount?: () => void
  onAddAccount?: () => void
  onRequestAccountSelection?: () => void
  searchTerm?: string
  onSearchAllKeys?: () => void
  statusFilterLabel?: string
  accountFilterLabels?: string[]
  otherFilterLabels?: string[]
  onClearFilters?: () => void
}) {
  const { t } = useTranslation(["keyManagement", "account"])
  const currentAccount =
    selectedAccount && selectedAccount !== KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE
      ? (displayData.find((account) => account.id === selectedAccount) ?? null)
      : null

  const handleOpenCurrentAccountSite = () => {
    const baseUrl = currentAccount?.baseUrl?.trim()
    if (!baseUrl) return
    void createTab(baseUrl, true)
  }

  const handleRequestSiteSupport = () => {
    const baseUrl = currentAccount?.baseUrl?.trim()
    if (!currentAccount || !baseUrl) return

    void openSiteSupportRequestPage({
      siteUrl: baseUrl,
      errorType: SITE_SUPPORT_ERROR_TYPES.KeyManagementUnsupported,
      errorMessage: t(
        "keyManagement:unsupportedSource.supportRequestErrorMessage",
        {
          siteType: currentAccount.siteType,
        },
      ),
    }).catch((error) => {
      logger.error("Failed to open key-management site-support request", error)
    })
  }

  // 如果没有账户
  if (displayData.length === 0) {
    return (
      <EmptyState
        icon={<KeyRound className="h-12 w-12" />}
        title={t("account:emptyState")}
        description={t("keyManagement:pleaseAddAccount")}
        action={
          onAddAccount
            ? {
                label: t("account:addFirstAccount"),
                onClick: onAddAccount,
                variant: "default",
                icon: <Plus className="h-4 w-4" />,
              }
            : undefined
        }
      />
    )
  }

  if (!selectedAccount) {
    return (
      <EmptyState
        icon={<KeyRound className="h-12 w-12" />}
        title={t("keyManagement:pleaseSelectAccount")}
        description={t("keyManagement:selectAccountToContinue")}
        action={
          onRequestAccountSelection
            ? {
                label: t("keyManagement:selectAccount"),
                onClick: onRequestAccountSelection,
                variant: "default",
              }
            : undefined
        }
      />
    )
  }

  if (currentAccountLoadError) {
    return (
      <EmptyState
        variant="destructive"
        icon={<TriangleAlert className="h-12 w-12" />}
        title={t("loadError.title")}
        description={t("loadError.description")}
        descriptionClassName="max-w-xl whitespace-pre-line"
        className="mt-density-4"
        actions={[
          {
            label: t("refreshTokenList"),
            onClick: () => onRetryCurrentAccount?.(),
            variant: "default",
            icon: <RefreshCw className="h-4 w-4" />,
            disabled: !onRetryCurrentAccount,
          },
          {
            label: t("loadError.openSite"),
            onClick: handleOpenCurrentAccountSite,
            variant: "outline",
            icon: <Globe2 className="h-4 w-4" />,
            disabled: !currentAccount?.baseUrl?.trim(),
          },
        ]}
      />
    )
  }

  if (currentAccountUnsupportedKeyManagement && currentAccount) {
    return (
      <EmptyState
        icon={<KeyRound className="h-12 w-12" />}
        title={t("keyManagement:unsupportedSource.title")}
        description={t("keyManagement:unsupportedSource.description")}
        action={{
          label: t("keyManagement:unsupportedSource.requestSiteSupport"),
          onClick: handleRequestSiteSupport,
          disabled: !currentAccount.baseUrl?.trim(),
        }}
      />
    )
  }

  const normalizedSearchTerm = searchTerm.trim()
  const activeFilterCount =
    Number(Boolean(normalizedSearchTerm)) +
    Number(Boolean(statusFilterLabel)) +
    accountFilterLabels.length +
    otherFilterLabels.length

  // 如果没有密钥，也没有活动筛选
  if (totalCount === 0 && activeFilterCount === 0) {
    const consoleUrl =
      currentAccount && !canCreateTokens
        ? getExternalKeyManagementUrl(currentAccount)
        : null
    if (consoleUrl && currentAccount) {
      return (
        <EmptyState
          icon={<KeyRound className="h-12 w-12" />}
          title={t("noKeys")}
          description={getKeyResourcePresentationPolicy(
            currentAccount.siteType,
          ).createUnavailableReason?.(t)}
          action={{
            label: t("modelList:status.openApiKeyConsole"),
            onClick: () => void createTab(consoleUrl, true),
            icon: <Globe2 className="h-4 w-4" />,
          }}
        />
      )
    }

    return (
      <EmptyState
        icon={<KeyRound className="h-12 w-12" />}
        title={t("noKeys")}
        action={{
          label: t("createFirstKey"),
          onClick: handleAddToken,
          variant: "default",
          icon: <Plus className="h-4 w-4" />,
          testId: KEY_MANAGEMENT_TEST_IDS.emptyStateAddTokenButton,
          disabled: !canCreateTokens,
        }}
      />
    )
  }

  // 搜索无结果
  const activeFilters = [
    // The search box may contain a full secret. Do not repeat it in the summary.
    statusFilterLabel
      ? `${t("native.statusFilter.label")}: ${statusFilterLabel}`
      : "",
    ...accountFilterLabels.map(
      (label) => `${t("noMatchingKeysAccountFilter")}: ${label}`,
    ),
    ...otherFilterLabels.map(
      (label) => `${t("native.groupFilter.label")}: ${label}`,
    ),
  ]
    .filter(Boolean)
    .join(" · ")
  const clearActionLabel =
    activeFilterCount > 1 || otherFilterLabels.length > 0
      ? t("clearFilters")
      : normalizedSearchTerm
        ? t("clearSearch")
        : statusFilterLabel
          ? t("resetStatusFilter")
          : t("clearAccountFilter")
  const searchAll = normalizedSearchTerm && onSearchAllKeys
  return (
    <EmptyState
      icon={<KeyRound className="h-12 w-12" />}
      title={t("noMatchingKeys")}
      description={
        <span className="space-y-density-2">
          <span className="block">
            {searchAll
              ? t("searchAllKeysDescription")
              : normalizedSearchTerm
                ? t("noMatchingKeysSearchDescription")
                : accountFilterLabels.length > 0
                  ? t("noMatchingKeysAccountDescription")
                  : t("noMatchingKeysStatusDescription")}
          </span>
          {activeFilters ? (
            <span className="block text-xs text-muted-foreground">
              {t("noMatchingKeysFilters")}: {activeFilters}
            </span>
          ) : null}
        </span>
      }
      actions={[
        ...(searchAll
          ? [{ label: t("searchAllKeys"), onClick: searchAll }]
          : []),
        ...(onClearFilters && activeFilterCount > 0
          ? [
              {
                label: clearActionLabel,
                onClick: onClearFilters,
                variant: "outline" as const,
              },
            ]
          : []),
      ]}
    />
  )
}
