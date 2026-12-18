import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_AVAILABILITIES as Availability,
  CHECK_IN_METHOD_DETECTION_OUTCOMES as DetectionOutcome,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES as DetectionSource,
  CHECK_IN_SELECTION_MODES as SelectionMode,
  CHECK_IN_METHOD_STATUS_OUTCOMES as StatusOutcome,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES as StatusSource,
  CHECK_IN_METHOD_TODAY_STATUSES as Today,
} from "../../src/constants/checkIn.ts"
import { resolveAccountLogin } from "../../src/services/accountLogin/configCodec.ts"
import type { SiteAccount } from "../../src/types"
import type { AuthTypeEnum } from "../../src/types/auth.ts"
import type {
  CheckInConfig,
  CheckInMethodStatus,
} from "../../src/types/checkIn.ts"

// Node strips types but cannot execute the extension's TypeScript enum.
export const SAVED_AUTH = {
  AccessToken: "access_token",
  Cookie: "cookie",
} as const satisfies Record<string, `${AuthTypeEnum}`>

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0
}

/** Preserve eligibility gates such as today's prior claim, without free-form upstream text. */
function knownStatus(
  status?: CheckInMethodStatus,
): CheckInMethodStatus | undefined {
  if (status?.outcome !== StatusOutcome.Known) return
  const evidence = status.evidence
  if (
    (evidence?.source !== StatusSource.Probe &&
      evidence?.source !== StatusSource.Execution) ||
    !Number.isFinite(evidence.observedAt)
  )
    return
  const { today, availability, resetTimeZone } = status
  return {
    outcome: StatusOutcome.Known,
    evidence: { source: evidence.source, observedAt: evidence.observedAt },
    ...(today === Today.Checked || today === Today.NotChecked ? { today } : {}),
    ...(availability === Availability.Enabled ||
    availability === Availability.Disabled
      ? { availability }
      : {}),
    ...(status.requiresManualVerification === true
      ? { requiresManualVerification: true }
      : {}),
    ...(typeof resetTimeZone === "string" ? { resetTimeZone } : {}),
  }
}

/** Preserve participation and the saved selection, never infer a method from the hostname. */
function selectedCheckIn(config?: CheckInConfig): CheckInConfig {
  const automaticExecutionEnabled = config?.automaticExecutionEnabled === true
  const selection = config?.selection
  const methodId = Object.values(AUTO_CHECKIN_METHOD_IDS).find(
    (id) => id === selection?.methodId,
  )
  const knowledge = methodId && config?.methodKnowledge?.methods?.[methodId]
  const detection = knowledge?.detection
  if (
    !methodId ||
    detection?.outcome !== DetectionOutcome.Matched ||
    (selection?.mode !== SelectionMode.Automatic &&
      selection?.mode !== SelectionMode.Manual)
  ) {
    return {
      automaticExecutionEnabled,
      selection: { mode: SelectionMode.Automatic },
      methodKnowledge: { methods: {} },
    }
  }
  const { evidence } = detection
  const status = knownStatus(knowledge?.status)
  const methods: CheckInConfig["methodKnowledge"]["methods"] = {}
  if (
    evidence?.source === DetectionSource.LegacyMigration ||
    evidence?.source === DetectionSource.CompatibilityRegistration ||
    (evidence?.source === DetectionSource.Probe &&
      Number.isFinite(evidence.observedAt))
  ) {
    methods[methodId] = {
      detection: {
        outcome: DetectionOutcome.Matched,
        evidence:
          evidence.source === DetectionSource.Probe
            ? { source: DetectionSource.Probe, observedAt: evidence.observedAt }
            : { source: evidence.source },
      },
      ...(status ? { status } : {}),
    }
  }
  return {
    automaticExecutionEnabled,
    selection: { mode: selection.mode, methodId },
    methodKnowledge: { methods },
  }
}

/** Project a live raw response into the narrow input for withTemporaryAccount. */
export function selectBridgeAccount(
  response: unknown,
  { runCheckin = false, preserveLogin = false } = {},
) {
  const result = response as {
    status?: number
    snapshots?: { accounts?: unknown[] }
  }
  const accounts = result?.snapshots?.accounts
  if (
    result?.status !== 200 ||
    !Array.isArray(accounts) ||
    accounts.length !== 1
  )
    throw new Error("Expected one authorized raw account")
  const account = accounts[0] as Partial<
    Pick<SiteAccount, "login" | "passwordAuth" | "checkIn">
  > & {
    site_url?: unknown
    site_type?: unknown
    disabled?: unknown
    authType?: unknown
    account_info?: { id?: unknown; access_token?: unknown }
    cookieAuth?: { sessionCookie?: unknown }
  }
  const id = account?.account_info?.id
  if (
    !nonempty(account?.site_url) ||
    !nonempty(account.site_type) ||
    !nonempty(id)
  )
    throw new Error("Missing site or account identity")
  const url = new URL(account.site_url)
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("Expected a site base URL")
  const login = preserveLogin ? resolveAccountLogin(account) : undefined
  const site = {
    site_url: account.site_url,
    site_type: account.site_type,
    ...(login ? { login } : {}),
    ...(runCheckin ? { checkIn: selectedCheckIn(account.checkIn) } : {}),
  }
  const disabled = account.disabled === true
  const access_token = account.account_info?.access_token
  if (account.authType === SAVED_AUTH.AccessToken && nonempty(access_token))
    return {
      ...site,
      authType: SAVED_AUTH.AccessToken,
      disabled,
      account_info: { id, access_token },
    } as const
  const sessionCookie = account.cookieAuth?.sessionCookie
  if (account.authType === SAVED_AUTH.Cookie && nonempty(sessionCookie))
    return {
      ...site,
      authType: SAVED_AUTH.Cookie,
      disabled,
      account_info: { id },
      cookieAuth: { sessionCookie },
    } as const
  throw new Error("Unsupported or missing saved authentication")
}
