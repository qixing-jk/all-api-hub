import { useCallback, useMemo, useState } from "react"

import {
  MODEL_MANAGEMENT_SOURCE_KINDS,
  type ModelManagementItemSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import type { useModelListData } from "~/features/ModelList/catalog/useModelListData"
import type { ModelActionGroups } from "~/features/ModelList/groups/groupContext"
import {
  getModelOfferKey,
  type CalculatedModelItem,
} from "~/features/ModelList/presentation/modelListItems"
import {
  BATCH_VERIFY_SCOPES,
  createBatchVerifyModelItems,
  type BatchVerifyModelItem,
} from "~/features/ModelList/verification/batchVerification"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import type { DisplaySiteData } from "~/types"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"

type ModelListVerificationWorkflowInput = Pick<
  ReturnType<typeof useModelListData>,
  "selectedSource" | "sourceCapabilities"
> & {
  displayedModels: CalculatedModelItem[]
  pricingContexts?: ReturnType<typeof useModelListData>["pricingContexts"]
  pricingData?: ReturnType<typeof useModelListData>["pricingData"]
}

/** Use model support for existing keys and reserve creation constraints for confirmed memberships. */
function resolveKeyGroups(groups?: ModelActionGroups) {
  return Array.isArray(groups)
    ? { creationGroups: groups, compatibleGroups: groups }
    : { creationGroups: undefined, compatibleGroups: groups?.supportedGroups }
}

type ModelKeyTarget = ReturnType<typeof resolveKeyGroups> & {
  account: DisplaySiteData
  modelId: string
}

/** Owns verification dialog transitions and freezes each batch's open-time targets. */
export function useModelListVerificationWorkflow({
  displayedModels,
  pricingContexts,
  pricingData,
  selectedSource,
  sourceCapabilities,
}: ModelListVerificationWorkflowInput) {
  const [verifyContext, setVerifyContext] = useState<
    | (ModelKeyTarget & {
        supportedEndpointTypes?: string[]
        modelsOnly?: true
      })
    | null
  >(null)

  const [verifyCliContext, setVerifyCliContext] = useState<{
    source: ModelManagementItemSource
    modelId: string
    compatibleGroups?: string[]
  } | null>(null)

  const [verifyProfileContext, setVerifyProfileContext] = useState<{
    profile: ApiCredentialProfile
    modelId: string
    supportedEndpointTypes?: string[]
  } | null>(null)

  const [modelKeyContext, setModelKeyContext] = useState<
    | (ModelKeyTarget & {
        returnToVerify?: boolean
      })
    | null
  >(null)

  const [batchVerifyContext, setBatchVerifyContext] = useState<{
    outside?: number
    items: BatchVerifyModelItem[]
  } | null>(null)

  const modelKeyContextWithGroups = useMemo(
    () =>
      modelKeyContext
        ? {
            ...modelKeyContext,
            groupDisplayNames: displayedModels.find(
              (item) =>
                item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT &&
                item.source.account.id === modelKeyContext.account.id &&
                item.model.model_name === modelKeyContext.modelId,
            )?.model.groupDisplayNames,
          }
        : null,
    [modelKeyContext, displayedModels],
  )

  const handleVerifyModel = useCallback(
    (
      source: ModelManagementItemSource,
      modelId: string,
      groups?: ModelActionGroups,
      supportedEndpointTypes?: string[],
    ) => {
      if (source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE) {
        setVerifyProfileContext({
          profile: source.profile,
          modelId,
          supportedEndpointTypes,
        })
        return
      }

      setVerifyContext({
        account: source.account,
        modelsOnly: source.capabilities.modelsOnly,
        modelId,
        ...resolveKeyGroups(groups),
        supportedEndpointTypes,
      })
    },
    [],
  )

  const handleVerifyCliSupport = useCallback(
    (
      source: ModelManagementItemSource,
      modelId: string,
      groups?: ModelActionGroups,
    ) => {
      setVerifyCliContext({
        source,
        modelId,
        compatibleGroups: resolveKeyGroups(groups).compatibleGroups,
      })
    },
    [],
  )

  const handleOpenModelKeyDialog = useCallback(
    (account: DisplaySiteData, modelId: string, groups?: ModelActionGroups) =>
      setModelKeyContext({ account, modelId, ...resolveKeyGroups(groups) }),
    [],
  )

  const handleManageVerifyModelKey = () => {
    if (!verifyContext) return
    setModelKeyContext({ ...verifyContext, returnToVerify: true })
    setVerifyContext(null)
  }

  const handleCloseModelKeyDialog = () => {
    if (modelKeyContext?.returnToVerify) {
      const { returnToVerify: _returnToVerify, ...nextVerifyContext } =
        modelKeyContext
      setVerifyContext(nextVerifyContext)
    }
    setModelKeyContext(null)
  }

  const batchVerifyItems = useMemo(
    () => createBatchVerifyModelItems(displayedModels),
    [displayedModels],
  )

  const handleOpenBatchVerify = (selection?: CalculatedModelItem[]) => {
    if (
      !sourceCapabilities.supportsBatchCredentialVerification ||
      batchVerifyContext
    )
      return
    const items = selection
      ? createBatchVerifyModelItems(selection, BATCH_VERIFY_SCOPES.Selection)
      : batchVerifyItems
    if (!items.length) return
    const visible = selection
      ? new Set(displayedModels.map(getModelOfferKey))
      : null
    setBatchVerifyContext({
      items,
      outside: visible
        ? items.filter((item) => !visible.has(item.key)).length
        : 0,
    })
  }

  const canBatchVerifyModels =
    !!selectedSource &&
    sourceCapabilities.supportsBatchCredentialVerification &&
    batchVerifyItems.length > 0

  const handleOpenFavoriteBatchVerify = (items: BatchVerifyModelItem[]) => {
    if (items.length === 0 || batchVerifyContext) return
    setBatchVerifyContext({ items })
  }

  const handleCloseModelVerification = () => setVerifyContext(null)
  const handleCloseCliVerification = () => setVerifyCliContext(null)
  const handleCloseProfileVerification = () => setVerifyProfileContext(null)
  const handleCloseBatchVerification = () => setBatchVerifyContext(null)
  // The dialog can switch to models hidden by the current search or filters.
  const verificationAccount =
    verifyContext?.account ??
    (verifyCliContext?.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
      ? verifyCliContext.source.account
      : undefined)
  const modelCatalog =
    verificationAccount &&
    getSiteTypeCapabilities(verificationAccount.siteType).account
      ?.verifyCatalogModelsIndividually
      ? ((pricingContexts?.length
          ? pricingContexts.find(
              ({ account }) => account.id === verificationAccount.id,
            )?.pricing
          : pricingData
        )?.data ?? [])
      : undefined
  return {
    modelCatalog,
    verifyContext,
    verifyCliContext,
    verifyProfileContext,
    modelKeyContext: modelKeyContextWithGroups,
    batchVerifyContext,
    handleVerifyModel,
    handleVerifyCliSupport,
    handleOpenModelKeyDialog,
    handleManageVerifyModelKey,
    handleCloseModelKeyDialog,
    handleOpenBatchVerify,
    handleOpenFavoriteBatchVerify,
    canBatchVerifyModels,
    displayedBatchCount: sourceCapabilities.supportsBatchCredentialVerification
      ? batchVerifyItems.length
      : 0,
    handleCloseModelVerification,
    handleCloseCliVerification,
    handleCloseProfileVerification,
    handleCloseBatchVerification,
  }
}
