import { useCallback, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  MODEL_KEY_ACTIONS,
  selectRuntimeKeysForModelAction,
  sortAccountRuntimeKeysActiveFirst,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { fetchDisplayAccountRuntimeKeys } from "~/services/accounts/utils/apiServiceRequest"
import { pickDefaultVerificationModelId } from "~/services/verification/aiApiVerification"
import { toSanitizedErrorSummary } from "~/services/verification/aiApiVerification/utils"
import { createLogger } from "~/utils/core/logger"

import { filterVerificationRedactions as filterRedactions } from "../verificationDialogUtils"
import type { VerifyApiDialogProps } from "./types"

const logger = createLogger("VerifyApiDialog")

/** Own runtime-key loading, selection and model compatibility for account verification. */
export function useAccountVerificationRuntimeKeys({
  account,
  requestedModelId,
  modelEnableGroups,
  captureContext,
}: {
  account: VerifyApiDialogProps["account"]
  requestedModelId: string
  modelEnableGroups: VerifyApiDialogProps["modelEnableGroups"]
  captureContext: () => () => boolean
}) {
  const { t } = useTranslation(["aiApiVerification", "modelList"])
  const [isLoadingRuntimeKeys, setIsLoadingRuntimeKeys] = useState(false)
  const [runtimeKeysLoadFailed, setRuntimeKeysLoadFailed] = useState(false)
  const [accountRuntimeKeys, setAccountRuntimeKeys] = useState<
    AccountRuntimeKey[]
  >([])
  const [selectedRuntimeKeyId, setSelectedRuntimeKeyId] = useState<string>("")
  const selectedRuntimeKey = accountRuntimeKeys.find(
    (runtimeKey) => runtimeKey.id === selectedRuntimeKeyId,
  )

  const hasModelContext = requestedModelId.length > 0
  const selectKeys = useCallback(
    (keys: AccountRuntimeKey[]) =>
      selectRuntimeKeysForModelAction(
        keys,
        hasModelContext
          ? { id: requestedModelId, enableGroups: modelEnableGroups }
          : null,
        MODEL_KEY_ACTIONS.Verify,
      ),
    [hasModelContext, requestedModelId, modelEnableGroups],
  )
  const { compatibleRuntimeKeys, hasUnreadableMatch } = useMemo(
    () => selectKeys(accountRuntimeKeys),
    [accountRuntimeKeys, selectKeys],
  )
  const compatibleRuntimeKeyIds = useMemo(
    () => new Set(compatibleRuntimeKeys.map((runtimeKey) => runtimeKey.id)),
    [compatibleRuntimeKeys],
  )
  const hasLoadedRuntimeKeys =
    !isLoadingRuntimeKeys && accountRuntimeKeys.length > 0
  const hasNoCompatibleRuntimeKey =
    hasModelContext &&
    hasLoadedRuntimeKeys &&
    compatibleRuntimeKeys.length === 0
  const selectedRuntimeKeyIsCompatible =
    !selectedRuntimeKey || compatibleRuntimeKeyIds.has(selectedRuntimeKey.id)
  const hasIncompatibleSelectedRuntimeKey =
    hasModelContext &&
    selectedRuntimeKey !== undefined &&
    !selectedRuntimeKeyIsCompatible
  const runtimeKeyCompatibilityHint =
    hasLoadedRuntimeKeys && hasUnreadableMatch
      ? hasModelContext
        ? t("modelList:keyDialog.secretUnavailable")
        : t("verifyDialog.unreadableKeyHint")
      : hasNoCompatibleRuntimeKey
        ? t("verifyDialog.noCompatibleRuntimeKeyHint")
        : hasIncompatibleSelectedRuntimeKey
          ? t("verifyDialog.selectedRuntimeKeyIncompatibleHint")
          : null

  const tokenModelHint = pickDefaultVerificationModelId(
    selectedRuntimeKey?.modelAccess.suggestedModelIds ?? [],
  )

  const loadRuntimeKeys = async () => {
    const isCurrentContext = captureContext()
    setIsLoadingRuntimeKeys(true)
    setRuntimeKeysLoadFailed(false)
    try {
      const runtimeKeys = await fetchDisplayAccountRuntimeKeys(account)
      if (!isCurrentContext()) return

      const sorted = sortAccountRuntimeKeysActiveFirst(runtimeKeys)

      setAccountRuntimeKeys(sorted)

      const { defaultRuntimeKey } = selectKeys(sorted)
      setSelectedRuntimeKeyId(defaultRuntimeKey ? defaultRuntimeKey.id : "")
    } catch (error) {
      if (!isCurrentContext()) return
      setRuntimeKeysLoadFailed(true)
      logger.error("Failed to load runtime keys", {
        message: toSanitizedErrorSummary(
          error,
          filterRedactions([account.token, account.cookieAuthSessionCookie]),
        ),
      })
      setAccountRuntimeKeys([])
      setSelectedRuntimeKeyId("")
    } finally {
      if (isCurrentContext()) setIsLoadingRuntimeKeys(false)
    }
  }

  return {
    isLoadingRuntimeKeys,
    runtimeKeysLoadFailed,
    accountRuntimeKeys,
    selectedRuntimeKeyId,
    setSelectedRuntimeKeyId,
    selectedRuntimeKey,
    compatibleRuntimeKeyIds,
    selectedRuntimeKeyIsCompatible,
    runtimeKeyCompatibilityHint,
    tokenModelHint,
    loadRuntimeKeys,
    resetRuntimeKeys: () => {
      setAccountRuntimeKeys([])
      setSelectedRuntimeKeyId("")
    },
  }
}
