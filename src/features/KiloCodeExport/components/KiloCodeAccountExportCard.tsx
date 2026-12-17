import type { RefObject } from "react"
import { useTranslation } from "react-i18next"

import {
  Badge,
  Button,
  Card,
  CompactMultiSelect,
  FormField,
  InlineMessage,
  SearchableSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import { SELECT_FETCH_STATUSES } from "~/components/ui/SelectFetchFeedback"
import type { CompactMultiSelectOption } from "~/components/ui/useCompactMultiSelectModel"
import { type KiloCodeAccountExportSelection } from "~/features/KiloCodeExport/kiloCodeAccountExport"
import { KILO_CODE_EXPORT_TEST_IDS } from "~/features/KiloCodeExport/kiloCodeExportTestIds"
import {
  KILO_CODE_ACCOUNT_MODEL_STATUSES,
  type useKiloCodeAccountModelDiscovery,
} from "~/features/KiloCodeExport/useKiloCodeAccountModelDiscovery"
import { cn } from "~/lib/utils"
import { getAccountRuntimeKeyExportId } from "~/services/accounts/keys/accountRuntimeKeys"
import { KILO_CODE_PROVIDER_PROTOCOLS } from "~/services/integrations/kiloCode/kiloCodeExport"
import type { DisplaySiteData } from "~/types"

import type { useKiloCodeTokenInventory } from "../hooks/useKiloCodeTokenInventory"
import {
  canExportToKiloCode,
  getSiteDisplayName,
  getTokenLabel,
  getTokenSelectionKey,
  KILO_CODE_INVENTORY_STATUSES,
  KILO_CODE_PROTOCOL_OPTIONS,
} from "../presentation"

type CardProps = {
  site: DisplaySiteData
  inventory: ReturnType<typeof useKiloCodeTokenInventory>
  modelDiscovery: ReturnType<typeof useKiloCodeAccountModelDiscovery>
  isKiloV7Export: boolean
  accountExportSelections: KiloCodeAccountExportSelection[]
  recovery: {
    retryButtonRefs: RefObject<Map<string, HTMLButtonElement>>
    protocolSelectorRefs: RefObject<Map<string, HTMLButtonElement>>
    modelSelectorRefs: RefObject<Map<string, HTMLButtonElement>>
    handleRetryModels: (selectionId: string) => void
    handleRemoveManualModel: (selectionId: string) => void
    clearDownloadError: () => void
  }
}
/** Render one account inventory and its protocol/model recovery controls. */
export function KiloCodeAccountExportCard({
  site,
  inventory: inventoryState,
  modelDiscovery,
  isKiloV7Export,
  accountExportSelections,
  recovery,
}: CardProps) {
  const { t } = useTranslation(["exportTools", "common", "messages"])
  const {
    getTokenInventory,
    isCreatingToken,
    selectedTokenIdsBySite,
    loadTokensForSite,
    createDefaultTokenForSite,
    setSelectedTokenIdsBySite,
  } = inventoryState
  const {
    getModelInventory,
    selectV7Protocol,
    selectV7ManualModel,
    selectLegacyModel,
  } = modelDiscovery
  const {
    retryButtonRefs,
    protocolSelectorRefs,
    modelSelectorRefs,
    handleRetryModels,
    handleRemoveManualModel,
    clearDownloadError,
  } = recovery
  const v7SelectionById = new Map(
    modelDiscovery.v7Selections.map((selection) => [
      selection.selectionId,
      selection,
    ]),
  )
  const legacySelectionById = new Map(
    modelDiscovery.legacySelections.map((selection) => [
      selection.selectionId,
      selection,
    ]),
  )

  const siteId = site.id
  const siteName = getSiteDisplayName(site)
  const inventory = getTokenInventory(siteId)
  const isLoadingTokens =
    inventory.status === KILO_CODE_INVENTORY_STATUSES.Loading
  const isTokenInventoryIdle =
    inventory.status === KILO_CODE_INVENTORY_STATUSES.Idle
  const isTokenInventoryLoaded =
    inventory.status === KILO_CODE_INVENTORY_STATUSES.Loaded
  const isTokenInventoryError =
    inventory.status === KILO_CODE_INVENTORY_STATUSES.Error
  const isCreating = Boolean(isCreatingToken[siteId])

  const selectedTokenIds = selectedTokenIdsBySite[siteId] ?? []
  const tokenOptions: CompactMultiSelectOption[] = inventory.tokens.map(
    (token) => ({
      value: getAccountRuntimeKeyExportId(token),
      label: getTokenLabel(token, t("common:labels.token")),
      disabled: !canExportToKiloCode(token),
    }),
  )

  const statusBadge = isTokenInventoryError ? (
    <Badge variant="danger" size="sm">
      {t("common:status.error")}
    </Badge>
  ) : isLoadingTokens || isTokenInventoryIdle ? (
    <Badge variant="info" size="sm">
      {t("common:status.loading")}
    </Badge>
  ) : inventory.tokens.length === 0 ? (
    <Badge variant="warning" size="sm">
      {t("exportTools:kiloCode.messages.noTokensTitle")}
    </Badge>
  ) : (
    <Badge variant="success" size="sm">
      {t("common:status.success")}
    </Badge>
  )

  const actionButton = isTokenInventoryError ? (
    <Button
      size="sm"
      type="button"
      variant="secondary"
      onClick={() => loadTokensForSite(siteId)}
      disabled={isCreating}
    >
      {t("common:actions.retry")}
    </Button>
  ) : isTokenInventoryLoaded && inventory.tokens.length === 0 ? (
    <Button
      size="sm"
      type="button"
      variant="secondary"
      onClick={() => createDefaultTokenForSite(siteId)}
      loading={isCreating}
    >
      {isCreating
        ? t("common:status.creating")
        : t("exportTools:kiloCode.actions.createDefaultToken")}
    </Button>
  ) : isTokenInventoryLoaded && inventory.tokens.length > 0 ? (
    <Button
      size="sm"
      type="button"
      variant="ghost"
      onClick={() => loadTokensForSite(siteId)}
      disabled={isCreating}
    >
      {t("common:actions.refresh")}
    </Button>
  ) : null

  return (
    <Card key={siteId} padding="sm" className="space-y-density-2">
      <div className="flex items-center gap-x-2 gap-y-density-2">
        <div className="flex min-w-0 flex-1 items-center gap-x-2 gap-y-density-2">
          <div
            className="truncate text-sm font-medium text-foreground"
            title={siteName}
          >
            {siteName}
          </div>
          <div
            className="truncate text-xs text-muted-foreground dark:text-secondary-foreground"
            title={site.baseUrl}
          >
            {site.baseUrl}
          </div>
          {statusBadge}
          {isTokenInventoryLoaded && inventory.tokens.length > 0 && (
            <Badge
              variant="secondary"
              size="sm"
              title={t("exportTools:kiloCode.labels.selectedTokens")}
            >
              {selectedTokenIds.length}/{inventory.tokens.length}
            </Badge>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-x-2 gap-y-density-2">
          {actionButton}
        </div>
      </div>

      {isTokenInventoryError && (
        <div className="text-sm text-destructive-text">
          {inventory.errorMessage ||
            t("exportTools:kiloCode.messages.loadTokensFailed")}
        </div>
      )}

      {(isTokenInventoryIdle || isLoadingTokens) && (
        <div className="text-sm text-muted-foreground dark:text-secondary-foreground">
          {t("exportTools:kiloCode.messages.loadingTokens")}
        </div>
      )}

      {isTokenInventoryLoaded && inventory.tokens.length === 0 && (
        <div className="text-sm text-muted-foreground dark:text-secondary-foreground">
          {t("exportTools:kiloCode.messages.noTokensDescription")}
        </div>
      )}

      {isTokenInventoryLoaded && inventory.tokens.length > 0 && (
        <div className="space-y-density-3">
          {tokenOptions.every((option) => option.disabled) ? (
            <InlineMessage tone="warning">
              {t("exportTools:kiloCode.messages.noExportableTokens")}
            </InlineMessage>
          ) : selectedTokenIdsBySite[siteId] === null ? (
            <InlineMessage tone="info">
              {t("exportTools:kiloCode.messages.selectionUnavailable")}
            </InlineMessage>
          ) : null}
          <FormField label={t("common:labels.apiKey")}>
            <CompactMultiSelect
              options={tokenOptions}
              selected={selectedTokenIds}
              onChange={(values) => {
                setSelectedTokenIdsBySite((prev) => ({
                  ...prev,
                  [siteId]: values,
                }))
              }}
              size="default"
              placeholder={t("exportTools:kiloCode.placeholders.selectTokens")}
              clearable
            />
          </FormField>

          {selectedTokenIds.length > 0 && (
            <FormField
              label={
                isKiloV7Export
                  ? undefined
                  : t("exportTools:kiloCode.labels.legacyModelId")
              }
              description={
                isKiloV7Export
                  ? undefined
                  : t("exportTools:kiloCode.descriptions.modelId")
              }
            >
              <div className="space-y-density-2">
                {inventory.tokens
                  .filter((token) =>
                    selectedTokenIds.includes(
                      getAccountRuntimeKeyExportId(token),
                    ),
                  )
                  .map((token) => {
                    const selectionId = getTokenSelectionKey(
                      siteId,
                      getAccountRuntimeKeyExportId(token),
                    )
                    const selection = accountExportSelections.find(
                      (candidate) => candidate.selectionId === selectionId,
                    )
                    if (!selection) return null

                    const modelInventory = getModelInventory(selectionId)
                    const isModelInventoryIdle =
                      modelInventory.status ===
                      KILO_CODE_ACCOUNT_MODEL_STATUSES.Idle
                    const isModelInventoryLoading =
                      modelInventory.status ===
                      KILO_CODE_ACCOUNT_MODEL_STATUSES.Loading
                    const isModelInventoryLoaded =
                      modelInventory.status ===
                      KILO_CODE_ACCOUNT_MODEL_STATUSES.Loaded
                    const isModelInventoryError =
                      modelInventory.status ===
                      KILO_CODE_ACCOUNT_MODEL_STATUSES.Error
                    const showRetry =
                      isModelInventoryError ||
                      (isModelInventoryLoaded &&
                        modelInventory.modelIds.length === 0)
                    const showV7ManualRecovery =
                      showRetry && modelInventory.modelIds.length === 0
                    const showRecoveryGrid =
                      isKiloV7Export && showV7ManualRecovery
                    const modelOptions = modelInventory.modelIds.map((id) => ({
                      value: id,
                      label: id,
                    }))
                    const manualModelId =
                      v7SelectionById.get(selectionId)?.manualModelId ?? ""
                    const selectedModelId = isKiloV7Export
                      ? manualModelId
                      : (legacySelectionById.get(selectionId)?.legacyModelId ??
                        "")

                    const statusBadge = isModelInventoryError ? (
                      <Badge variant="danger" size="sm">
                        {t("common:status.error")}
                      </Badge>
                    ) : isModelInventoryLoading || isModelInventoryIdle ? (
                      <Badge variant="info" size="sm">
                        {t("common:status.loading")}
                      </Badge>
                    ) : modelInventory.modelIds.length === 0 ? (
                      <Badge variant="warning" size="sm">
                        {t("exportTools:kiloCode.messages.noModelsTitle")}
                      </Badge>
                    ) : (
                      <Badge variant="success" size="sm">
                        {t("common:status.success")}
                      </Badge>
                    )

                    return (
                      <div
                        key={selectionId}
                        role="group"
                        aria-label={selection.providerName}
                        className="space-y-density-2"
                      >
                        <div
                          className={cn(
                            "flex flex-col gap-x-2 gap-y-density-2 sm:items-center",
                            showRecoveryGrid
                              ? "sm:grid sm:grid-cols-2"
                              : "sm:flex-row",
                          )}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-x-2 gap-y-density-2">
                            <div
                              className="truncate text-sm font-medium text-foreground"
                              title={getTokenLabel(
                                token,
                                t("common:labels.token"),
                              )}
                            >
                              {getTokenLabel(token, t("common:labels.token"))}
                            </div>
                            {statusBadge}
                            {isModelInventoryLoaded && (
                              <Badge variant="secondary" size="sm">
                                {modelInventory.modelIds.length}
                              </Badge>
                            )}
                          </div>
                          <div
                            className={cn(
                              "flex w-full min-w-0 flex-col items-stretch gap-x-2 gap-y-density-2",
                              showRecoveryGrid
                                ? "sm:contents"
                                : "sm:w-auto sm:shrink-0 sm:flex-row sm:items-center",
                            )}
                          >
                            {showRetry && (
                              <Button
                                ref={(element) => {
                                  if (element) {
                                    retryButtonRefs.current.set(
                                      selectionId,
                                      element,
                                    )
                                  } else {
                                    retryButtonRefs.current.delete(selectionId)
                                  }
                                }}
                                size="sm"
                                type="button"
                                variant="secondary"
                                className="sm:justify-self-end"
                                onClick={() => handleRetryModels(selectionId)}
                              >
                                {t("exportTools:kiloCode.actions.retryModels")}
                              </Button>
                            )}
                            {isKiloV7Export && (
                              <FormField
                                className={cn(
                                  "w-full min-w-0",
                                  !showRecoveryGrid && "sm:w-[220px]",
                                )}
                                label={t(
                                  "exportTools:kiloCode.labels.providerProtocol",
                                )}
                              >
                                <Select
                                  value={
                                    v7SelectionById.get(selectionId)
                                      ?.protocol ??
                                    KILO_CODE_PROVIDER_PROTOCOLS.OpenAICompatible
                                  }
                                  onValueChange={(value) => {
                                    const option =
                                      KILO_CODE_PROTOCOL_OPTIONS.find(
                                        (candidate) =>
                                          candidate.value === value,
                                      )
                                    if (!option) return
                                    selectV7Protocol(selectionId, option.value)
                                    clearDownloadError()
                                  }}
                                >
                                  <SelectTrigger
                                    ref={(element) => {
                                      if (element) {
                                        protocolSelectorRefs.current.set(
                                          selectionId,
                                          element,
                                        )
                                      } else {
                                        protocolSelectorRefs.current.delete(
                                          selectionId,
                                        )
                                      }
                                    }}
                                    aria-label={`${selection.providerName} ${t(
                                      "exportTools:kiloCode.labels.providerProtocol",
                                    )}`}
                                  >
                                    <SelectValue
                                      placeholder={t(
                                        "exportTools:kiloCode.labels.providerProtocol",
                                      )}
                                    />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {KILO_CODE_PROTOCOL_OPTIONS.map(
                                      (option) => (
                                        <SelectItem
                                          key={option.value}
                                          value={option.value}
                                        >
                                          {t(option.label)}
                                        </SelectItem>
                                      ),
                                    )}
                                  </SelectContent>
                                </Select>
                              </FormField>
                            )}
                            {(!isKiloV7Export || showV7ManualRecovery) && (
                              <FormField
                                className={cn(
                                  "w-full min-w-0",
                                  !showRecoveryGrid && "sm:w-[280px]",
                                )}
                                label={
                                  isKiloV7Export
                                    ? t("exportTools:kiloCode.labels.modelId")
                                    : undefined
                                }
                              >
                                <SearchableSelect
                                  ref={(element) => {
                                    if (element) {
                                      modelSelectorRefs.current.set(
                                        selectionId,
                                        element,
                                      )
                                    } else {
                                      modelSelectorRefs.current.delete(
                                        selectionId,
                                      )
                                    }
                                  }}
                                  aria-label={`${selection.providerName} ${t(
                                    isKiloV7Export
                                      ? "exportTools:kiloCode.labels.modelId"
                                      : "exportTools:kiloCode.labels.legacyModelId",
                                  )}`}
                                  value={selectedModelId}
                                  onChange={(value) => {
                                    if (isKiloV7Export) {
                                      selectV7ManualModel(selectionId, value)
                                    } else {
                                      selectLegacyModel(selectionId, value)
                                    }
                                    clearDownloadError()
                                  }}
                                  placeholder={t(
                                    "exportTools:kiloCode.placeholders.modelId",
                                  )}
                                  loading={
                                    isModelInventoryLoading ||
                                    isModelInventoryIdle
                                  }
                                  fetchResult={
                                    isModelInventoryError
                                      ? { status: SELECT_FETCH_STATUSES.Error }
                                      : isModelInventoryLoaded
                                        ? {
                                            status:
                                              SELECT_FETCH_STATUSES.Success,
                                            count:
                                              modelInventory.modelIds.length,
                                          }
                                        : null
                                  }
                                  options={modelOptions}
                                  onRetryFetch={() =>
                                    handleRetryModels(selectionId)
                                  }
                                  allowCustomValue
                                />
                              </FormField>
                            )}
                          </div>
                        </div>

                        {showRecoveryGrid && (
                          <div className="text-sm text-muted-foreground dark:text-secondary-foreground">
                            {t(
                              "exportTools:kiloCode.messages.v7ProviderModelsRequired",
                            )}
                          </div>
                        )}

                        {isKiloV7Export && manualModelId.trim() && (
                          <div className="flex min-w-0 items-center justify-between gap-x-3 gap-y-density-3 rounded-md border border-border px-3 py-density-2 text-sm">
                            <span className="min-w-0 flex-1 break-all">
                              {manualModelId}
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              data-testid={
                                KILO_CODE_EXPORT_TEST_IDS.removeManualModel
                              }
                              onClick={() =>
                                handleRemoveManualModel(selectionId)
                              }
                            >
                              {t(
                                "exportTools:kiloCode.actions.removeManualModel",
                              )}
                            </Button>
                          </div>
                        )}
                      </div>
                    )
                  })}
              </div>
            </FormField>
          )}
        </div>
      )}
    </Card>
  )
}
