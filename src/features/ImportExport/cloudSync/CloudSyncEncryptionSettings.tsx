import { useState } from "react"
import { useTranslation } from "react-i18next"

import { FieldHelpPopover } from "~/components/FieldHelpPopover"
import {
  SecretPasswordField,
  SecretStrength,
} from "~/components/SecretPasswordField"
import { SizingText } from "~/components/SizingText"
import {
  Badge,
  BodySmall,
  FormField,
  Heading4,
  InlineMessage,
  NoticeActionButton,
  Switch,
} from "~/components/ui"
import { WEBDAV_TARGET_IDS } from "~/features/ImportExport/searchTargets"
import {
  BACKUP_PASSWORD_FIELD,
  type WebdavConfigState,
} from "~/features/ImportExport/webdav/useWebdavConfig"
import { useCopyFeedback } from "~/hooks/useCopyFeedback"
import { CLOUD_SYNC_PROVIDERS } from "~/types/webdav"
import { getDocsWebdavEncryptionUrl } from "~/utils/navigation/docsLinks"

/** Present the shared backup password with the active provider's encryption policy. */
export function CloudSyncEncryptionSettings({
  config,
}: {
  config: WebdavConfigState
}) {
  const [change, setChange] = useState<{
    value: string
    previous?: string
  }>()
  const { copy, feedback, clear } = useCopyFeedback()
  const { t, i18n } = useTranslation("importExport")
  const {
    provider,
    backupEncryptionEnabled,
    backupEncryptionPassword,
    gistEncryptionPasswordError,
    setGistEncryptionPasswordError,
    setLocalConfig,
    saveConnectionField,
    setEncryptionEnabled,
  } = config
  const failed = config.passwordSaveFailed && !config.savingPassword
  const showingChange = change && change.value === backupEncryptionPassword
  const previous = change?.previous
  const generated = previous !== undefined
  const isGist = provider === CLOUD_SYNC_PROVIDERS.GITHUB_GIST

  /** Clear the previous undo action on a manual edit. */
  function edit(value: string) {
    clear()
    setChange(undefined)
    setGistEncryptionPasswordError(undefined)
    setLocalConfig((prev) => ({ ...prev, backupEncryptionPassword: value }))
  }
  /** Programmatic changes do not trigger the field blur handler. */
  function save(value: string, previous?: string) {
    edit(value)
    setChange({ value, previous })
    saveConnectionField(BACKUP_PASSWORD_FIELD, value)
  }
  return (
    <div
      id={WEBDAV_TARGET_IDS.encryption}
      className="space-y-density-3 rounded-md bg-surface-subtle px-3 py-density-3 dark:bg-card"
    >
      <div className="space-y-density-1">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-density-1">
          <Heading4 className="m-0 text-sm">
            {t("webdav.encryption.title")}
          </Heading4>
          {isGist ? (
            <Badge variant="outline" className="shrink-0">
              {t("webdav.encryption.alwaysEncrypted")}
            </Badge>
          ) : (
            <Switch
              id={WEBDAV_TARGET_IDS.encryptionEnable}
              aria-label={t("webdav.encryption.title")}
              checked={backupEncryptionEnabled}
              onChange={setEncryptionEnabled}
            />
          )}
        </div>
        <BodySmall className="m-0">
          {t(
            isGist
              ? "webdav.gist.encryptionDescription"
              : "webdav.encryption.enableDesc",
          )}
        </BodySmall>
      </div>
      <FormField
        className="@container text-xs"
        wrapLabelAction
        labelAction={<SecretStrength value={backupEncryptionPassword} />}
        labelClassName="block min-w-0 text-balance break-all @max-[16rem]:text-xs"
        label={
          <span className="[&>button]:ms-1 [&>button]:me-0.5 [&>button]:align-middle">
            {t("webdav.encryption.password")}
            <FieldHelpPopover
              label={t("webdav.encryption.password")}
              content={
                <>
                  {t("webdav.encryption.passwordDesc")}{" "}
                  <a
                    className="text-link underline"
                    href={getDocsWebdavEncryptionUrl(i18n.language)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t("common:secret.guide")}
                  </a>
                </>
              }
            />
          </span>
        }
        htmlFor={WEBDAV_TARGET_IDS.encryptionPassword}
        required={isGist}
        error={isGist ? gistEncryptionPasswordError : undefined}
      >
        <SecretPasswordField
          id={WEBDAV_TARGET_IDS.encryptionPassword}
          title={t("webdav.encryption.password")}
          placeholder={t("webdav.encryption.passwordPlaceholder")}
          value={backupEncryptionPassword}
          onBlur={(event) =>
            saveConnectionField(
              BACKUP_PASSWORD_FIELD,
              event.currentTarget.value,
            )
          }
          aria-invalid={isGist && Boolean(gistEncryptionPasswordError)}
          aria-describedby="cloud-sync-shared-password-description"
          copy={copy}
          onEdit={edit}
          replacement={{
            title: t("webdav.encryption.replaceTitle"),
            description: t("webdav.encryption.warning"),
            action: t("webdav.encryption.replace"),
          }}
          onGenerate={(value) => save(value, backupEncryptionPassword)}
        />
        <div className="grid grid-cols-1">
          {/* Measure the full replacement notice in the actual column, including wrapped inline actions. */}
          <div
            aria-hidden
            className="invisible col-start-1 row-start-1 space-y-1"
          >
            <InlineMessage size="sm" role="presentation">
              <SizingText text={t("common:secret.copyError")} />
            </InlineMessage>
            <div className="grid grid-cols-1">
              {[
                { message: t("webdav.encryption.generated") },
                {
                  message: t("webdav.encryption.saveFailed"),
                  retry: t("webdav.retrySave"),
                },
              ].map(({ message, retry }) => (
                <InlineMessage
                  key={message}
                  size="sm"
                  role="presentation"
                  className="col-start-1 row-start-1"
                >
                  <SizingText text={message} />{" "}
                  {retry && (
                    <>
                      <SizingText
                        className="inline-block max-w-full font-medium"
                        text={retry}
                      />{" "}
                    </>
                  )}
                  <SizingText
                    className="inline-block max-w-full font-medium"
                    text={t("common:secret.copy")}
                  />{" "}
                  <SizingText
                    className="inline-block max-w-full font-medium"
                    text={t("webdav.encryption.undo")}
                  />
                </InlineMessage>
              ))}
            </div>
            {!isGist && (
              <InlineMessage size="sm" role="presentation">
                <SizingText text={t("webdav.encryption.off")} />{" "}
                <SizingText
                  className="inline-block max-w-full font-medium"
                  text={t("webdav.encryption.enable")}
                />
              </InlineMessage>
            )}
          </div>
          <div className="col-start-1 row-start-1 space-y-1">
            {feedback}
            <p
              id="cloud-sync-shared-password-description"
              className={
                showingChange ? "sr-only" : "text-xs text-muted-foreground"
              }
            >
              {t("webdav.encryption.sharedPasswordDescription")}
            </p>
            {showingChange && (
              <InlineMessage
                size="sm"
                role={failed ? "alert" : "status"}
                tone={
                  failed
                    ? "destructive"
                    : config.savingPassword
                      ? "neutral"
                      : !generated
                        ? "success"
                        : "warning"
                }
              >
                {config.savingPassword ? (
                  t("webdav.encryption.saving")
                ) : failed ? (
                  <>
                    {t("webdav.encryption.saveFailed")}{" "}
                    <NoticeActionButton onClick={config.retrySave}>
                      {t("webdav.retrySave")}
                    </NoticeActionButton>
                  </>
                ) : !generated ? (
                  t("webdav.encryption.restored")
                ) : (
                  t("webdav.encryption.generated")
                )}{" "}
                {generated && (
                  <NoticeActionButton
                    onClick={() => void copy(backupEncryptionPassword)}
                  >
                    {t("common:secret.copy")}
                  </NoticeActionButton>
                )}{" "}
                {previous && (
                  <NoticeActionButton onClick={() => save(previous)}>
                    {t("webdav.encryption.undo")}
                  </NoticeActionButton>
                )}
              </InlineMessage>
            )}
            {!isGist && !backupEncryptionEnabled && (
              <InlineMessage size="sm" role="note">
                {t("webdav.encryption.off")}{" "}
                {generated && showingChange && (
                  <NoticeActionButton
                    onClick={() => setEncryptionEnabled(true)}
                  >
                    {t("webdav.encryption.enable")}
                  </NoticeActionButton>
                )}
              </InlineMessage>
            )}
          </div>
        </div>
      </FormField>
    </div>
  )
}
