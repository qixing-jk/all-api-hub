import { KeyRound, Plus } from "lucide-react"
import { useEffect, useId, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  ActionGroup,
  Alert,
  Button,
  EmptyState,
  Modal,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  WorkflowTransitionButton,
} from "~/components/ui"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import { useApiCredentialProfileLinks } from "~/features/ApiCredentialProfiles/associations/useApiCredentialProfileLinks"
import { useApiCredentialProfiles } from "~/features/ApiCredentialProfiles/workspace/useApiCredentialProfiles"
import { getCredentialProfileForLocator } from "~/features/KeyManagement/associations/credentialAssociations"
import {
  distinctModelOptions,
  resolveGroupDisplayName,
  visibleOptionLabel,
} from "~/features/ModelList/groups/groupLabels"
import {
  MODEL_KEY_CREATE_RESULTS as createResults,
  useModelKeyDialog,
  type ModelKeyDialogCreateResult,
} from "~/features/ModelList/keySelection/hooks/useModelKeyDialog"
import { modelGroupNotice } from "~/features/ModelList/keySelection/modelGroupNotice"
import { modelKeyName } from "~/features/ModelList/keySelection/modelKeyName"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import AddTokenDialog from "~/features/TokenProvisioning/creation/AddTokenDialog"
import { buildOneTimeApiKeyProfileSaveAction } from "~/features/TokenProvisioning/secretDelivery/apiCredentialProfileSaveAction"
import { OneTimeSecretDialog } from "~/features/TokenProvisioning/secretDelivery/OneTimeSecretDialog"
import type { AccountKeyCreationResult } from "~/services/accounts/keys/accountKeyCreation"
import { getPreferredAccountKeyGroup } from "~/services/accounts/keys/accountKeyNames"
import {
  getAccountRuntimeKeyLocator,
  hasUsableAccountRuntimeKeySecret,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { isQulinkSiteType } from "~/services/accountSiteDefinitions/deployments"
import { INVENTORY_SECRET_AVAILABILITIES } from "~/services/apiAdapters/contracts/inventorySecret"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { hasAssociatedProfileKeyMismatch } from "~/services/apiCredentialProfiles/accountImport/accountRuntimeKeyEvidence"
import { normalizeGroupNames } from "~/services/modelCatalog/groupFacts"
import { DEFAULT_MODEL_GROUP } from "~/services/models/constants"
import { startProductAnalyticsAction } from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import type { DisplaySiteData } from "~/types"
import { createLogger } from "~/utils/core/logger"
import { openKeysPage } from "~/utils/navigation"

const optionsEntrypoint = PRODUCT_ANALYTICS_ENTRYPOINTS.Options
const keyDialogSurface = PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListKeyDialog
const logger = createLogger("ModelKeyDialog")

const analyticsResultByCreateResult: Record<
  ModelKeyDialogCreateResult,
  (typeof PRODUCT_ANALYTICS_RESULTS)[keyof typeof PRODUCT_ANALYTICS_RESULTS]
> = {
  [createResults.Success]: PRODUCT_ANALYTICS_RESULTS.Success,
  [createResults.Failure]: PRODUCT_ANALYTICS_RESULTS.Failure,
  [createResults.Skipped]: PRODUCT_ANALYTICS_RESULTS.Skipped,
  [createResults.InputRequired]: PRODUCT_ANALYTICS_RESULTS.Skipped,
}

/** Key names and aliases can both contain separators. Reserve the complete unaliased options. */
function buildKeyOptions(
  groups: readonly string[],
  keys: readonly AccountRuntimeKey[],
  displayNames?: Readonly<Record<string, string>>,
) {
  /** Preserve the provider's ID alongside any distinct display name. */
  function formatGroup(id: string) {
    const alias = resolveGroupDisplayName(id, displayNames)
    return alias === id ? id : `${alias} (${id})`
  }
  const options = keys.length
    ? keys.map((key) => {
        const { id, label, modelAccess } = key
        const ids = modelAccess.groups
        return {
          value: id,
          identity:
            "resourceRef" in key ? key.resourceRef.resourceId : key.service,
          plain: ids?.length ? `${label} · ${ids.join(", ")}` : label,
          named: ids?.length
            ? `${label} · ${ids.map(formatGroup).join(", ")}`
            : label,
        }
      })
    : groups.map((id, index) => ({
        value: id,
        plain: id,
        named: formatGroup(id),
        identity: index + 1,
      }))

  const reserved = new Set(
    options.map(({ plain }) => visibleOptionLabel(plain)),
  )
  const candidates = options.map(({ plain, named, value, identity }) => {
    const visible = visibleOptionLabel(named)
    const label = reserved.has(visible) ? plain : named
    reserved.add(visible)
    return { value, label, collisionLabel: `#${identity} · ${named}` }
  })
  return distinctModelOptions(candidates)
}

/**
 * Builds the group choices available to the model-compatible key creation flow.
 */
function buildCreateGroupOptions(modelEnableGroups?: readonly string[]) {
  if (modelEnableGroups === undefined) {
    return [DEFAULT_MODEL_GROUP]
  }

  return normalizeGroupNames(modelEnableGroups)
}

/**
 * Resolves the group used when the custom create flow opens its default-key form.
 */
function resolveCustomCreateGroup(
  selectedGroup: string,
  groupOptions: readonly string[],
) {
  const normalizedSelectedGroup = selectedGroup.trim()
  return normalizedSelectedGroup || getPreferredAccountKeyGroup(groupOptions)
}

/**
 * Modal used by the Model List to help users select or create a key compatible with a specific model.
 */
interface ModelKeyDialogProps {
  isOpen: boolean
  onClose: () => void
  account: DisplaySiteData
  modelId: string
  modelEnableGroups?: string[]
  /** Model support can constrain existing keys independently of account membership. */
  compatibleGroups?: string[]
  groupDisplayNames?: Readonly<Record<string, string>>
}

/**
 * Model key compatibility dialog for a specific { account, modelId } scope.
 */
export default function ModelKeyDialog(props: ModelKeyDialogProps) {
  const {
    isOpen,
    onClose,
    account,
    modelId,
    modelEnableGroups,
    groupDisplayNames,
  } = props
  const { t } = useTranslation([
    "modelList",
    "common",
    "keyManagement",
    "apiCredentialProfiles",
  ])
  const { profiles, isLoading: profilesLoading } = useApiCredentialProfiles()
  const {
    links,
    isLoading: linksLoading,
    error: linksError,
  } = useApiCredentialProfileLinks()
  const [isAddTokenDialogOpen, setIsAddTokenDialogOpen] = useState(false)
  const [lateCreation, setLateCreation] =
    useState<AccountKeyCreationResult | null>(null)
  const [createGroup, setCreateGroup] = useState("")
  const createGroupSelectId = `model-key-dialog-create-group-${useId()}`
  const compatibleKeySelectId = `model-key-dialog-compatible-key-${useId()}`

  const createGroupOptions = useMemo(
    () => buildCreateGroupOptions(modelEnableGroups),
    [modelEnableGroups],
  )
  const hasStrictEmptyGroupScope =
    modelEnableGroups !== undefined && createGroupOptions.length === 0

  const requiresCreateGroupSelection = createGroupOptions.length > 1
  const keyResources = getSiteTypeCapabilities(account.siteType).account
    ?.keyResourceManagement
  useEffect(() => {
    if (!isOpen || hasStrictEmptyGroupScope) {
      setCreateGroup("")
      setIsAddTokenDialogOpen(false)
      return
    }

    setCreateGroup((prev) => {
      const [onlyGroup] = createGroupOptions
      if (prev && createGroupOptions.includes(prev)) {
        return prev
      }

      if (onlyGroup !== undefined && createGroupOptions.length === 1) {
        return onlyGroup
      }

      return ""
    })
  }, [createGroupOptions, hasStrictEmptyGroupScope, isOpen])

  const {
    modelSupportedGroups,
    compatibleRuntimeKeys,
    hasUnreadableMatch,
    isLoading,
    error,
    selectedRuntimeKeyId,
    selectedRuntimeKey,
    setSelectedRuntimeKeyId,
    canCreateToken,
    ineligibleDescription,
    isCreating,
    createNotice,
    createdWithoutSecret,
    oneTimeSecret: currentOneTimeSecret,
    fetchRuntimeKeys,
    copySelectedKey,
    createDefaultKey,
    refreshRuntimeKeysAfterCreate,
    clearOneTimeSecret,
  } = useModelKeyDialog({
    isOpen,
    account,
    modelId,
    modelEnableGroups,
    compatibleGroups: props.compatibleGroups,
    onLateCreated: setLateCreation,
  })
  // Only adapters that check the effective group can promise this recovery path.
  const suggestedGroups = keyResources?.checksModelGroups
    ? modelSupportedGroups
    : undefined
  const createGroupHint = suggestedGroups
    ? t("modelList:keyDialog.groupRecovery")
    : modelSupportedGroups
      ? t("modelList:availability.unknownHint")
      : requiresCreateGroupSelection
        ? t("modelList:keyDialog.createGroupHint")
        : modelEnableGroups && isQulinkSiteType(account.siteType)
          ? t("modelList:keyDialog.selectedRouteHint")
          : t("modelList:keyDialog.createGroupAutoSelectedHint")

  const keyOptions = useMemo(
    () =>
      buildKeyOptions(
        suggestedGroups ?? createGroupOptions,
        compatibleRuntimeKeys,
        groupDisplayNames,
      ),
    [
      suggestedGroups,
      createGroupOptions,
      compatibleRuntimeKeys,
      groupDisplayNames,
    ],
  )
  const groupLabels =
    compatibleRuntimeKeys.length === 0
      ? keyOptions.map((option) => option.label).join(", ")
      : ""
  const optionList = (
    <SelectContent>
      {keyOptions.map(({ value, label }) => (
        <SelectItem key={value} value={value}>
          {label}
        </SelectItem>
      ))}
    </SelectContent>
  )
  const oneTimeSecret = lateCreation?.createdSecret ?? currentOneTimeSecret
  const oneTimeKeySaveAction = oneTimeSecret
    ? buildOneTimeApiKeyProfileSaveAction({
        result: oneTimeSecret,
        t,
        logger,
        source: "ModelKeyDialog",
      })
    : undefined

  const requiresExplicitSelection = compatibleRuntimeKeys.length > 1

  const needsSavedSecret =
    selectedRuntimeKey &&
    !hasUsableAccountRuntimeKeySecret(selectedRuntimeKey) &&
    keyResources?.inventorySecretAvailability ===
      INVENTORY_SECRET_AVAILABILITIES.CreateResponseOnly
  const checkingSavedSecret = profilesLoading || linksLoading
  const linkedProfile =
    needsSavedSecret && !checkingSavedSecret && !linksError
      ? getCredentialProfileForLocator(
          links,
          profiles,
          getAccountRuntimeKeyLocator(selectedRuntimeKey),
        )
      : undefined
  const mismatchedSavedSecret =
    selectedRuntimeKey &&
    hasAssociatedProfileKeyMismatch(
      getAccountRuntimeKeyLocator(selectedRuntimeKey),
      selectedRuntimeKey,
      linkedProfile?.apiKey,
    )
  const missingSavedSecret =
    needsSavedSecret && (mismatchedSavedSecret || !linkedProfile?.apiKey.trim())
  const canCopy = Boolean(selectedRuntimeKey && !missingSavedSecret)

  const handleOpenAddTokenDialog = () => {
    if (hasStrictEmptyGroupScope) return
    setIsAddTokenDialogOpen(true)
  }
  const handleCloseAddTokenDialog = () => setIsAddTokenDialogOpen(false)
  const handleTokenCreated = async (createdToken: AccountKeyCreationResult) => {
    await refreshRuntimeKeysAfterCreate(createdToken)
  }
  const handleOpenKeysPage = () => {
    void openKeysPage(account.id)
  }
  const customCreateGroup = resolveCustomCreateGroup(
    createGroup,
    createGroupOptions,
  )
  const handleRetryFetchRuntimeKeys = async () => {
    const tracker = startProductAnalyticsAction({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RefreshModelKeyCandidates,
      surfaceId: keyDialogSurface,
      entrypoint: optionsEntrypoint,
    })
    const isLoaded = await fetchRuntimeKeys()
    if (isLoaded) {
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success)
      return
    }

    tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
      errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
    })
  }
  const handleCreateCompatibleKey = async (group: string) => {
    if (hasStrictEmptyGroupScope) return

    const tracker = startProductAnalyticsAction({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.CreateCompatibleModelKey,
      surfaceId: keyDialogSurface,
      entrypoint: optionsEntrypoint,
    })
    const result = await createDefaultKey(group)
    if (result === createResults.InputRequired) handleOpenAddTokenDialog()

    if (result === createResults.Failure) {
      tracker.complete(analyticsResultByCreateResult[result], {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      })
      return
    }

    tracker.complete(analyticsResultByCreateResult[result])
  }

  const header = (
    <div className="min-w-0 pr-10">
      <h2 className="truncate text-base font-semibold text-foreground sm:text-lg">
        {t("modelList:keyDialog.title")}
      </h2>
      <p className="mt-density-1 truncate text-sm text-muted-foreground">
        {t("modelList:keyDialog.subtitle", {
          accountName: account.name,
          modelId,
        })}
      </p>
      <WorkflowTransitionButton
        onClick={handleOpenKeysPage}
        variant="link"
        className="mt-density-1 h-auto min-h-0 px-0 py-0 text-sm"
        data-testid={MODEL_LIST_TEST_IDS.openKeyManagementButton}
        analyticsAction={{
          featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
          actionId:
            PRODUCT_ANALYTICS_ACTION_IDS.OpenAccountKeyManagementFromModel,
          surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListKeyDialog,
          entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
        }}
      >
        {t("modelList:keyDialog.openKeyManagement", {
          accountName: account.name,
        })}
      </WorkflowTransitionButton>
    </div>
  )

  const renderContent = () => {
    if (isLoading) {
      return (
        <div className="flex flex-col items-center justify-center py-density-10">
          <Spinner size="lg" aria-label={t("common:status.loading")} />
          <p className="mt-density-3 text-sm text-muted-foreground dark:text-secondary-foreground">
            {t("modelList:keyDialog.loading")}
          </p>
        </div>
      )
    }

    if (error) {
      return (
        <ProductAnalyticsScope
          entrypoint={optionsEntrypoint}
          featureId={PRODUCT_ANALYTICS_FEATURE_IDS.ModelList}
          surfaceId={keyDialogSurface}
        >
          <Alert
            variant="destructive"
            title={t("modelList:keyDialog.getFailed")}
          >
            <p className="text-sm">{error}</p>
            <div className="mt-density-3">
              <Button
                onClick={() => {
                  void handleRetryFetchRuntimeKeys()
                }}
                variant="outline"
                size="sm"
              >
                {t("common:actions.retry")}
              </Button>
            </div>
          </Alert>
        </ProductAnalyticsScope>
      )
    }

    return (
      <ProductAnalyticsScope
        entrypoint={optionsEntrypoint}
        featureId={PRODUCT_ANALYTICS_FEATURE_IDS.ModelList}
        surfaceId={keyDialogSurface}
      >
        <div className="space-y-density-4">
          {!hasStrictEmptyGroupScope &&
          !canCreateToken &&
          ineligibleDescription ? (
            <Alert
              variant="default"
              title={t("modelList:keyDialog.createDisabledTitle")}
              description={ineligibleDescription}
            />
          ) : null}

          {createNotice ? (
            <Alert
              {...createNotice}
              role={createNotice.variant === "info" ? "status" : "alert"}
            />
          ) : null}

          {compatibleRuntimeKeys.length === 0 ? (
            createdWithoutSecret ? null : hasStrictEmptyGroupScope ? (
              <Alert
                variant="default"
                title={t("modelList:keyDialog.createDisabledTitle")}
                description={t("modelList:noUsableGroupsForModel")}
              />
            ) : (
              <div className="space-y-density-4">
                <EmptyState
                  icon={<KeyRound className="h-12 w-12" />}
                  title={
                    hasUnreadableMatch
                      ? t("modelList:keyDialog.unreadableTitle")
                      : t("modelList:keyDialog.noCompatibleTitle", { modelId })
                  }
                  description={
                    hasUnreadableMatch
                      ? t("modelList:keyDialog.secretUnavailable")
                      : t("modelList:keyDialog.noCompatibleDescription")
                  }
                />

                <div className="space-y-density-3">
                  <div>
                    {suggestedGroups ? (
                      <dl className="space-y-1 text-sm">
                        <dt className="text-xs font-medium text-muted-foreground">
                          {t("modelList:candidateGroups")}
                        </dt>
                        <dd className="font-medium wrap-anywhere text-secondary-foreground">
                          {groupLabels}
                        </dd>
                      </dl>
                    ) : (
                      <>
                        <label
                          htmlFor={createGroupSelectId}
                          className="text-sm font-medium text-secondary-foreground"
                        >
                          {t("modelList:keyDialog.createGroupLabel")}
                        </label>
                        <div className="mt-density-2">
                          {requiresCreateGroupSelection ? (
                            <Select
                              value={createGroup}
                              onValueChange={setCreateGroup}
                              disabled={!canCreateToken}
                            >
                              <SelectTrigger
                                id={createGroupSelectId}
                                aria-label={t(
                                  "modelList:keyDialog.createGroupLabel",
                                )}
                              >
                                <SelectValue
                                  placeholder={t(
                                    "modelList:keyDialog.createGroupPlaceholder",
                                  )}
                                />
                              </SelectTrigger>
                              {optionList}
                            </Select>
                          ) : (
                            <div
                              id={createGroupSelectId}
                              className="flex min-h-(--density-control) items-center rounded-md border border-border bg-surface-subtle px-3 text-sm font-medium text-secondary-foreground dark:bg-card dark:text-foreground"
                            >
                              {groupLabels}
                            </div>
                          )}
                        </div>
                      </>
                    )}
                    <p className="mt-density-2 text-sm text-muted-foreground">
                      {createGroupHint}
                    </p>
                  </div>

                  <ActionGroup className="items-stretch justify-start">
                    <Button
                      onClick={() => {
                        const [defaultGroup] = createGroupOptions
                        void handleCreateCompatibleKey(
                          createGroup || defaultGroup || "",
                        )
                      }}
                      disabled={
                        !canCreateToken ||
                        (requiresCreateGroupSelection && !createGroup)
                      }
                      loading={isCreating}
                      variant="default"
                      leftIcon={<Plus className="h-4 w-4" />}
                    >
                      {isCreating
                        ? t("common:status.creating")
                        : t("modelList:keyDialog.createKey")}
                    </Button>

                    <Button
                      onClick={handleOpenAddTokenDialog}
                      variant="secondary"
                      disabled={
                        !canCreateToken ||
                        (isCreating && Boolean(keyResources?.checksModelGroups))
                      }
                      data-testid={MODEL_LIST_TEST_IDS.createCustomKeyButton}
                      analyticsAction={
                        PRODUCT_ANALYTICS_ACTION_IDS.CreateCustomModelKey
                      }
                    >
                      {t("modelList:keyDialog.createCustomKey")}
                    </Button>
                  </ActionGroup>
                </div>
              </div>
            )
          ) : (
            <div className="space-y-density-4">
              <div>
                <label
                  htmlFor={compatibleKeySelectId}
                  className="text-sm font-medium text-secondary-foreground"
                >
                  {t("modelList:keyDialog.selectLabel")}
                </label>
                <div className="mt-density-2">
                  <Select
                    value={
                      selectedRuntimeKeyId === null ? "" : selectedRuntimeKeyId
                    }
                    onValueChange={(value) => setSelectedRuntimeKeyId(value)}
                    disabled={compatibleRuntimeKeys.length === 1}
                  >
                    <SelectTrigger
                      id={compatibleKeySelectId}
                      aria-label={t("modelList:keyDialog.selectLabel")}
                    >
                      <SelectValue
                        placeholder={t("modelList:keyDialog.selectPlaceholder")}
                      />
                    </SelectTrigger>
                    {optionList}
                  </Select>
                </div>
                {requiresExplicitSelection && selectedRuntimeKeyId === null ? (
                  <p className="mt-density-2 text-sm text-muted-foreground">
                    {t("modelList:keyDialog.selectHint")}
                  </p>
                ) : null}
              </div>

              {missingSavedSecret && !checkingSavedSecret && (
                <Alert
                  variant={mismatchedSavedSecret ? "warning" : "default"}
                  description={
                    mismatchedSavedSecret
                      ? t("apiCredentialProfiles:association.needsConfirmation")
                      : t("keyManagement:keyDetails.createResponseOnlySecret")
                  }
                />
              )}
              <ActionGroup className="items-stretch justify-start">
                <Button
                  onClick={copySelectedKey}
                  disabled={!canCopy}
                  variant="default"
                  analyticsAction={
                    PRODUCT_ANALYTICS_ACTION_IDS.CopySelectedModelKey
                  }
                >
                  {t("common:actions.copyKey")}
                </Button>
                <Button
                  onClick={handleOpenAddTokenDialog}
                  variant="secondary"
                  disabled={!canCreateToken || hasStrictEmptyGroupScope}
                  data-testid={MODEL_LIST_TEST_IDS.createCustomKeyButton}
                  analyticsAction={
                    PRODUCT_ANALYTICS_ACTION_IDS.CreateCustomModelKey
                  }
                >
                  {t("modelList:keyDialog.createAnotherKey")}
                </Button>
              </ActionGroup>
            </div>
          )}
        </div>
      </ProductAnalyticsScope>
    )
  }

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        size="md"
        header={header}
        panelTestId={MODEL_LIST_TEST_IDS.modelKeyDialog}
      >
        {renderContent()}
      </Modal>
      <AddTokenDialog
        isOpen={isAddTokenDialogOpen && !hasStrictEmptyGroupScope}
        onClose={handleCloseAddTokenDialog}
        availableAccounts={[account]}
        preSelectedAccountId={account.id}
        prefillNotice={(editor) => modelGroupNotice(t, modelId, editor)}
        createPrefill={{
          modelId: "",
          defaultName: modelKeyName(account.siteType, customCreateGroup),
          group: customCreateGroup,
          modelSupportedGroups: suggestedGroups,
          allowedGroups:
            modelEnableGroups === undefined ? undefined : createGroupOptions,
        }}
        onSuccess={handleTokenCreated}
        showOneTimeKeyDialog={false}
      />
      <OneTimeSecretDialog
        isOpen={!!oneTimeSecret}
        result={oneTimeSecret}
        onClose={() => {
          setLateCreation(null)
          clearOneTimeSecret()
        }}
        saveAction={oneTimeKeySaveAction}
      />
    </>
  )
}
