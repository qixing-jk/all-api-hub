import { useTranslation } from "react-i18next"

import { SearchableSelect } from "~/components/ui"
import {
  ALL_ACCOUNTS_SOURCE_VALUE,
  toAccountSourceValue,
  toProfileSourceValue,
} from "~/features/ModelList/catalog/modelManagementSources"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { trackProductAnalyticsActionCompleted } from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_MODE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SOURCE_KINDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
  PRODUCT_ANALYTICS_TARGET_KINDS,
} from "~/services/productAnalytics/contracts"
import type { DisplaySiteData } from "~/types"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"
import { tryParseUrl } from "~/utils/core/urlParsing"

export interface ModelSourceSelectProps {
  selectedSourceValue: string
  setSelectedSourceValue: (sourceValue: string) => void
  accounts: Pick<DisplaySiteData, "id" | "name">[]
  profiles: Pick<ApiCredentialProfile, "id" | "name" | "baseUrl">[]
}

/**
 * Maps a source selector value to the coarse analytics source kind.
 */
function resolveAnalyticsSourceKind(sourceValue: string) {
  if (sourceValue === ALL_ACCOUNTS_SOURCE_VALUE) {
    return PRODUCT_ANALYTICS_SOURCE_KINDS.ModelAllAccounts
  }

  if (sourceValue.startsWith("account:")) {
    return PRODUCT_ANALYTICS_SOURCE_KINDS.ModelAccount
  }

  if (sourceValue.startsWith("profile:")) {
    return PRODUCT_ANALYTICS_SOURCE_KINDS.ModelProfile
  }

  return PRODUCT_ANALYTICS_SOURCE_KINDS.Unknown
}

/** Keep the catalog and favorites pickers on the same source values, labels and search behavior. */
export function useModelSourceSelect({
  accounts,
  profiles,
  selectedSourceValue,
  setSelectedSourceValue,
}: ModelSourceSelectProps) {
  const { t } = useTranslation("modelList")
  const handleSourceChange = (sourceValue: string) => {
    setSelectedSourceValue(sourceValue)
    void trackProductAnalyticsActionCompleted({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.SelectModelSource,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListPage,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      insights: {
        targetKind: PRODUCT_ANALYTICS_TARGET_KINDS.ModelSource,
        mode: PRODUCT_ANALYTICS_MODE_IDS.AccountFilter,
        sourceKind: resolveAnalyticsSourceKind(sourceValue),
      },
    })
  }

  return {
    "data-testid": MODEL_LIST_TEST_IDS.sourceSelector,
    options: [
      ...(accounts.length > 0
        ? [
            {
              value: ALL_ACCOUNTS_SOURCE_VALUE,
              label: t("allAccounts"),
            },
          ]
        : []),
      ...accounts.map((account) => ({
        value: toAccountSourceValue(account.id),
        label: account.name,
      })),
      ...profiles.map((profile) => ({
        value: toProfileSourceValue(profile.id),
        label: t("sourceLabels.profileOption", {
          name: profile.name,
          host: tryParseUrl(profile.baseUrl)?.hostname ?? profile.baseUrl,
        }),
      })),
    ],
    value: selectedSourceValue ?? "",
    onChange: handleSourceChange,
    placeholder: t("pleaseSelectSource"),
  }
}

/** Use a compact trigger in the favorites status bar. */
export function ModelSourceSelect(props: ModelSourceSelectProps) {
  const { t } = useTranslation("modelList")
  const selector = useModelSourceSelect(props)
  return (
    <SearchableSelect
      {...selector}
      aria-label={t("selectSource")}
      placeholder={t("selectSource")}
      className="min-h-7 w-auto max-w-full gap-1 px-2 py-1 text-xs text-foreground"
      contentClassName="w-[min(20rem,calc(100vw-1rem))]"
      wrapOptionLabels
    />
  )
}
