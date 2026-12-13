import { DEFAULT_CHANNEL_FIELDS } from "~/constants/managedSiteChannelDraft"
import { ChannelType } from "~/constants/newApi"
import type { ManagedSiteChannelDraftRequestOptions } from "~/services/apiAdapters/contracts/managedSiteCapabilities"
import { fetchSiteUserGroups } from "~/services/apiService/newApiFamily/default/keyManagement"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { resolveDefaultChannelGroups } from "~/services/managedSites/providers/defaultChannelGroups"
import { isManagedSiteAdminUserId } from "~/services/managedSites/utils/adminUserId"
import { fetchManagedSiteImportModels } from "~/services/managedSites/utils/fetchManagedSiteImportModels"
import { type UserPreferences } from "~/services/preferences/preferencesSchema"
import { userPreferences } from "~/services/preferences/userPreferences"
import {
  API_TYPES,
  type ApiVerificationApiType,
} from "~/services/verification/aiApiVerification/types"
import { AuthTypeEnum } from "~/types"
import type {
  ManagedSiteChannelDraft,
  ManagedSiteChannelDraftSource,
} from "~/types/managedSiteChannelDraft"
import type {
  ChannelMode,
  ChannelStatus,
  CreateChannelPayload,
} from "~/types/newApi"
import { CHANNEL_MODE } from "~/types/newApi"
import type { NewApiConfig } from "~/types/newApiConfig"
import type { NewApiFamilyChannelCommand } from "~/types/newApiFamilyChannelEditor"
import { createLogger } from "~/utils/core/logger"
import { normalizeList } from "~/utils/core/string"

/**
 * Unified logger scoped to the New API integration and auto-config flows.
 */
const logger = createLogger("NewApiService")

const batchChannelTypes = {
  [API_TYPES.OPENAI]: ChannelType.OpenAI,
  [API_TYPES.OPENAI_COMPATIBLE]: ChannelType.OpenAI,
  [API_TYPES.ANTHROPIC]: ChannelType.Anthropic,
  [API_TYPES.GOOGLE]: ChannelType.Gemini,
} as const satisfies Record<ApiVerificationApiType, number>

const toNewApiRequestConfig = (config: NewApiConfig) => ({
  directRequestReason: API_DIRECT_REQUEST_REASONS.CredentialIsolation,
  baseUrl: config.baseUrl,
  auth: {
    authType: AuthTypeEnum.AccessToken,
    accessToken: config.adminToken,
    userId: config.userId,
  },
})

const fetchNewApiConfigUserGroups = async (config: NewApiConfig) =>
  await fetchSiteUserGroups(toNewApiRequestConfig(config))

/**
 * Checks whether the given user preferences contain a complete New API config.
 */
export function hasValidNewApiConfig(prefs: UserPreferences | null): boolean {
  if (!prefs) {
    return false
  }

  const { newApi } = prefs

  if (!newApi) {
    return false
  }

  return Boolean(
    newApi.baseUrl &&
    newApi.adminToken &&
    isManagedSiteAdminUserId(newApi.userId),
  )
}

/**
 * Validate New API configuration
 */
export async function checkValidNewApiConfig(): Promise<boolean> {
  try {
    const prefs = await userPreferences.getPreferences()
    return hasValidNewApiConfig(prefs)
  } catch (error) {
    logger.error("Error checking config", error)
    return false
  }
}

/**
 * Get New API configuration from user preferences
 */
export async function getNewApiConfig(): Promise<{
  baseUrl: string
  adminToken: string
  userId: string
} | null> {
  try {
    const prefs = await userPreferences.getPreferences()
    if (hasValidNewApiConfig(prefs)) {
      const { newApi } = prefs
      return {
        baseUrl: newApi.baseUrl,
        adminToken: newApi.adminToken,
        userId: newApi.userId,
      }
    }
    return null
  } catch (error) {
    logger.error("Error getting config", error)
    return null
  }
}

/**
 * 构建渠道表单默认值
 */
export async function prepareChannelFormData(
  source: ManagedSiteChannelDraftSource,
  options?: ManagedSiteChannelDraftRequestOptions,
): Promise<ManagedSiteChannelDraft> {
  // Channel import prefill must reflect only the selected key's live upstream
  // model list; on failure we keep the dialog editable and require manual input.
  const { models: availableModels, fetchFailed } =
    await fetchManagedSiteImportModels(source, options)

  const resolvedGroups = await resolveDefaultChannelGroups({
    getConfig: getNewApiConfig,
    fetchSiteUserGroups: fetchNewApiConfigUserGroups,
    operationContext: options?.operationContext,
    purpose: options?.purpose,
    onError: (error) => {
      logger.warn("Failed to resolve New API default groups", error)
    },
  })

  return {
    name: source.name,
    type:
      source.isBatchCredential && source.apiType
        ? batchChannelTypes[source.apiType]
        : ChannelType.OpenAI,
    key: source.apiKey,
    base_url: source.baseUrl,
    models: normalizeList(availableModels),
    ...(fetchFailed ? { modelPrefillFetchFailed: true } : {}),
    groups: normalizeList(resolvedGroups),
    enabled: DEFAULT_CHANNEL_FIELDS.enabled,
  }
}

/**
 * 构建渠道创建 payload
 */
export function buildChannelPayload(
  formData: NewApiFamilyChannelCommand,
  mode: ChannelMode = CHANNEL_MODE.SINGLE,
): CreateChannelPayload {
  const trimmedBaseUrl = formData.base_url.trim()
  const groups = normalizeList(
    formData.groups && formData.groups.length > 0
      ? [...formData.groups]
      : [...DEFAULT_CHANNEL_FIELDS.groups],
  )
  const models = normalizeList(formData.models ?? [])

  return {
    mode,
    channel: {
      name: formData.name.trim(),
      type: formData.type,
      key: formData.key.trim(),
      base_url: trimmedBaseUrl,
      models: models.join(","),
      groups,
      priority: formData.priority,
      weight: formData.weight,
      status: formData.status as ChannelStatus,
    },
  }
}
