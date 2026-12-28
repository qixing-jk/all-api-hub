import { Cpu } from "lucide-react"
import { useId, type ComponentProps, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { AccountKeyIcon } from "~/components/icons/productIcons"
import { SegmentedControl } from "~/components/SegmentedControl"
import { SiteUrlActions, useSiteUrlActions } from "~/components/SiteUrlActions"
import { Label, SearchableSelect } from "~/components/ui"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import { trackProductAnalyticsActionStarted } from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"

type AccountView = typeof MENU_ITEM_IDS.MODELS | typeof MENU_ITEM_IDS.KEYS

interface AccountScopeBarProps {
  view: AccountView
  label: string
  selector: ComponentProps<typeof SearchableSelect> & { "data-testid": string }
  siteUrl?: string
  switchTestId: string
  onSwitchView?: () => void
  keysDisabledReason?: string
  children?: ReactNode
}

const viewButton =
  "min-h-7 gap-1.5 px-2.5 py-0.5 text-xs aria-pressed:text-link sm:px-2.5 sm:py-0.5 sm:text-xs"

/** The source picker and peer page share a layout, while each page owns its route. */
export function AccountScopeBar({
  view,
  label,
  selector,
  siteUrl,
  switchTestId,
  onSwitchView,
  keysDisabledReason,
  children,
}: AccountScopeBarProps) {
  const { t } = useTranslation(["common", "modelList", "keyManagement"])
  const id = useId()
  const siteActions = useSiteUrlActions(siteUrl)
  const isModels = view === MENU_ITEM_IDS.MODELS
  const analytics = {
    entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    featureId: isModels
      ? PRODUCT_ANALYTICS_FEATURE_IDS.ModelList
      : PRODUCT_ANALYTICS_FEATURE_IDS.KeyManagement,
    surfaceId: isModels
      ? PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListPage
      : PRODUCT_ANALYTICS_SURFACE_IDS.OptionsKeyManagementHeader,
  }

  const hasSelection = Boolean(selector.value)

  const switchView = (next: AccountView) => {
    if (next === view || !onSwitchView) return
    onSwitchView()
    void trackProductAnalyticsActionStarted({
      ...analytics,
      actionId: isModels
        ? PRODUCT_ANALYTICS_ACTION_IDS.OpenAccountKeyManagementFromModel
        : PRODUCT_ANALYTICS_ACTION_IDS.OpenAccountModelListFromKeyManagement,
    })
  }

  return (
    <ProductAnalyticsScope {...analytics}>
      <div
        data-slot={hasSelection ? "account-scope-bar" : undefined}
        data-page-motion-item
        className={
          hasSelection
            ? "[container-type:inline-size] flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-border bg-surface-subtle px-2.5 py-density-2"
            : "min-w-0"
        }
      >
        <div
          className={
            hasSelection
              ? "flex w-72 max-w-full min-w-0 items-center overflow-hidden rounded-xl border border-border-strong bg-card shadow-xs dark:border-border"
              : "flex min-w-0 flex-col gap-1.5"
          }
        >
          {!hasSelection && (
            <Label htmlFor={id} className="self-start leading-5">
              {label}
            </Label>
          )}
          <SearchableSelect
            {...selector}
            id={id}
            aria-label={label}
            className={
              hasSelection
                ? "min-h-[calc(var(--density-control)-2px)] flex-1 rounded-none border-0 shadow-none focus-visible:ring-inset"
                : undefined
            }
            contentClassName={
              hasSelection ? "min-w-[min(20rem,calc(100vw-2rem))]" : undefined
            }
            wrapOptionLabels={hasSelection}
          />
          {hasSelection && <SiteUrlActions actions={siteActions} inSelector />}
        </div>
        {hasSelection && (
          <>
            {(onSwitchView || keysDisabledReason) && (
              <SegmentedControl<AccountView>
                aria-label={t("common:accountViews.label")}
                value={view}
                layout="fit"
                size="sm"
                className="gap-0.5 border border-border bg-muted p-[3px]"
                onValueChange={switchView}
                options={[
                  {
                    value: MENU_ITEM_IDS.MODELS,
                    label: (
                      <>
                        <Cpu aria-hidden="true" className="size-3.5" />
                        {t("common:accountViews.models")}
                      </>
                    ),
                    buttonClassName: viewButton,
                    testId: isModels ? undefined : switchTestId,
                    title: isModels
                      ? undefined
                      : t("keyManagement:actions.openSelectedAccountModels"),
                  },
                  {
                    value: MENU_ITEM_IDS.KEYS,
                    label: (
                      <>
                        <AccountKeyIcon
                          aria-hidden="true"
                          className="size-3.5"
                        />
                        {t("common:accountViews.keys")}
                      </>
                    ),
                    buttonClassName: viewButton,
                    testId: isModels ? switchTestId : undefined,
                    title:
                      isModels && !keysDisabledReason
                        ? t("modelList:actions.openSelectedAccountKeys")
                        : undefined,
                    disabled: Boolean(keysDisabledReason),
                    description: keysDisabledReason,
                  },
                ]}
              />
            )}
            {children}
            {keysDisabledReason ? (
              <span
                aria-hidden="true"
                className="text-xs text-muted-foreground"
              >
                {keysDisabledReason}
              </span>
            ) : (
              <span className="ms-auto hidden text-xs text-muted-foreground [@container(min-width:48rem)]:block">
                {isModels
                  ? t("common:accountViews.modelsHint")
                  : t("common:accountViews.keysHint")}
              </span>
            )}
          </>
        )}
      </div>
    </ProductAnalyticsScope>
  )
}
