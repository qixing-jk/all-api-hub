import { Cpu, RefreshCw, Settings2 } from "lucide-react"
import { useTranslation } from "react-i18next"

import {
  Alert,
  Button,
  EmptyState,
  Spinner,
  WorkflowTransitionButton,
} from "~/components/ui"
import { openAccountLoginSettings } from "~/features/AccountManagement/credentialRecovery/accountLoginSettings"
import {
  MODEL_LIST_FALLBACK_STATUS_SCOPES,
  type AccountFallbackControls,
} from "~/features/ModelList/catalog/modelDataTypes"
import {
  MODEL_MANAGEMENT_SOURCE_KINDS,
  type ModelManagementSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import toast from "~/lib/notify"
import { isAccountVisiblePlazaModelList } from "~/services/accounts/accountSiteProfile/modelList"
import { resolveAccountSitePricingUrl } from "~/services/accounts/accountSiteProfile/urls"
import {
  getExternalKeyManagementUrl,
  getStaticAccountSiteRouteUrl,
  SITE_ROUTE_KINDS,
} from "~/services/accounts/utils/siteRouteResolver"
import type { DisplaySiteData } from "~/types"
import { formatLocaleDateTime } from "~/utils/core/formatters"
import { createLogger } from "~/utils/core/logger"
import { SITE_SUPPORT_ERROR_TYPES } from "~/utils/navigation/feedbackLinks"
import { openSiteSupportRequestPage } from "~/utils/navigation/feedbackPages"

import { AccountFallbackCard } from "./AccountFallbackCard"
import { getPrimarySource } from "./FallbackKeys"

const logger = createLogger("ModelListStatusIndicator")

interface StatusIndicatorProps {
  selectedSource: ModelManagementSource | null
  isLoading: boolean
  dataFormatError: boolean
  loadErrorMessage: string | null
  isBrowserProofError?: boolean
  currentAccount: DisplaySiteData | undefined
  loadPricingData: () => void
  accountFallback: AccountFallbackControls | null
  unsupportedSource: boolean
  authenticationExpired?: boolean
  retainedData?: boolean
  dataUpdatedAt?: number
}

/**
 * Displays loading or error feedback for model pricing fetch status.
 * @param props Component props.
 * @param props.selectedSource Currently selected source.
 * @param props.isLoading Whether pricing data is loading.
 * @param props.dataFormatError Flag indicating invalid data format.
 * @param props.loadErrorMessage Current load error message, if any.
 * @param props.authenticationExpired Whether a direct load requires signing in again.
 * @param props.isBrowserProofError Whether the request failed during browser-proof signing.
 * @param props.retainedData Whether previously loaded data remains visible.
 * @param props.dataUpdatedAt Successful load time of the visible data.
 * @param props.currentAccount Account details for navigation links.
 * @param props.loadPricingData Retry handler.
 * @param props.accountFallback Transient account-key fallback controls for the current account.
 * @param props.unsupportedSource Whether the selected source has no model-list route.
 * @returns Status UI for loading/error or null when idle.
 */
export function StatusIndicator({
  selectedSource,
  isLoading,
  dataFormatError,
  loadErrorMessage,
  isBrowserProofError = false,
  currentAccount,
  loadPricingData,
  accountFallback,
  unsupportedSource,
  authenticationExpired = false,
  retainedData = false,
  dataUpdatedAt,
}: StatusIndicatorProps) {
  const { t } = useTranslation("modelList")
  const siteLoginUrl =
    authenticationExpired && currentAccount?.baseUrl
      ? getStaticAccountSiteRouteUrl(
          {
            baseUrl: currentAccount.baseUrl,
            siteType: currentAccount.siteType,
          },
          SITE_ROUTE_KINDS.Login,
        )
      : null
  const isAccountVisiblePlaza = Boolean(
    currentAccount && isAccountVisiblePlazaModelList(currentAccount.siteType),
  )
  const proofActions =
    isBrowserProofError && currentAccount ? (
      <ProofRecoveryActions
        account={currentAccount}
        isLoading={isLoading}
        onRetry={loadPricingData}
      />
    ) : null
  if (!selectedSource) {
    return (
      <EmptyState
        icon={<Cpu className="h-12 w-12" />}
        title={t("pleaseSelectFirst")}
      />
    )
  }

  if (isLoading && !retainedData && !accountFallback?.isLoadingCatalog) {
    return (
      <div className="py-density-12 text-center">
        <Spinner size="lg" className="mx-auto mb-density-4" />
        <p className="text-sm text-muted-foreground dark:text-secondary-foreground">
          {t("status.loading")}
        </p>
      </div>
    )
  }

  const pricingUrl =
    dataFormatError && currentAccount
      ? resolveAccountSitePricingUrl({
          siteType: currentAccount.siteType,
          baseUrl: currentAccount.baseUrl,
        })
      : undefined

  if (retainedData) {
    return (
      <Alert
        compact
        variant="warning"
        className="mb-density-3"
        title={
          isBrowserProofError
            ? t("status.browserProofTitle")
            : t("status.refreshFailedRetainedTitle")
        }
        description={
          isBrowserProofError
            ? `${loadErrorMessage ?? ""} ${t("status.browserProofRetainedDescription")}`
            : `${dataFormatError ? t("status.formatNotStandard") : (loadErrorMessage ?? "")} ${t("status.refreshFailedRetainedDescription")}`
        }
      >
        {dataUpdatedAt && dataUpdatedAt > 0 ? (
          <p className="mt-density-2 text-xs">
            {t("status.lastLoadedAt")}{" "}
            <time dateTime={new Date(dataUpdatedAt).toISOString()}>
              {formatLocaleDateTime(dataUpdatedAt)}
            </time>
          </p>
        ) : null}
        {isBrowserProofError ? (
          <div className="mt-density-3">{proofActions}</div>
        ) : (
          <div className="mt-density-3 flex flex-wrap items-center gap-2">
            {pricingUrl && (
              <WorkflowTransitionButton
                size="sm"
                variant="secondary"
                onClick={() =>
                  window.open(pricingUrl, "_blank", "noopener,noreferrer")
                }
              >
                {t("status.goToSitePricing")}
              </WorkflowTransitionButton>
            )}
            <Button
              size="sm"
              variant="secondary"
              onClick={loadPricingData}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              {t("status.retryLoad")}
            </Button>
          </div>
        )}
      </Alert>
    )
  }

  if (
    unsupportedSource &&
    selectedSource.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS
  ) {
    return (
      <EmptyState
        icon={<Cpu className="h-12 w-12" />}
        title={t("status.unsupportedSourceTitle")}
      />
    )
  }

  if (
    unsupportedSource &&
    selectedSource.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT &&
    currentAccount
  ) {
    return (
      <EmptyState
        icon={<Cpu className="h-12 w-12" />}
        title={t("status.unsupportedSourceTitle")}
        description={
          getExternalKeyManagementUrl(currentAccount)
            ? t("status.keyManagementUnsupportedSourceDescription")
            : t("status.unsupportedSourceDescription")
        }
      />
    )
  }

  if (
    selectedSource.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT &&
    currentAccount &&
    accountFallback?.isAvailable &&
    !accountFallback.isActive &&
    !isBrowserProofError &&
    (accountFallback.statusScope ===
      MODEL_LIST_FALLBACK_STATUS_SCOPES.RuntimeKey ||
      (isAccountVisiblePlaza && dataFormatError) ||
      loadErrorMessage) &&
    (!authenticationExpired || accountFallback.runtimeKeys.length > 0)
  ) {
    return (
      <AccountFallbackCard
        key={currentAccount.id}
        accountId={currentAccount.id}
        fallback={accountFallback}
        primarySource={getPrimarySource(
          t,
          accountFallback.statusScope,
          isAccountVisiblePlaza,
        )}
        message={loadErrorMessage}
        formatError={
          isAccountVisiblePlaza && dataFormatError ? { pricingUrl } : undefined
        }
        authenticationExpired={authenticationExpired}
        loginUrl={siteLoginUrl}
        onRetry={loadPricingData}
      />
    )
  }

  if (loadErrorMessage) {
    if (isBrowserProofError) {
      return (
        <Alert
          variant="warning"
          className="mb-density-6"
          title={t("status.browserProofTitle")}
          description={loadErrorMessage}
          aria-live="polite"
        >
          {proofActions}
        </Alert>
      )
    }

    return (
      <Alert
        variant={isAccountVisiblePlaza ? "default" : "destructive"}
        className="mb-density-6"
        title={
          isAccountVisiblePlaza
            ? undefined
            : authenticationExpired
              ? t("status.authenticationExpiredTitle")
              : selectedSource.kind === MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE
                ? t("status.profileLoadFailedTitle")
                : t("status.genericLoadFailedTitle")
        }
        description={
          isAccountVisiblePlaza
            ? t("status.fallback.description")
            : loadErrorMessage
        }
      >
        {authenticationExpired && siteLoginUrl ? (
          <a
            href={siteLoginUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center text-sm font-medium text-link underline underline-offset-4"
          >
            {t("status.siteLogin")}
          </a>
        ) : null}
        <div className="mt-density-4 flex flex-col gap-x-3 gap-y-density-3 sm:flex-row">
          <Button
            variant="secondary"
            onClick={loadPricingData}
            leftIcon={<RefreshCw className="h-4 w-4" />}
          >
            {t("status.retryLoad")}
          </Button>
        </div>
      </Alert>
    )
  }

  if (dataFormatError && currentAccount) {
    return (
      <Alert variant="warning" className="mb-density-6">
        <div>
          <h3 className="mb-density-2 text-lg font-medium">
            {t("status.incompatibleFormat")}
          </h3>
          <p className="mb-density-4 text-sm">{t("status.incompatibleDesc")}</p>
          <div className="flex flex-col gap-x-3 gap-y-density-3 sm:flex-row">
            {pricingUrl && (
              <WorkflowTransitionButton
                variant="default"
                onClick={() =>
                  window.open(pricingUrl, "_blank", "noopener,noreferrer")
                }
              >
                {t("status.goToSitePricing")}
              </WorkflowTransitionButton>
            )}
            <Button
              variant="secondary"
              onClick={loadPricingData}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              {t("status.retryLoad")}
            </Button>
          </div>
        </div>
      </Alert>
    )
  }

  return null
}

/** Shared by initial proof failures and refreshes that retain earlier results. */
function ProofRecoveryActions({
  account: currentAccount,
  isLoading,
  onRetry,
}: {
  account: DisplaySiteData
  isLoading: boolean
  onRetry: () => void
}) {
  const { t } = useTranslation("modelList")
  const baseUrl = currentAccount.baseUrl?.trim()
  const openLoginSettings = () => {
    if (!currentAccount.id) return
    void openAccountLoginSettings(currentAccount.id).catch((error) => {
      logger.error("Failed to open account login settings", error)
      toast.error(t("messages:toast.error.operationFailedGeneric"))
    })
  }

  return (
    <div className="flex flex-col gap-x-3 gap-y-density-2 sm:flex-row sm:flex-wrap">
      {currentAccount.id ? (
        <Button
          variant="secondary"
          onClick={openLoginSettings}
          leftIcon={<Settings2 className="h-4 w-4" />}
        >
          {t("status.browserProofConfigureLogin")}
        </Button>
      ) : null}
      <Button
        variant="ghost"
        onClick={onRetry}
        loading={isLoading}
        disabled={isLoading}
        leftIcon={<RefreshCw className="h-4 w-4" />}
      >
        {t("status.browserProofRetry")}
      </Button>
      <Button
        variant="link"
        className="h-auto justify-start px-0 text-left"
        onClick={() => {
          if (!baseUrl) return
          void openSiteSupportRequestPage({
            siteUrl: baseUrl,
            errorType: SITE_SUPPORT_ERROR_TYPES.ModelListProofRejected,
            errorMessage: t("status.browserProofFeedbackDescription"),
          }).catch((error) => {
            logger.error("Failed to open proof compatibility feedback", error)
            toast.error(t("messages:toast.error.operationFailedGeneric"))
          })
        }}
        disabled={!baseUrl}
      >
        {t("status.browserProofFeedback")}
      </Button>
    </div>
  )
}

/** Keep native key management and support requests in the source header. */
export function UnsupportedSourceActions({
  currentAccount,
}: {
  currentAccount: DisplaySiteData
}) {
  const { t } = useTranslation("modelList")
  const consoleUrl = getExternalKeyManagementUrl(currentAccount)
  const baseUrl = currentAccount.baseUrl?.trim()
  const handleRequestSiteSupport = () => {
    if (!baseUrl) return

    void openSiteSupportRequestPage({
      siteUrl: baseUrl,
      errorType: SITE_SUPPORT_ERROR_TYPES.ModelListUnsupported,
      errorMessage: t("status.unsupportedSourceSupportRequestErrorMessage", {
        siteType: currentAccount.siteType,
      }),
    }).catch((error) => {
      logger.error("Failed to open model-list site-support request", error)
    })
  }

  return (
    <>
      {consoleUrl && (
        <Button
          size="sm"
          onClick={() =>
            window.open(consoleUrl, "_blank", "noopener,noreferrer")
          }
        >
          {t("status.openApiKeyConsole")}
        </Button>
      )}
      <Button
        size="sm"
        variant={consoleUrl ? "secondary" : "outline"}
        onClick={handleRequestSiteSupport}
        disabled={!baseUrl}
      >
        {t("status.requestSiteSupport")}
      </Button>
    </>
  )
}
