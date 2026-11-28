import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import { Button, Card, CardItem, CardList, Input } from "~/components/ui"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { SITE_TYPES } from "~/constants/siteType"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import { PreferenceSettingSection as SettingSection } from "~/features/BasicSettings/components/shared/PreferenceSettingSection"
import { MANAGED_SITE_CONFIG_TEXT_POLICIES } from "~/features/BasicSettings/components/tabs/ManagedSite/configuration/managedSiteConfigFields"
import { useManagedSiteConfigDraft } from "~/features/BasicSettings/components/tabs/ManagedSite/configuration/useManagedSiteConfigDraft"
import { ManagedSiteDeploymentLink } from "~/features/ManagedSiteWidgets/ManagedSiteDeploymentLink"
import { blurInputOnEnter } from "~/hooks/preferences/useDeferredPreferenceField"
import toast from "~/lib/notify"
import { signIn } from "~/services/apiService/axonHub/authSession"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { getErrorMessage } from "~/utils/core/error"

const isLikelyCorsSetupError = (message: string) =>
  /cors|failed to fetch|network|http 403|forbidden/i.test(message)

/**
 * Render AxonHub managed-site settings and connection validation controls.
 */
export default function AxonHubSettings() {
  const { t } = useTranslation("settings")
  const {
    preferences,
    axonHubBaseUrl,
    axonHubEmail,
    axonHubPassword,
    updateAxonHubBaseUrl,
    updateAxonHubEmail,
    updateAxonHubPassword,
    resetAxonHubConfig,
  } = useUserPreferencesContext()

  const savedConfig = useMemo(
    () => ({
      baseUrl: axonHubBaseUrl,
      email: axonHubEmail,
      password: axonHubPassword,
    }),
    [axonHubBaseUrl, axonHubEmail, axonHubPassword],
  )
  const {
    draft: localConfig,
    setDraft: setLocalConfig,
    commitField,
    resetProps,
    checkConnection,
    isValidating,
    connectionCheckLabel,
  } = useManagedSiteConfigDraft({
    savedConfig,
    savedVersion: preferences.lastUpdated,
    storedConfig: preferences?.axonHub,
    defaults: DEFAULT_PREFERENCES.axonHub,
    reset: resetAxonHubConfig,
    fields: {
      baseUrl: {
        setting: t("settings:managedSiteConnection.fields.baseUrl"),
        policy: MANAGED_SITE_CONFIG_TEXT_POLICIES.Trimmed,
        update: (value, options) => updateAxonHubBaseUrl(value, options),
      },
      email: {
        setting: t("axonHub.fields.emailLabel"),
        policy: MANAGED_SITE_CONFIG_TEXT_POLICIES.Trimmed,
        update: (value, options) => updateAxonHubEmail(value, options),
      },
      password: {
        setting: t("axonHub.fields.passwordLabel"),
        update: (value, options) => updateAxonHubPassword(value, options),
      },
    },
  })

  const handleValidateConfig = async () => {
    const baseUrl = localConfig.baseUrl.trim()
    const email = localConfig.email.trim()
    const password = localConfig.password
    if (!baseUrl || !email || !password) {
      toast.error(t("axonHub.validation.missingFields"))
      return
    }
    await checkConnection({ baseUrl, email, password }, async (config) => {
      try {
        await signIn(config)
        return { success: true }
      } catch (error) {
        const errorMessage = getErrorMessage(error)
        return {
          success: false,
          message: isLikelyCorsSetupError(errorMessage)
            ? t("axonHub.validation.corsFailed", { error: errorMessage })
            : t("axonHub.validation.failed", { error: errorMessage }),
        }
      }
    })
  }

  return (
    <SettingSection
      titleActions={
        <ManagedSiteDeploymentLink siteType={SITE_TYPES.AXON_HUB} />
      }
      id={SETTINGS_ANCHORS.AXON_HUB}
      title={t("axonHub.title")}
      description={t("axonHub.description")}
      {...resetProps}
      resetRequiresConfirmation
      resetDescription={t("settings:messages.resetConnectionConfirmDesc")}
    >
      <Card padding="none">
        <CardList>
          <CardItem
            id="axonhub-base-url"
            title={t("settings:managedSiteConnection.fields.baseUrl")}
            description={t("axonHub.fields.baseUrlDesc")}
            rightContent={
              <Input
                disabled={isValidating}
                id="axonhub-base-url-input"
                aria-label={t("settings:managedSiteConnection.fields.baseUrl")}
                type="text"
                value={localConfig.baseUrl}
                onChange={(event) =>
                  setLocalConfig((prev) => ({
                    ...prev,
                    baseUrl: event.target.value,
                  }))
                }
                onBlur={(event) => commitField("baseUrl", event.target.value)}
                onKeyDown={blurInputOnEnter}
                placeholder={t("axonHub.fields.baseUrlPlaceholder")}
              />
            }
          />

          <CardItem
            id="axonhub-email"
            title={t("axonHub.fields.emailLabel")}
            description={t("axonHub.fields.emailDesc")}
            rightContent={
              <Input
                disabled={isValidating}
                id="axonhub-email-input"
                aria-label={t("axonHub.fields.emailLabel")}
                type="email"
                value={localConfig.email}
                onChange={(event) =>
                  setLocalConfig((prev) => ({
                    ...prev,
                    email: event.target.value,
                  }))
                }
                onBlur={(event) => commitField("email", event.target.value)}
                onKeyDown={blurInputOnEnter}
                placeholder={t("axonHub.fields.emailPlaceholder")}
              />
            }
          />

          <CardItem
            id="axonhub-password"
            title={t("axonHub.fields.passwordLabel")}
            description={t("axonHub.fields.passwordDesc")}
            rightContent={
              <Input
                disabled={isValidating}
                id="axonhub-password-input"
                aria-label={t("axonHub.fields.passwordLabel")}
                type="password"
                revealable
                revealLabels={{
                  show: t("axonHub.fields.showPassword"),
                  hide: t("axonHub.fields.hidePassword"),
                }}
                value={localConfig.password}
                onChange={(event) =>
                  setLocalConfig((prev) => ({
                    ...prev,
                    password: event.target.value,
                  }))
                }
                onBlur={(event) => commitField("password", event.target.value)}
                onKeyDown={blurInputOnEnter}
                placeholder={t("axonHub.fields.passwordPlaceholder")}
              />
            }
          />

          <CardItem
            id="axonhub-validate-config"
            title={t("axonHub.validation.title")}
            description={t("axonHub.validation.description")}
            rightContent={
              <Button
                variant="outline"
                size="sm"
                onClick={handleValidateConfig}
                loading={isValidating}
              >
                {connectionCheckLabel}
              </Button>
            }
          />

          {/* https://github.com/looplj/axonhub/issues/741#issuecomment-3921706717 */}
          <CardItem
            id="axonhub-cors-note"
            title={t("axonHub.cors.title")}
            description={t("axonHub.cors.description")}
          />
        </CardList>
      </Card>
    </SettingSection>
  )
}
