import { Copy, Plus } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Badge, Button, CardList, Checkbox, IconButton } from "~/components/ui"
import {
  API_CREDENTIAL_PROFILES_VIEW_VARIANTS,
  type ApiCredentialProfileAssociatedKeyStateByProfileId,
  type ApiCredentialProfileAssociationAvailability,
  type ApiCredentialProfilesViewVariant,
} from "~/features/ApiCredentialProfiles/contracts"
import { ApiCredentialProfileListItem } from "~/features/ApiCredentialProfiles/list/ApiCredentialProfileListItem"
import { API_CREDENTIAL_PROFILES_TEST_IDS } from "~/features/ApiCredentialProfiles/testIds"
import type { ApiCredentialProfilesController } from "~/features/ApiCredentialProfiles/workspace/useApiCredentialProfilesController"
import { ManagedSiteTokenBatchExportDialog } from "~/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportDialog"
import { BatchSelectionControl } from "~/features/KeyManagement/inventory/BatchSelectionControl"
import { cn } from "~/lib/utils"
import { PRODUCT_ANALYTICS_ACTION_IDS } from "~/services/productAnalytics/contracts"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"

import { KiloCodeBatchProfileExportDialog } from "../export/KiloCodeBatchProfileExportDialog"
import { ApiCredentialEndpointNavigation } from "./ApiCredentialEndpointNavigation"
import { CredentialSelectionDock } from "./CredentialSelectionDock"
import { useApiCredentialEndpointListViewModel } from "./useApiCredentialEndpointListViewModel"
import { useCredentialBatchExport } from "./useCredentialBatchExport"

interface ApiCredentialProfilesListProps {
  profiles: ApiCredentialProfile[]
  controller: ApiCredentialProfilesController
  variant?: ApiCredentialProfilesViewVariant
  isFiltering?: boolean
  guidedImportEntry?: {
    profileId: string
    request: number
  }
  targetProfile?: {
    profileId: string
    request: number
  }
  associatedKeyStateByProfileId?: ApiCredentialProfileAssociatedKeyStateByProfileId
  associationAvailability: ApiCredentialProfileAssociationAvailability
  onOpenAssociatedKey?: (associationId: string) => void
  onConfirmAssociatedKey?: (associationId: string) => void
  onUnlinkAssociatedKey?: (associationId: string) => void
}

interface EndpointHeaderProps {
  selection: {
    label: string
    checked: boolean | "indeterminate"
    onSelectionChange: (checked: boolean) => void
  }
  baseUrl: string
  credentialCount: number
  onAddCredential?: (baseUrl: string) => void
  onCopyBaseUrl: (baseUrl: string) => void
  className?: string
}

interface EndpointProfileListProps extends Omit<
  ApiCredentialProfilesListProps,
  "variant" | "isFiltering"
> {
  getDisplayName: (profile: ApiCredentialProfile) => string
  getSelectionProps: ReturnType<
    typeof useCredentialBatchExport
  >["selection"]["getSelectionProps"]
}

/**
 * Shows the shared endpoint once per group and owns its copy action.
 */
function EndpointHeader({
  selection,
  baseUrl,
  credentialCount,
  onAddCredential,
  onCopyBaseUrl,
  className,
}: EndpointHeaderProps) {
  const { t } = useTranslation(["apiCredentialProfiles"])

  return (
    <div className={cn("min-w-0", className)}>
      <div className="flex min-w-0 items-center gap-density-1">
        <div className="flex min-w-0 flex-1 items-center gap-density-2">
          <BatchSelectionControl {...selection} />
          <code
            className="min-w-0 truncate font-mono text-xs font-semibold text-foreground sm:text-sm"
            title={baseUrl}
            data-testid={API_CREDENTIAL_PROFILES_TEST_IDS.endpointBaseUrl}
          >
            {baseUrl}
          </code>
          <Badge
            variant="secondary"
            size="sm"
            className="shrink-0"
            data-testid={
              API_CREDENTIAL_PROFILES_TEST_IDS.endpointCredentialCount
            }
          >
            {t("apiCredentialProfiles:grouping.credentialCount", {
              count: credentialCount,
            })}
          </Badge>
        </div>
        {onAddCredential ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onAddCredential(baseUrl)}
            data-testid={
              API_CREDENTIAL_PROFILES_TEST_IDS.endpointAddCredentialButton
            }
            aria-label={t("apiCredentialProfiles:grouping.addCredential")}
            className="min-h-(--density-control-sm) shrink-0 gap-density-1-5 px-2 text-xs"
            leftIcon={<Plus className="h-4 w-4" />}
            analyticsAction={
              PRODUCT_ANALYTICS_ACTION_IDS.OpenCreateApiCredentialProfileDialog
            }
          >
            <span className="hidden sm:inline">
              {t("apiCredentialProfiles:grouping.addCredential")}
            </span>
          </Button>
        ) : null}
        <IconButton
          variant="ghost"
          size="sm"
          onClick={() => onCopyBaseUrl(baseUrl)}
          data-testid={
            API_CREDENTIAL_PROFILES_TEST_IDS.endpointCopyBaseUrlButton
          }
          aria-label={t("apiCredentialProfiles:actions.copyBaseUrl")}
          className="shrink-0"
          analyticsAction={PRODUCT_ANALYTICS_ACTION_IDS.CopyBaseUrl}
        >
          <Copy className="h-4 w-4" />
        </IconButton>
      </div>
    </div>
  )
}

/** Narrows configured tag lookups while preserving the existing empty filter. */
function isTagName(value: string | undefined): value is string {
  return Boolean(value)
}

/** Connects endpoint-group profiles to their row actions and display metadata. */
function EndpointProfileList({
  getDisplayName,
  getSelectionProps,
  profiles,
  controller,
  guidedImportEntry,
  targetProfile,
  associatedKeyStateByProfileId,
  associationAvailability,
  onOpenAssociatedKey,
  onConfirmAssociatedKey,
  onUnlinkAssociatedKey,
}: EndpointProfileListProps) {
  return profiles.map((profile) => (
    <ApiCredentialProfileListItem
      key={profile.id}
      profile={profile}
      displayName={getDisplayName(profile)}
      {...getSelectionProps(profile.id)}
      verificationSummary={controller.getProfileVerificationSummary(profile.id)}
      tagNames={(profile.tagIds ?? [])
        .map((id) => controller.tagNameById.get(id))
        .filter(isTagName)}
      visibleKeys={controller.visibleKeys}
      toggleKeyVisibility={controller.toggleKeyVisibility}
      onCopyApiKey={controller.handleCopyApiKey}
      onCopyBundle={controller.handleCopyBundle}
      onOpenModelManagement={controller.handleOpenModelManagement}
      onRefreshTelemetry={controller.handleRefreshTelemetry}
      onExport={controller.handleExport}
      isTelemetryRefreshing={controller.refreshingTelemetryProfileIds.includes(
        profile.id,
      )}
      managedSiteType={controller.managedSiteType}
      managedSiteLabel={controller.managedSiteLabel}
      guidedImportEntryRequest={
        guidedImportEntry?.profileId === profile.id
          ? guidedImportEntry.request
          : undefined
      }
      focusRequest={
        targetProfile?.profileId === profile.id
          ? targetProfile.request
          : undefined
      }
      associatedKeyState={associatedKeyStateByProfileId?.[profile.id]}
      associationAvailability={associationAvailability}
      onOpenAssociatedKey={onOpenAssociatedKey}
      onConfirmAssociatedKey={onConfirmAssociatedKey}
      onUnlinkAssociatedKey={onUnlinkAssociatedKey}
      onVerify={controller.setVerifyingProfile}
      onVerifyCliSupport={controller.setCliVerifyingProfile}
      onEdit={controller.openEditDialog}
      onDelete={controller.handleRequestDelete}
    />
  ))
}

/**
 * Renders API credential profiles with per-item actions wired to the controller.
 */
export function ApiCredentialProfilesList({
  profiles,
  controller,
  variant = API_CREDENTIAL_PROFILES_VIEW_VARIANTS.Options,
  isFiltering = false,
  guidedImportEntry,
  targetProfile,
  associatedKeyStateByProfileId,
  associationAvailability,
  onOpenAssociatedKey,
  onConfirmAssociatedKey,
  onUnlinkAssociatedKey,
}: ApiCredentialProfilesListProps) {
  const { t } = useTranslation(["apiCredentialProfiles", "aiApiVerification"])
  const {
    panelRef,
    groups,
    useViewportCap,
    showEndpointNavigation,
    useSidebar,
    setSelectedBaseUrl,
    selectedGroup,
  } = useApiCredentialEndpointListViewModel({
    profiles,
    variant,
    isFiltering,
    guidedImportEntry,
    targetProfile,
  })
  const handleAddCredential = (baseUrl: string) =>
    controller.openAddDialog({ baseUrl, isGroupBaseUrl: true })

  const {
    selection,
    getDisplayName,
    kiloProfiles,
    openKiloExport,
    closeKiloExport,
    batchItems,
    openBatchExportDialog,
    closeBatchExportDialog,
  } = useCredentialBatchExport(
    controller.profiles,
    isFiltering ? profiles : (selectedGroup?.profiles ?? []),
    t,
  )

  const isPopup = variant === API_CREDENTIAL_PROFILES_VIEW_VARIANTS.Popup
  const dock = selection.selectedEntries.length > 0 && (
    <CredentialSelectionDock
      selection={selection}
      getDisplayName={getDisplayName}
      managedSiteType={controller.managedSiteType}
      managedSiteLabel={controller.managedSiteLabel}
      updateManagedSiteType={controller.updateManagedSiteType}
      onImport={openBatchExportDialog}
      onKilo={openKiloExport}
    />
  )

  const visibleGroups = isFiltering || !selectedGroup ? groups : [selectedGroup]
  const selectionLabel = t("apiCredentialProfiles:grouping.selection", {
    selected: selection.selectedVisibleCount,
    total: selection.filteredEligibleEntries.length,
  })
  return (
    <>
      {kiloProfiles.length > 0 && (
        <KiloCodeBatchProfileExportDialog
          profiles={kiloProfiles}
          getDisplayName={getDisplayName}
          onClose={closeKiloExport}
          isPopup={isPopup}
        />
      )}
      {batchItems.length > 0 && (
        <ManagedSiteTokenBatchExportDialog
          isOpen
          items={batchItems}
          onClose={closeBatchExportDialog}
          isPopup={isPopup}
        />
      )}
      {selectedGroup && (
        <>
          {isFiltering && (
            <label className="flex w-fit items-center gap-2 pb-density-2 text-sm text-muted-foreground">
              <Checkbox
                checked={selection.visibleSelectionChecked}
                onCheckedChange={selection.toggleFilteredSelection}
              />
              {selectionLabel}
            </label>
          )}
          <div
            ref={panelRef}
            className={cn(
              isFiltering
                ? "space-y-density-4"
                : "overflow-hidden rounded-lg border border-border bg-card dark:border-border-subtle dark:bg-surface-deep",
              isFiltering &&
                useViewportCap &&
                "max-h-(--api-credential-list-height) overflow-y-auto overscroll-contain",
              useViewportCap &&
                "[--api-credential-panel-max-height:min(70vh,48rem)]",
              dock
                ? "[--api-credential-list-height:calc(var(--api-credential-panel-max-height)-3rem)]"
                : "[--api-credential-list-height:var(--api-credential-panel-max-height)]",
              useSidebar && "grid grid-cols-[15rem_minmax(0,1fr)]",
            )}
          >
            {showEndpointNavigation && (
              <ApiCredentialEndpointNavigation
                useSidebar={useSidebar}
                profiles={profiles}
                groups={groups}
                getGroupSelection={selection.getGroupSelection}
                selectedBaseUrl={selectedGroup.baseUrl}
                onSelectBaseUrl={setSelectedBaseUrl}
                onAddCredential={handleAddCredential}
              />
            )}

            {visibleGroups.map((group) => (
              <section
                key={group.baseUrl}
                aria-label={t(
                  "apiCredentialProfiles:grouping.selectedEndpoint",
                  {
                    baseUrl: group.baseUrl,
                  },
                )}
                className={cn(
                  isFiltering
                    ? "overflow-hidden rounded-lg border border-border bg-card dark:border-border-subtle dark:bg-surface-deep"
                    : "min-w-0",
                  !isFiltering &&
                    useViewportCap &&
                    "max-h-(--api-credential-list-height) overflow-y-auto overscroll-contain",
                )}
              >
                <EndpointHeader
                  baseUrl={group.baseUrl}
                  credentialCount={group.profiles.length}
                  selection={{
                    ...selection.getGroupSelection(group.profiles),
                    label: isFiltering
                      ? t("apiCredentialProfiles:grouping.selectEntry", {
                          name: group.baseUrl,
                        })
                      : selectionLabel,
                  }}
                  onAddCredential={
                    isFiltering ? undefined : handleAddCredential
                  }
                  onCopyBaseUrl={controller.handleCopyBaseUrl}
                  className={cn(
                    "border-b border-border px-3 sm:px-4 dark:border-border-subtle",
                    isFiltering
                      ? "bg-surface-subtle/70 py-density-2-5 dark:bg-background/50"
                      : "py-density-3",
                  )}
                />
                <CardList className="dark:divide-border-subtle">
                  <EndpointProfileList
                    getDisplayName={getDisplayName}
                    getSelectionProps={selection.getSelectionProps}
                    profiles={group.profiles}
                    controller={controller}
                    guidedImportEntry={guidedImportEntry}
                    targetProfile={targetProfile}
                    associatedKeyStateByProfileId={
                      associatedKeyStateByProfileId
                    }
                    associationAvailability={associationAvailability}
                    onOpenAssociatedKey={onOpenAssociatedKey}
                    onConfirmAssociatedKey={onConfirmAssociatedKey}
                    onUnlinkAssociatedKey={onUnlinkAssociatedKey}
                  />
                </CardList>
              </section>
            ))}
          </div>
        </>
      )}
      {dock}
    </>
  )
}
