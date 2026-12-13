import { Plus } from "lucide-react"
import { useTranslation } from "react-i18next"

import {
  IconButton,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import {
  API_CREDENTIAL_PROFILES_TEST_IDS,
  getApiCredentialEndpointOptionTestId,
} from "~/features/ApiCredentialProfiles/testIds"
import { BatchSelectionControl } from "~/features/KeyManagement/inventory/BatchSelectionControl"
import { cn } from "~/lib/utils"
import { PRODUCT_ANALYTICS_ACTION_IDS } from "~/services/productAnalytics/contracts"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"

import type { ApiCredentialEndpointGroup } from "./useApiCredentialEndpointListViewModel"
import type { useCredentialBatchExport } from "./useCredentialBatchExport"

interface ApiCredentialEndpointNavigationProps {
  useSidebar: boolean
  profiles: ApiCredentialProfile[]
  getGroupSelection: ReturnType<
    typeof useCredentialBatchExport
  >["selection"]["getGroupSelection"]
  groups: ApiCredentialEndpointGroup[]
  selectedBaseUrl: string
  onSelectBaseUrl: (baseUrl: string) => void
  onAddCredential: (baseUrl: string) => void
}

const API_CREDENTIAL_ENDPOINT_SELECT_ID = "api-credential-endpoint-select"
/**
 * Renders a compact endpoint label without hiding path-level distinctions.
 */
function getEndpointLabel(baseUrl: string): string {
  try {
    const parsed = new URL(baseUrl)
    const pathname = parsed.pathname === "/" ? "" : parsed.pathname
    return `${parsed.host}${pathname}`
  } catch {
    return baseUrl
  }
}

/** Keep the same library selection and counts in both endpoint layouts. */
export function ApiCredentialEndpointNavigation({
  useSidebar,
  profiles,
  getGroupSelection,
  groups,
  selectedBaseUrl,
  onSelectBaseUrl,
  onAddCredential,
}: ApiCredentialEndpointNavigationProps) {
  const { t } = useTranslation(["apiCredentialProfiles", "keyManagement"])
  const getGroupLabel = (group: ApiCredentialEndpointGroup) => {
    const { selectedCount } = getGroupSelection(group.profiles)
    const selectedLabel = selectedCount
      ? t("keyManagement:batchManagedSiteExport.actions.selectAll", {
          selected: selectedCount,
          total: group.profiles.length,
        })
      : null
    return {
      selectedLabel,
      label:
        selectedLabel ??
        t("apiCredentialProfiles:grouping.credentialCount", {
          count: group.profiles.length,
        }),
    }
  }
  const selectAllLabel = t("apiCredentialProfiles:grouping.selectAllEndpoints")
  const selectAll = (
    <label className="flex cursor-pointer items-center gap-1.5 font-medium text-secondary-foreground">
      <BatchSelectionControl
        {...getGroupSelection(profiles)}
        label={selectAllLabel}
      />
      {selectAllLabel}
    </label>
  )

  if (!useSidebar) {
    return (
      <div className="border-b border-border bg-surface-subtle/70 px-3 py-density-3 dark:border-border-subtle dark:bg-background/50">
        <div className="mb-density-1-5 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
          <label htmlFor={API_CREDENTIAL_ENDPOINT_SELECT_ID}>
            {t("apiCredentialProfiles:grouping.baseUrlSelector")}
          </label>
          {selectAll}
        </div>
        <Select value={selectedBaseUrl} onValueChange={onSelectBaseUrl}>
          <SelectTrigger
            id={API_CREDENTIAL_ENDPOINT_SELECT_ID}
            size="sm"
            data-testid={API_CREDENTIAL_PROFILES_TEST_IDS.endpointSelector}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start" className="max-w-[calc(100vw-1rem)]">
            {groups.map((group) => (
              <SelectItem
                key={group.baseUrl}
                value={group.baseUrl}
                data-testid={getApiCredentialEndpointOptionTestId(
                  group.profiles[0]!.id,
                )}
              >
                <span className="min-w-0 truncate">
                  {getEndpointLabel(group.baseUrl)}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {getGroupLabel(group).label}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    )
  }

  return (
    <nav
      aria-label={t("apiCredentialProfiles:grouping.navigationLabel")}
      data-testid={API_CREDENTIAL_PROFILES_TEST_IDS.endpointNavigation}
      className="max-h-(--api-credential-list-height) overflow-y-auto overscroll-contain border-r border-border bg-surface-subtle/70 px-2 py-density-2 dark:border-border-subtle dark:bg-background/50"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-density-1 pb-density-2 text-xs text-muted-foreground">
        <span className="font-semibold tracking-wide uppercase">
          {t("apiCredentialProfiles:grouping.baseUrls")}
        </span>
        {selectAll}
      </div>
      <div className="space-y-density-1">
        {groups.map((group) => {
          const { label, selectedLabel: selection } = getGroupLabel(group)
          const selected = group.baseUrl === selectedBaseUrl
          return (
            <div
              key={group.baseUrl}
              className={cn(
                "flex min-w-0 items-center rounded-lg border transition-colors",
                selected
                  ? "border-primary-soft-border bg-primary-soft text-primary-soft-foreground"
                  : "border-transparent text-secondary-foreground hover:bg-card dark:hover:bg-background",
              )}
            >
              <button
                type="button"
                aria-description={selection ?? undefined}
                aria-current={selected ? "true" : undefined}
                aria-label={group.baseUrl}
                className="min-w-0 flex-1 rounded-lg px-3 py-density-2-5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                onClick={() => onSelectBaseUrl(group.baseUrl)}
              >
                <span
                  className="block truncate text-sm font-medium"
                  title={group.baseUrl}
                >
                  {getEndpointLabel(group.baseUrl)}
                </span>
                <span
                  className={cn(
                    "mt-density-1 block text-xs",
                    selection
                      ? "font-medium text-primary"
                      : "text-muted-foreground",
                  )}
                >
                  {label}
                </span>
              </button>
              <IconButton
                variant="ghost"
                size="sm"
                onClick={() => onAddCredential(group.baseUrl)}
                data-testid={
                  API_CREDENTIAL_PROFILES_TEST_IDS.endpointNavigationAddCredentialButton
                }
                aria-label={`${t("apiCredentialProfiles:grouping.addCredential")}: ${group.baseUrl}`}
                className="mr-1 shrink-0"
                analyticsAction={
                  PRODUCT_ANALYTICS_ACTION_IDS.OpenCreateApiCredentialProfileDialog
                }
              >
                <Plus className="h-4 w-4" />
              </IconButton>
            </div>
          )
        })}
      </div>
    </nav>
  )
}
