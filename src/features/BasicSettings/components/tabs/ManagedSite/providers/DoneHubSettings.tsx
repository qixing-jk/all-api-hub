import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import {
  Card,
  CardItem,
  CardList,
  Input,
  WorkflowTransitionButton,
} from "~/components/ui"
import { getSiteRouteConfigForKey, SITE_TYPES } from "~/constants/siteType"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import { PreferenceSettingSection as SettingSection } from "~/features/BasicSettings/components/shared/PreferenceSettingSection"
import { MANAGED_SITE_CONFIG_TEXT_POLICIES } from "~/features/BasicSettings/components/tabs/ManagedSite/configuration/managedSiteConfigFields"
import { useManagedSiteConfigDraft } from "~/features/BasicSettings/components/tabs/ManagedSite/configuration/useManagedSiteConfigDraft"
import { ManagedSiteDeploymentLink } from "~/features/ManagedSiteWidgets/ManagedSiteDeploymentLink"
import { blurInputOnEnter } from "~/hooks/preferences/useDeferredPreferenceField"
import { isManagedSiteAdminUserIdInputValid } from "~/services/managedSites/utils/adminUserId"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { createTab } from "~/utils/browser/tabs"
import { joinUrl } from "~/utils/core/url"

/**
 * Settings panel for configuring Done Hub connection credentials (base URL, admin token, user ID).
 * @returns Section containing inputs and reset handling for the Done Hub config.
 */
export default function DoneHubSettings() {
  const { t } = useTranslation("settings")
  const {
    preferences,
    doneHubBaseUrl,
    doneHubAdminToken,
    doneHubUserId,
    updateDoneHubBaseUrl,
    updateDoneHubAdminToken,
    updateDoneHubUserId,
    resetDoneHubConfig,
  } = useUserPreferencesContext()

  const savedConfig = useMemo(
    () => ({
      baseUrl: doneHubBaseUrl,
      adminToken: doneHubAdminToken,
      userId: doneHubUserId,
    }),
    [doneHubAdminToken, doneHubBaseUrl, doneHubUserId],
  )
  const {
    draft: localConfig,
    setDraft: setLocalConfig,
    commitField,
    resetProps,
  } = useManagedSiteConfigDraft({
    savedConfig,
    savedVersion: preferences.lastUpdated,
    storedConfig: preferences?.doneHub,
    defaults: DEFAULT_PREFERENCES.doneHub,
    reset: resetDoneHubConfig,
    fields: {
      baseUrl: {
        setting: t("settings:managedSiteConnection.fields.baseUrl"),
        policy: MANAGED_SITE_CONFIG_TEXT_POLICIES.Trimmed,
        update: (value, options) => updateDoneHubBaseUrl(value, options),
      },
      adminToken: {
        setting: t("doneHub.fields.adminTokenLabel"),
        update: (value, options) => updateDoneHubAdminToken(value, options),
      },
      userId: {
        setting: t("doneHub.fields.userIdLabel"),
        policy: MANAGED_SITE_CONFIG_TEXT_POLICIES.UserId,
        update: (value, options) => updateDoneHubUserId(value, options),
      },
    },
  })
  const localBaseUrl = localConfig.baseUrl
  const localAdminToken = localConfig.adminToken
  const localUserId = localConfig.userId

  const trimmedBaseUrl = localBaseUrl.trim()
  const userIdError =
    localUserId.trim() !== "" &&
    !isManagedSiteAdminUserIdInputValid(localUserId)
      ? t("messages:errors.validation.userIdNumeric")
      : undefined
  const adminCredentialsPath = getSiteRouteConfigForKey(
    SITE_TYPES.DONE_HUB,
  ).adminCredentialsPath
  const adminCredentialsUrl =
    trimmedBaseUrl && adminCredentialsPath
      ? joinUrl(trimmedBaseUrl, adminCredentialsPath)
      : ""
  const shouldShowAdminCredentialsLink = Boolean(adminCredentialsUrl)

  const handleOpenAdminCredentials = async () => {
    if (!adminCredentialsUrl) return
    try {
      await createTab(adminCredentialsUrl, true)
    } catch {
      window.open(adminCredentialsUrl, "_blank", "noopener,noreferrer")
    }
  }

  return (
    <SettingSection
      titleActions={
        <ManagedSiteDeploymentLink siteType={SITE_TYPES.DONE_HUB} />
      }
      id="done-hub"
      title={t("doneHub.title")}
      description={t("doneHub.description")}
      {...resetProps}
      resetRequiresConfirmation
      resetDescription={t("settings:messages.resetConnectionConfirmDesc")}
    >
      <Card padding="none">
        <CardList>
          <CardItem
            id="done-hub-base-url"
            title={t("settings:managedSiteConnection.fields.baseUrl")}
            description={t("doneHub.urlDesc")}
            rightContent={
              <Input
                type="text"
                value={localBaseUrl}
                onChange={(e) =>
                  setLocalConfig((prev) => ({
                    ...prev,
                    baseUrl: e.target.value,
                  }))
                }
                onBlur={(e) => commitField("baseUrl", e.target.value)}
                onKeyDown={blurInputOnEnter}
                placeholder={t("doneHub.fields.baseUrlPlaceholder")}
              />
            }
          />

          {shouldShowAdminCredentialsLink && (
            <CardItem
              id="done-hub-admin-credentials-link"
              title={t("doneHub.adminCredentialsLink.title")}
              description={t("doneHub.adminCredentialsLink.description")}
              rightContent={
                <WorkflowTransitionButton
                  variant="link"
                  size="sm"
                  onClick={handleOpenAdminCredentials}
                >
                  {t("doneHub.adminCredentialsLink.open")}
                </WorkflowTransitionButton>
              }
            />
          )}

          <CardItem
            id="done-hub-admin-token"
            title={t("doneHub.fields.adminTokenLabel")}
            description={t("doneHub.tokenDesc")}
            rightContent={
              <div className="relative">
                <Input
                  type="password"
                  revealable
                  revealLabels={{
                    show: t("doneHub.fields.showToken"),
                    hide: t("doneHub.fields.hideToken"),
                  }}
                  value={localAdminToken}
                  onChange={(e) =>
                    setLocalConfig((prev) => ({
                      ...prev,
                      adminToken: e.target.value,
                    }))
                  }
                  onBlur={(e) => commitField("adminToken", e.target.value)}
                  onKeyDown={blurInputOnEnter}
                />
              </div>
            }
          />

          <CardItem
            id="done-hub-user-id"
            title={t("doneHub.fields.userIdLabel")}
            description={t("doneHub.userIdDesc")}
            rightContent={
              <Input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={localUserId}
                onChange={(e) =>
                  setLocalConfig((prev) => ({
                    ...prev,
                    userId: e.target.value,
                  }))
                }
                onBlur={(e) => commitField("userId", e.target.value)}
                onKeyDown={blurInputOnEnter}
                error={userIdError}
                aria-invalid={Boolean(userIdError)}
              />
            }
          />
        </CardList>
      </Card>
    </SettingSection>
  )
}
