import { Copy, KeyRound, Star, Terminal, Wrench } from "lucide-react"
import React from "react"
import { useTranslation } from "react-i18next"

import { IconButton } from "~/components/ui"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import { modelDisplayName } from "~/features/ModelList/presentation/modelListItems"
import { ModelVendorMark } from "~/features/ModelList/presentation/ModelVendorMark"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { VerificationHistorySummary } from "~/features/Verification/api/VerificationHistorySummary"
import type { ModelPricing } from "~/services/modelList/pricingModel"
import type { ResolvedModelVendor } from "~/services/models/modelMetadata/types"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import type { ApiVerificationHistorySummary } from "~/services/verification/verificationResultHistory"

import { LocalModelActions } from "../ModelCardActions"

interface ModelItemHeaderProps {
  model: ModelPricing
  resolvedVendor: ResolvedModelVendor
  isAvailableForUser: boolean
  handleCopyModelName: () => void
  groupSummary?: {
    label: string
    overflowCount?: number
    title: string
  }
  groupControl?: React.ReactNode
  capabilityControl?: React.ReactNode
  verificationSummary?: ApiVerificationHistorySummary | null
  onOpenKeyDialog?: () => void
  onVerifyApi?: () => void
  onVerifyCliSupport?: () => void
  trailingContent?: React.ReactNode
  isComparisonOffer?: boolean
  isFavorite?: boolean
  onToggleFavorite?: () => void
}

const optionsEntrypoint = PRODUCT_ANALYTICS_ENTRYPOINTS.Options
const rowActionsSurface =
  PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListRowActions

export const ModelItemHeader: React.FC<ModelItemHeaderProps> = ({
  model,
  resolvedVendor,
  isAvailableForUser,
  handleCopyModelName,
  groupSummary,
  groupControl,
  capabilityControl,
  verificationSummary,
  onOpenKeyDialog,
  onVerifyApi,
  onVerifyCliSupport,
  trailingContent,
  isComparisonOffer = false,
  isFavorite,
  onToggleFavorite,
}) => {
  const { t } = useTranslation(["modelList", "aiApiVerification"])
  const localActions = React.useContext(LocalModelActions)
  const displayName = modelDisplayName(model)
  const favoriteLabel = t(
    isFavorite ? "favorites.removeFromWorkbench" : "favorites.addToWorkbench",
  )
  const showRequestModelId = displayName !== model.model_name
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-y-density-1-5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-density-1 sm:gap-x-3">
        <div className="flex min-w-0 flex-[1_1_9rem] items-center gap-x-2 sm:gap-x-3">
          <ModelVendorMark vendor={resolvedVendor} variant="badge" />

          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <h3
                className={`max-w-full min-w-0 truncate text-sm font-semibold sm:text-base md:text-lg ${isComparisonOffer ? "sr-only" : ""} ${
                  isAvailableForUser
                    ? "text-foreground"
                    : "text-muted-foreground"
                }`}
                aria-hidden={isComparisonOffer || undefined}
              >
                {displayName}
              </h3>
              {onToggleFavorite && (
                <IconButton
                  variant="ghost"
                  size="sm"
                  onClick={onToggleFavorite}
                  title={favoriteLabel}
                  aria-label={favoriteLabel}
                  aria-pressed={isFavorite}
                  className="size-6 shrink-0 text-muted-foreground hover:text-warning-text"
                >
                  <Star
                    className={`h-3 w-3 sm:h-3.5 sm:w-3.5 ${isFavorite ? "fill-current text-warning-indicator" : ""}`}
                  />
                </IconButton>
              )}

              {capabilityControl}
            </div>
            {showRequestModelId ? (
              <p
                className="mt-0.5 truncate font-mono text-2xs text-muted-foreground sm:text-xs"
                title={model.model_name}
              >
                {model.model_name}
              </p>
            ) : null}
          </div>
        </div>

        <ProductAnalyticsScope
          entrypoint={optionsEntrypoint}
          featureId={PRODUCT_ANALYTICS_FEATURE_IDS.ModelList}
          surfaceId={rowActionsSurface}
        >
          <div className="ms-auto flex shrink-0 items-center gap-x-1">
            <IconButton
              variant="ghost"
              size="sm"
              disabled={!!localActions}
              onClick={handleCopyModelName}
              title={t("modelList:actions.copyModelName")}
              aria-label={t("modelList:actions.copyModelName")}
              className="shrink-0"
              analyticsAction={PRODUCT_ANALYTICS_ACTION_IDS.CopyModelName}
            >
              <Copy className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
            </IconButton>

            {onOpenKeyDialog && (
              <IconButton
                variant="ghost"
                size="sm"
                onClick={onOpenKeyDialog}
                title={t("modelList:actions.keyForModel")}
                aria-label={t("modelList:actions.keyForModel")}
                data-testid={MODEL_LIST_TEST_IDS.modelKeyDialogButton}
                className="shrink-0"
                analyticsAction={
                  PRODUCT_ANALYTICS_ACTION_IDS.OpenModelKeyDialog
                }
              >
                <KeyRound className="h-3 w-3 text-theme-600 sm:h-3.5 sm:w-3.5 dark:text-theme-400" />
              </IconButton>
            )}

            {onVerifyApi && (
              <IconButton
                variant="ghost"
                size="sm"
                onClick={onVerifyApi}
                title={t("modelList:actions.verifyApi")}
                aria-label={t("modelList:actions.verifyApi")}
                data-testid={MODEL_LIST_TEST_IDS.verifyApiButton}
                className="shrink-0"
                analyticsAction={PRODUCT_ANALYTICS_ACTION_IDS.VerifyModelApi}
              >
                <Wrench className="h-3 w-3 text-link sm:h-3.5 sm:w-3.5" />
              </IconButton>
            )}

            {onVerifyCliSupport && (
              <IconButton
                variant="ghost"
                size="sm"
                onClick={onVerifyCliSupport}
                aria-label={t("modelList:actions.verifyCliSupport")}
                tooltip={t(
                  "aiApiVerification:verifyDialog.requestProfiles.shortcutTooltip",
                )}
                data-testid={MODEL_LIST_TEST_IDS.verifyCliSupportButton}
                className="shrink-0"
                analyticsAction={
                  PRODUCT_ANALYTICS_ACTION_IDS.VerifyModelCliSupport
                }
              >
                <Terminal className="h-3 w-3 text-link sm:h-3.5 sm:w-3.5" />
              </IconButton>
            )}
          </div>
        </ProductAnalyticsScope>
      </div>

      {(onVerifyApi || groupControl || groupSummary || trailingContent) && (
        <div className="@container flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-density-1-5 sm:gap-x-2">
          {onVerifyApi && (
            <VerificationHistorySummary
              summary={verificationSummary}
              badgeClassName={groupControl ? "min-h-6.25 text-xs" : undefined}
            />
          )}
          {groupControl ||
            (groupSummary && (
              <span
                className="inline-flex max-w-full min-w-0 items-center gap-1 text-xs whitespace-nowrap text-muted-foreground"
                title={groupSummary.title}
                aria-label={groupSummary.title}
              >
                <span className="truncate">{groupSummary.label}</span>
                {typeof groupSummary.overflowCount === "number" && (
                  <span aria-hidden="true">+{groupSummary.overflowCount}</span>
                )}
              </span>
            ))}

          {trailingContent}
        </div>
      )}
    </div>
  )
}
