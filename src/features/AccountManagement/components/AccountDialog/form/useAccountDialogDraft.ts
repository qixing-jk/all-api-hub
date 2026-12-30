import { useCallback, useEffect, useRef, useState } from "react"

import { DIALOG_MODES, type DialogMode } from "~/constants/dialogModes"
import type { AccountSiteType } from "~/constants/siteType"
import {
  getAccountDialogSitePolicy,
  normalizeAccountDialogDraftForSitePolicy,
} from "~/features/AccountManagement/components/AccountDialog/form/sitePolicy"
import {
  createEmptyAccountDialogDraft,
  type AccountDialogDraft,
} from "~/features/AccountManagement/components/AccountDialog/models"
import { resolveDefaultAccountAuthType } from "~/features/AccountManagement/utils/accountAuthType"
import { usesAccountCredentialIdentity } from "~/services/accounts/identity/accountDedupe"
import {
  createCompatibilityCheckInConfig,
  resolveNewAccountAutomaticExecutionEnabled,
} from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { invalidateCheckInDiscovery } from "~/services/checkin/autoCheckin/state"
import { type AuthTypeEnum, type CheckInConfig } from "~/types"

/** Owns editable account facts and user choices independently of asynchronous sessions. */
export function useAccountDialogDraft({
  mode,
  url,
}: {
  mode: DialogMode
  url: string
}) {
  const [draft, setDraft] = useState<AccountDialogDraft>(
    createEmptyAccountDialogDraft,
  )
  const hasExplicitAuthTypeRef = useRef(false)
  const automaticExecutionPreferenceChangedRef = useRef(false)
  const { siteType, checkIn, authType } = draft
  const updateDraft = useCallback(
    (updater: (prev: AccountDialogDraft) => AccountDialogDraft) => {
      setDraft((prev) => {
        const next = updater(prev)
        const credentialsChanged =
          prev.accessToken.trim() !== next.accessToken.trim() ||
          prev.userId.trim() !== next.userId.trim() ||
          prev.authType !== next.authType ||
          prev.cookieAuthSessionCookie.trim() !==
            next.cookieAuthSessionCookie.trim() ||
          prev.siteType !== next.siteType
        // A completion that supplies fresh method facts owns that evidence;
        // editing the credentials alone invalidates the previous round.
        return credentialsChanged &&
          next.checkIn.methodKnowledge === prev.checkIn.methodKnowledge
          ? { ...next, checkIn: invalidateCheckInDiscovery(next.checkIn) }
          : next
      })
    },
    [],
  )
  const setSiteName = useCallback(
    (value: string) => {
      updateDraft((prev) => ({
        ...prev,
        siteName: value,
        siteNameEdited: true,
      }))
    },
    [updateDraft],
  )
  const setAutomaticSiteName = useCallback(
    (value: string) => {
      updateDraft((prev) =>
        prev.siteNameEdited ? prev : { ...prev, siteName: value },
      )
    },
    [updateDraft],
  )
  const resetSiteName = useCallback(() => {
    updateDraft((prev) => ({ ...prev, siteName: "", siteNameEdited: false }))
  }, [updateDraft])
  const setUsername = useCallback(
    (value: string) => {
      updateDraft((prev) => ({ ...prev, username: value }))
    },
    [updateDraft],
  )
  const setExchangeRate = useCallback(
    (value: string) => {
      updateDraft((prev) => ({
        ...prev,
        exchangeRate: value,
        exchangeRateAutomatic: false,
      }))
    },
    [updateDraft],
  )
  const setManualBalanceUsd = useCallback(
    (value: string) => {
      updateDraft((prev) => ({ ...prev, manualBalanceUsd: value }))
    },
    [updateDraft],
  )
  const setNotes = useCallback(
    (value: string) => {
      updateDraft((prev) => ({ ...prev, notes: value }))
    },
    [updateDraft],
  )
  const setTagIds = useCallback(
    (value: string[]) => {
      updateDraft((prev) => ({ ...prev, tagIds: value }))
    },
    [updateDraft],
  )
  const setExcludeFromTotalBalance = useCallback(
    (value: boolean) => {
      updateDraft((prev) => ({ ...prev, excludeFromTotalBalance: value }))
    },
    [updateDraft],
  )
  const setExcludeFromTodayIncome = useCallback(
    (value: boolean) => {
      updateDraft((prev) => ({ ...prev, excludeFromTodayIncome: value }))
    },
    [updateDraft],
  )
  const setLogin = useCallback(
    (login: AccountDialogDraft["login"]) => {
      updateDraft((prev) => ({ ...prev, login, loginChanged: true }))
    },
    [updateDraft],
  )
  const setCheckIn = useCallback(
    (value: CheckInConfig) => {
      if (
        value.automaticExecutionEnabled !== checkIn.automaticExecutionEnabled
      ) {
        automaticExecutionPreferenceChangedRef.current = true
      }
      updateDraft((prev) => ({ ...prev, checkIn: value }))
    },
    [checkIn.automaticExecutionEnabled, updateDraft],
  )
  const applyAuthDefaultForUrl = useCallback(
    (siteUrl: string) => {
      if (hasExplicitAuthTypeRef.current) return

      updateDraft((prev) => ({
        ...prev,
        authType: resolveDefaultAccountAuthType({ siteUrl }),
      }))
    },
    [updateDraft],
  )
  useEffect(() => {
    if (!url.trim() && hasExplicitAuthTypeRef.current) return
    const policy = getAccountDialogSitePolicy(siteType, url, mode, authType)

    updateDraft((prev) =>
      normalizeAccountDialogDraftForSitePolicy({
        draft: prev,
        policy,
      }),
    )
  }, [authType, mode, siteType, updateDraft, url])

  const changeSiteTypeDraft = useCallback(
    (nextSiteType: AccountSiteType) => {
      updateDraft((prev) => {
        const nextPolicy = getAccountDialogSitePolicy(
          nextSiteType,
          url,
          mode,
          prev.authType,
        )
        const previousPolicy = getAccountDialogSitePolicy(prev.siteType, url)
        const shouldRebuildCompatibilityConfig =
          mode === DIALOG_MODES.ADD && prev.siteType !== nextSiteType
        const checkIn = shouldRebuildCompatibilityConfig
          ? createCompatibilityCheckInConfig({
              siteType: nextSiteType,
              supported: false,
              automaticExecutionEnabled:
                resolveNewAccountAutomaticExecutionEnabled({
                  siteType: nextSiteType,
                  siteUrl: url,
                  currentAutomaticExecutionEnabled:
                    prev.checkIn.automaticExecutionEnabled,
                  userPreferenceChanged:
                    automaticExecutionPreferenceChangedRef.current,
                }),
              customCheckIn: prev.checkIn.customCheckIn,
            })
          : prev.checkIn
        const shouldApplyDefaultName =
          !prev.siteNameEdited &&
          (Boolean(nextPolicy.defaultSiteName) ||
            prev.siteName === previousPolicy.defaultSiteName)
        const shouldApplyDefaultExchangeRate =
          prev.siteType !== nextSiteType &&
          (!prev.exchangeRate.trim() || prev.exchangeRateAutomatic === true)
        const shouldClearCredentialIdentity =
          prev.siteType !== nextSiteType &&
          usesAccountCredentialIdentity(prev.siteType)
        return normalizeAccountDialogDraftForSitePolicy({
          draft: {
            ...prev,
            siteType: nextSiteType,
            checkIn,
            ...((previousPolicy.clearAccessTokenOnSiteChange ||
              nextPolicy.clearAccessTokenOnSiteChange) &&
            prev.siteType !== nextSiteType
              ? { accessToken: "" }
              : {}),
            ...(shouldClearCredentialIdentity ? { userId: "" } : {}),
            ...(shouldApplyDefaultName
              ? { siteName: nextPolicy.defaultSiteName ?? "" }
              : {}),
            ...(shouldApplyDefaultExchangeRate
              ? {
                  exchangeRate:
                    nextPolicy.defaultExchangeRate?.toString() ?? "",
                  exchangeRateAutomatic:
                    nextPolicy.defaultExchangeRate !== undefined,
                }
              : {}),
          },
          policy: nextPolicy,
        })
      })
    },
    [mode, url, updateDraft],
  )
  const setAuthTypeDraft = useCallback(
    (value: AuthTypeEnum) => {
      hasExplicitAuthTypeRef.current = true
      updateDraft((prev) => ({ ...prev, authType: value }))
    },
    [updateDraft],
  )
  return {
    draft,
    setDraft,
    updateDraft,
    hasExplicitAuthTypeRef,
    automaticExecutionPreferenceChangedRef,
    setSiteName,
    setAutomaticSiteName,
    resetSiteName,
    setUsername,
    setExchangeRate,
    setManualBalanceUsd,
    setNotes,
    setTagIds,
    setExcludeFromTotalBalance,
    setExcludeFromTodayIncome,
    setLogin,
    setCheckIn,
    changeSiteTypeDraft,
    setAuthTypeDraft,
    applyAuthDefaultForUrl,
  }
}
