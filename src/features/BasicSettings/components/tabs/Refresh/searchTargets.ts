import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import type { ProtectionBypassAutomaticFeature } from "~/services/protectionBypass/contracts"

export const SHIELD_SETTINGS_TARGET_IDS = {
  root: SETTINGS_ANCHORS.SHIELD_SETTINGS,
  history: SETTINGS_ANCHORS.SHIELD_HISTORY,
  enabled: "shield-enabled",
  method: "shield-method",
  turnstileAssist: SETTINGS_ANCHORS.SHIELD_TURNSTILE_ASSIST,
  windowSize: SETTINGS_ANCHORS.SHIELD_WINDOW_SIZE,
  automaticFeatures: "shield-automatic-features",
  feature: {
    account_refresh: "shield-automatic-feature-account-refresh",
    balance_history: "shield-automatic-feature-balance-history",
    checkin: "shield-automatic-feature-checkin",
    redemption_assist: "shield-automatic-feature-redemption-assist",
    ldoh_site_lookup: "shield-automatic-feature-ldoh-site-lookup",
    key_management: "shield-automatic-feature-key-management",
    model_list: "shield-automatic-feature-model-list",
    managed_site_channels: "shield-automatic-feature-managed-site-channels",
    managed_site_model_sync: "shield-automatic-feature-managed-site-model-sync",
  },
} as const satisfies {
  root: string
  history: string
  enabled: string
  method: string
  turnstileAssist: string
  windowSize: string
  automaticFeatures: string
  feature: Record<ProtectionBypassAutomaticFeature, string>
}
