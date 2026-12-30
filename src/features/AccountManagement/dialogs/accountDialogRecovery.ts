import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { isAccountSiteType } from "~/constants/siteType"
import {
  ACCOUNT_DIALOG_RECOVERY_ACTIONS,
  createEmptyAccountDialogDraft,
  type AccountDialogDraft,
  type AccountDialogRecoveryAction,
  type AccountDialogRecoveryState,
} from "~/features/AccountManagement/components/AccountDialog/models"
import { ACCOUNT_MANAGEMENT_ROUTE_PARAMS } from "~/features/AccountManagement/routeParams"
import {
  supportsAccountCookieRecovery,
  supportsAccountCredentialRecovery,
} from "~/services/accountCredentialRecovery/policy"
import { normalizeAccountLogin } from "~/services/accountLogin/configCodec"
import { loadedSub2ApiAuthSchema } from "~/services/accounts/accountPersistence/request"
import {
  ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS,
  getAccountSiteProductProfile,
} from "~/services/accounts/accountSiteProfile"
import { AutoDetectErrorType } from "~/services/accounts/utils/autoDetectUtils"
import {
  getStaticAccountSiteRouteUrl,
  SITE_ROUTE_KINDS,
} from "~/services/accounts/utils/siteRouteResolver"
import { CONSOLE_API_KEY_CREDENTIAL_MODES } from "~/services/apiService/consoleApiKeyCredentials"
import { supportsNewApiTokenSetup } from "~/services/apiService/newApiFamily/accessTokens/validation"
import { normalizeCheckInConfigV7 } from "~/services/checkin/autoCheckin/configuration/configCodec"
import {
  ACCOUNT_DIALOG_RECOVERY_STORAGE_KEYS,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import { createUiHandoffChannel } from "~/services/uiHandoff"
import { AuthTypeEnum } from "~/types"
import { getSidePanelSupport } from "~/utils/browser/sidePanel"
import { getActiveTab } from "~/utils/browser/tabs"
import { isRecord } from "~/utils/core/object"
import { isHttpUrl } from "~/utils/core/urlParsing"
import { SIDE_PANEL_NAVIGATION_DESTINATIONS } from "~/utils/navigation/destinations"
import { openOptionsMenuItemInNewTab } from "~/utils/navigation/optionsPage"
import { openSidePanelWithFallback } from "~/utils/navigation/sidepanel"

const RECOVERY_TTL_MS = 15 * 60 * 1000

export interface PreparedAccountDialogRecovery {
  id: string
  tab: browser.tabs.Tab
  windowId: number
}

const recoveryChannel = createUiHandoffChannel({
  draftPrefix: ACCOUNT_DIALOG_RECOVERY_STORAGE_KEYS.DRAFT_PREFIX,
  pendingPrefix: ACCOUNT_DIALOG_RECOVERY_STORAGE_KEYS.PENDING_PREFIX,
  lockName: STORAGE_LOCKS.ACCOUNT_DIALOG_RECOVERY,
  ttlMs: RECOVERY_TTL_MS,
  normalize: normalizeRecoveryState,
})

const VALID_RECOVERY_ACTIONS = Object.values(ACCOUNT_DIALOG_RECOVERY_ACTIONS)

const isNewApiTokenRecoveryAction = (
  action: AccountDialogRecoveryAction | undefined,
) =>
  action === ACCOUNT_DIALOG_RECOVERY_ACTIONS.NewApiTokenCreate ||
  action === ACCOUNT_DIALOG_RECOVERY_ACTIONS.NewApiTokenSite

/** Validates only account-owned form facts; delivery metadata belongs to the shared channel. */
function normalizeRecoveryState(
  state: unknown,
): AccountDialogRecoveryState | null {
  if (!isRecord(state)) return null
  const recoveryAction = VALID_RECOVERY_ACTIONS.find(
    (action) => action === state.recoveryAction,
  )

  if (
    typeof state.url !== "string" ||
    !isHttpUrl(state.url) ||
    !isRecord(state.draft) ||
    !isAccountSiteType(state.draft.siteType) ||
    (state.recoveryAction !== undefined && recoveryAction === undefined) ||
    (state.draft.authType !== AuthTypeEnum.AccessToken &&
      !(
        recoveryAction === ACCOUNT_DIALOG_RECOVERY_ACTIONS.Cookie &&
        state.draft.authType === AuthTypeEnum.Cookie
      )) ||
    typeof state.checkInSelectionChanged !== "boolean" ||
    (state.accountId !== undefined &&
      (typeof state.accountId !== "string" || !state.accountId.trim())) ||
    (state.checkInDiscoveryBaseSelection !== null &&
      !isRecord(state.checkInDiscoveryBaseSelection))
  )
    return null

  let detectionError: AccountDialogRecoveryState["detectionError"]
  if (state.detectionError !== undefined) {
    if (
      !isRecord(state.detectionError) ||
      !Object.values(AutoDetectErrorType).includes(
        state.detectionError.type as AutoDetectErrorType,
      ) ||
      typeof state.detectionError.message !== "string"
    )
      return null
    detectionError = {
      type: state.detectionError.type as AutoDetectErrorType,
      message: state.detectionError.message,
    }
  }

  const defaults = createEmptyAccountDialogDraft(state.draft.siteType)
  const rawDraft = state.draft
  for (const [key, defaultValue] of Object.entries(defaults)) {
    const field = rawDraft[key]
    if (key === "checkIn") {
      if (!isRecord(field)) return null
    } else if (key === "tagIds") {
      if (!Array.isArray(field) || !field.every((id) => typeof id === "string"))
        return null
    } else if (defaultValue === null) {
      if (
        field !== null &&
        (typeof field !== "number" || !Number.isFinite(field))
      )
        return null
    } else if (typeof field !== typeof defaultValue) {
      return null
    }
  }
  const draft = Object.fromEntries(
    Object.keys(defaults).map((key) => [key, rawDraft[key]]),
  ) as unknown as AccountDialogDraft
  const login = normalizeAccountLogin(rawDraft.login)
  if (login) draft.login = login
  if (typeof rawDraft.loginChanged === "boolean")
    draft.loginChanged = rawDraft.loginChanged
  if (
    recoveryAction === ACCOUNT_DIALOG_RECOVERY_ACTIONS.Cookie &&
    !supportsAccountCookieRecovery({
      site_type: draft.siteType,
      site_url: state.url,
      authType: draft.authType,
      account_info: { id: draft.userId },
      login,
    })
  )
    return null
  if (
    isNewApiTokenRecoveryAction(recoveryAction) &&
    (!supportsNewApiTokenSetup(draft.siteType) ||
      draft.authType !== AuthTypeEnum.AccessToken ||
      !draft.userId.trim())
  )
    return null
  if (
    recoveryAction === ACCOUNT_DIALOG_RECOVERY_ACTIONS.AccessTokenSite &&
    !getStaticAccountSiteRouteUrl(
      { baseUrl: state.url, siteType: draft.siteType },
      SITE_ROUTE_KINDS.AccessToken,
    )
  )
    return null
  if (typeof rawDraft.siteNameEdited === "boolean") {
    draft.siteNameEdited = rawDraft.siteNameEdited
  }
  if (typeof rawDraft.exchangeRateAutomatic === "boolean") {
    draft.exchangeRateAutomatic = rawDraft.exchangeRateAutomatic
  }
  if (
    recoveryAction === ACCOUNT_DIALOG_RECOVERY_ACTIONS.Sub2ApiLogin &&
    (draft.authType !== AuthTypeEnum.AccessToken ||
      !supportsAccountCredentialRecovery({
        site_type: draft.siteType,
        site_url: state.url,
        authType: draft.authType,
        account_info: { id: draft.userId },
        login,
      }))
  )
    return null
  if (
    rawDraft.novitaCredentialMode ===
      CONSOLE_API_KEY_CREDENTIAL_MODES.Console ||
    rawDraft.novitaCredentialMode === CONSOLE_API_KEY_CREDENTIAL_MODES.ApiKey
  ) {
    draft.novitaCredentialMode = rawDraft.novitaCredentialMode
  }
  draft.checkIn = normalizeCheckInConfigV7(rawDraft.checkIn, state.url)

  let loadedSub2ApiAuth: AccountDialogRecoveryState["loadedSub2ApiAuth"]
  if (state.loadedSub2ApiAuth !== undefined) {
    if (
      !state.accountId ||
      draft.authType !== AuthTypeEnum.AccessToken ||
      getAccountSiteProductProfile(draft.siteType).authSession.kind !==
        ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS.Sub2ApiRefreshToken
    )
      return null
    const parsed = loadedSub2ApiAuthSchema.safeParse(state.loadedSub2ApiAuth)
    if (!parsed.success) return null
    loadedSub2ApiAuth = parsed.data
  }

  return {
    ...(detectionError ? { detectionError } : {}),
    ...(recoveryAction ? { recoveryAction } : {}),
    url: state.url,
    draft,
    ...(loadedSub2ApiAuth ? { loadedSub2ApiAuth } : {}),
    ...(loadedSub2ApiAuth &&
    !draft.sub2apiUseRefreshToken &&
    state.sub2apiBrowserSelected === true
      ? { sub2apiBrowserSelected: true }
      : {}),
    ...(typeof state.accountId === "string"
      ? { accountId: state.accountId }
      : {}),
    checkInSelectionChanged: state.checkInSelectionChanged,
    checkInDiscoveryBaseSelection:
      state.checkInDiscoveryBaseSelection === null
        ? null
        : normalizeCheckInConfigV7({
            ...draft.checkIn,
            selection: state.checkInDiscoveryBaseSelection,
          }).selection,
  }
}

/** Stages the latest form before enabling the gesture-sensitive sidebar action. */
export async function prepareAccountDialogRecovery(
  state: AccountDialogRecoveryState,
  previous?: PreparedAccountDialogRecovery | null,
): Promise<PreparedAccountDialogRecovery> {
  const tab = previous?.tab ?? (await getActiveTab())
  if (typeof tab?.windowId !== "number")
    throw new Error("Recovery window unavailable")
  const prepared = {
    id: previous?.id ?? crypto.randomUUID(),
    tab,
    windowId: tab.windowId,
  }
  if (!normalizeRecoveryState(state))
    throw new Error("Invalid account recovery draft")
  await recoveryChannel.prepare(state, prepared.windowId, prepared.id)
  return prepared
}

/** Sidebar broadcasts require a lock shared by every extension view. */
export function canUseAccountDialogRecoverySidePanel(): boolean {
  return (
    getSidePanelSupport().supported &&
    typeof globalThis.navigator?.locks?.request === "function"
  )
}

export const ACCOUNT_DIALOG_RECOVERY_DESTINATIONS = {
  SidePanel: "sidepanel",
  Tab: "tab",
} as const

type AccountDialogRecoveryDestination =
  (typeof ACCOUNT_DIALOG_RECOVERY_DESTINATIONS)[keyof typeof ACCOUNT_DIALOG_RECOVERY_DESTINATIONS]

/** Opens the native sidebar in the click turn, with a draft-preserving tab fallback. */
export async function openAccountDialogRecovery(
  prepared: PreparedAccountDialogRecovery,
  options?: {
    recoveryAction?: AccountDialogRecoveryAction
    state?: AccountDialogRecoveryState
  },
): Promise<AccountDialogRecoveryDestination> {
  const recoveryAction = options?.recoveryAction
  const applyRecoveryAction = (state: AccountDialogRecoveryState) => ({
    ...state,
    recoveryAction:
      recoveryAction ??
      (isNewApiTokenRecoveryAction(state.recoveryAction) ||
      state.recoveryAction === ACCOUNT_DIALOG_RECOVERY_ACTIONS.AccessTokenSite
        ? undefined
        : state.recoveryAction),
  })
  const latestState = options?.state && applyRecoveryAction(options.state)
  if (latestState && !normalizeRecoveryState(latestState))
    throw new Error("Invalid account recovery draft")

  let actionUpdate: Promise<void> | undefined
  const ensureRecoveryAction = () => {
    actionUpdate ??= (
      latestState
        ? recoveryChannel
            .prepare(latestState, prepared.windowId, prepared.id)
            .then(() => {})
        : recoveryChannel.update(prepared.id, applyRecoveryAction)
    ).catch(() => {
      throw new Error("Account recovery handoff unavailable")
    })
    return actionUpdate
  }
  const destination = await openSidePanelWithFallback(
    prepared.tab,
    async () => {
      await ensureRecoveryAction()
      try {
        await openOptionsMenuItemInNewTab(MENU_ITEM_IDS.ACCOUNT, {
          [ACCOUNT_MANAGEMENT_ROUTE_PARAMS.AccountDialogRecovery]: prepared.id,
        })
      } catch {
        throw new Error("Account recovery tab unavailable")
      }
    },
    {
      enabled: canUseAccountDialogRecoverySidePanel(),
      handoff: {
        publish: async () => {
          await ensureRecoveryAction()
          try {
            return await recoveryChannel.publish(prepared.id, prepared.windowId)
          } catch {
            throw new Error("Account recovery handoff unavailable")
          }
        },
        retract: () => recoveryChannel.retract(prepared.id, prepared.windowId),
      },
    },
  )
  return destination === SIDE_PANEL_NAVIGATION_DESTINATIONS.SidePanel
    ? ACCOUNT_DIALOG_RECOVERY_DESTINATIONS.SidePanel
    : ACCOUNT_DIALOG_RECOVERY_DESTINATIONS.Tab
}

export const getPendingAccountDialogRecovery = recoveryChannel.getPending
export const watchPendingAccountDialogRecovery = recoveryChannel.watchPending
export const receiveAccountDialogRecovery = recoveryChannel.receive
export const discardAccountDialogRecovery = recoveryChannel.discard
