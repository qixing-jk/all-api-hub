import { ArrowRight, CircleCheck } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog"
import { AuthTypeEnum } from "~/types"

interface ProtocolMigrationDialogProps {
  fromSiteType: string
  toSiteType: string
  detectedIdentity: string
  fromAuthType?: AuthTypeEnum
  toAuthType?: AuthTypeEnum
  clearsCookie?: boolean
  onConfirm: () => void
  onKeepCurrentSetup: () => void
  onFocusReturn: () => void
}

/** Presents verified protocol changes and credential consequences before staging. */
export function ProtocolMigrationDialog({
  fromSiteType,
  toSiteType,
  detectedIdentity,
  fromAuthType,
  toAuthType,
  clearsCookie,
  onConfirm,
  onKeepCurrentSetup,
  onFocusReturn,
}: ProtocolMigrationDialogProps) {
  const { t } = useTranslation("accountDialog")
  const changesAuthType =
    fromAuthType &&
    toAuthType &&
    fromAuthType !== AuthTypeEnum.None &&
    toAuthType !== AuthTypeEnum.None &&
    fromAuthType !== toAuthType
  const keepCurrentSetup = () => {
    onKeepCurrentSetup()
    onFocusReturn()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && keepCurrentSetup()}>
      <DialogContent
        data-testid="account-dialog-protocol-transition"
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-2xl"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          const dialog = event.currentTarget as HTMLElement
          dialog.focus()
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <DialogHeader className="gap-2 px-5 pt-6 pb-5 text-left sm:px-7">
          <DialogTitle className="text-xl leading-snug">
            {t("reDetect.pending_migration.title")}
          </DialogTitle>
          <DialogDescription className="leading-relaxed">
            {t("reDetect.pending_migration.description", {
              fromType: fromSiteType,
              targetType: toSiteType,
              detectedIdentity,
            })}
          </DialogDescription>
        </DialogHeader>

        <section
          aria-label={t("reDetect.migrationSummary.title")}
          className="mx-5 mb-5 border-t border-foreground/70 text-sm sm:mx-7 sm:mb-6"
        >
          <div className="flex items-center justify-between gap-3 border-b py-3 text-xs text-muted-foreground">
            <h3>{t("reDetect.migrationSummary.title")}</h3>
            <span className="flex shrink-0 items-center gap-1.5">
              <CircleCheck
                className="size-3.5 text-success-indicator"
                aria-hidden="true"
              />
              {t("reDetect.migrationSummary.verified")}
            </span>
          </div>

          <dl className="grid grid-cols-[minmax(0,1fr)_2rem_minmax(0,1fr)] items-center gap-2 py-5 sm:gap-4">
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">
                {t("reDetect.migrationSummary.currentSite")}
              </dt>
              <dd className="mt-1 text-base font-semibold wrap-anywhere sm:text-lg">
                {fromSiteType}
              </dd>
            </div>
            <div
              className="flex justify-center text-muted-foreground"
              aria-hidden="true"
            >
              <ArrowRight className="size-5" />
            </div>
            <div className="min-w-0 text-right">
              <dt className="text-xs text-muted-foreground">
                {t("reDetect.migrationSummary.targetSite")}
              </dt>
              <dd className="mt-1 text-base font-semibold wrap-anywhere sm:text-lg">
                {toSiteType}
              </dd>
            </div>
          </dl>

          <dl>
            <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3 border-t border-dashed py-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
              <dt className="text-xs text-muted-foreground">
                {t("reDetect.migrationSummary.accountIdentity")}
              </dt>
              <dd className="min-w-0 wrap-anywhere">{detectedIdentity}</dd>
            </div>
            {changesAuthType && (
              <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3 border-t border-dashed py-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
                <dt className="text-xs text-muted-foreground">
                  {t("reDetect.migrationSummary.authentication")}
                </dt>
                <dd className="min-w-0 leading-relaxed wrap-anywhere">
                  {t("reDetect.authTypeChange", {
                    fromType: t(
                      fromAuthType === AuthTypeEnum.Cookie
                        ? "siteInfo.authType.cookieAuth"
                        : "siteInfo.authType.accessToken",
                    ),
                    toType: t(
                      toAuthType === AuthTypeEnum.Cookie
                        ? "siteInfo.authType.cookieAuth"
                        : "siteInfo.authType.accessToken",
                    ),
                  })}
                </dd>
              </div>
            )}
          </dl>

          {clearsCookie && (
            <p className="bg-warning-soft px-4 py-3 text-sm leading-relaxed text-warning-soft-foreground">
              {t("reDetect.cookieWillBeCleared")}
            </p>
          )}
          <dl className="pt-4">
            <div className="grid gap-1.5 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-3">
              <dt className="text-xs text-muted-foreground">
                {t("reDetect.migrationSummary.preserved")}
              </dt>
              <dd className="text-xs leading-relaxed text-muted-foreground">
                {t("reDetect.preservedAssets")}
              </dd>
            </div>
          </dl>
        </section>

        <DialogFooter className="flex-col border-t px-5 py-4 sm:px-7">
          <Button type="button" variant="outline" onClick={keepCurrentSetup}>
            {t("reDetect.keepCurrentSetup")}
          </Button>
          <Button type="button" onClick={onConfirm}>
            {t(
              clearsCookie
                ? "reDetect.applyMigrationWithToken"
                : "reDetect.applyMigration",
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
