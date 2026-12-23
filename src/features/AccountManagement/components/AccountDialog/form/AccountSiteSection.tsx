import { Building2, ChevronDown, RotateCcw } from "lucide-react"
import { useMemo, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import {
  AccountSiteTypeIcon,
  HelpHintIcon,
} from "~/components/icons/productIcons"
import {
  Button,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  FormField,
  InlineMessage,
  Input,
  NoticeActionButton,
  Spinner,
} from "~/components/ui"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
import {
  ACCOUNT_SITE_TYPES,
  SITE_TYPES,
  type AccountSiteType,
} from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementSiteTypeOptionTestId,
} from "~/features/AccountManagement/testIds"
import { cn } from "~/lib/utils"
import type { DisplaySiteData } from "~/types"
import { openSiteSupportRequestPage } from "~/utils/navigation/feedbackPages"

import type { AutoDetectPresentation } from "../ActionButtons"
import { AccountFormSection } from "./AccountFormSection"
import {
  ACCOUNT_FORM_MOBILE_DEFAULT_OPEN,
  ACCOUNT_FORM_SECTION_ELEMENT_IDS,
  ACCOUNT_FORM_SECTIONS,
} from "./accountFormSections"
import {
  filterAccountSiteTypesByQuery,
  getAccountSiteTypeDisplayName,
} from "./siteTypeSelectorOptions"
import type { AccountFormFieldAttributes } from "./useAccountFormFeedback"

const ACCOUNT_FORM_SITE_TYPE_OPTIONS = ACCOUNT_SITE_TYPES.filter(
  (siteType) => siteType !== SITE_TYPES.UNKNOWN,
)

export interface SiteTypeDetection {
  presentation?: AutoDetectPresentation
  onAutoDetect: () => void
  siteUrl: string
  isDetecting?: boolean
  savedAccount?: Pick<DisplaySiteData, "baseUrl" | "siteType"> | null
  disabled?: boolean
  hasError?: boolean
  isRetry?: boolean
}

/** Site metadata and the identity fields assigned to the site section. */
export function AccountSiteSection({
  continuous,
  highlightSiteType,
  siteInfoInput,
  siteName,
  siteType,
  detectedSiteType,
  detection,
  onRestoreDetectedType,
  onSiteNameChange,
  onSiteTypeChange,
  validation,
  feedback,
  children,
}: {
  continuous?: boolean
  highlightSiteType?: boolean
  siteInfoInput?: ReactNode
  siteName: string
  siteType: AccountSiteType
  detectedSiteType?: AccountSiteType
  detection?: SiteTypeDetection
  onSiteNameChange: (value: string) => void
  onSiteTypeChange: (value: string) => void
  onRestoreDetectedType?: () => void
  validation: AccountFormFieldAttributes
  feedback: ReactNode
  children?: ReactNode
}) {
  const { t } = useTranslation(["accountDialog", "common"])
  const [siteTypeSelectorOpen, setSiteTypeSelectorOpen] = useState(false)
  const [siteTypeSearch, setSiteTypeSearch] = useState("")
  const siteTypeTriggerRef = useRef<HTMLButtonElement>(null)
  const selectedSiteType =
    siteType === SITE_TYPES.UNKNOWN ? undefined : siteType
  const detecting = !selectedSiteType && detection?.isDetecting
  const selectedDisplayName = selectedSiteType
    ? getAccountSiteTypeDisplayName(selectedSiteType)
    : undefined
  // A compatible gateway can finish detection without resolving a type; it is
  // not a suggestion the user can compare against or restore.
  const detectedKnownSiteType =
    detectedSiteType && detectedSiteType !== SITE_TYPES.UNKNOWN
      ? detectedSiteType
      : undefined
  const detectedDisplayName = detectedKnownSiteType
    ? getAccountSiteTypeDisplayName(detectedKnownSiteType)
    : undefined
  const siteTypeMismatch =
    Boolean(detectedKnownSiteType) && detectedKnownSiteType !== selectedSiteType
  // AccountForm invalidates the suggestion when the URL changes. A previous
  // detection in this dialog alone says nothing about the new address.
  const unresolved = detectedSiteType === SITE_TYPES.UNKNOWN
  const retryFailed = detection?.hasError || (unresolved && detection?.isRetry)
  const hasAttempt = unresolved || detection?.hasError
  const savedUnknown =
    detection?.savedAccount?.siteType === SITE_TYPES.UNKNOWN &&
    detection.savedAccount.baseUrl === detection.siteUrl
  const manual =
    !hasAttempt && !detection?.savedAccount && !detectedKnownSiteType
  const detectionAction = !selectedSiteType && detection && (
    <NoticeActionButton
      disabled={detection.disabled || !detection.siteUrl.trim()}
      className="disabled:opacity-50"
      onClick={detection.onAutoDetect}
    >
      {manual
        ? (detection.presentation?.idleLabel ?? t("mode.autoDetect"))
        : (detection.presentation?.reDetectLabel ?? t("mode.reDetect"))}
    </NoticeActionButton>
  )
  const detectingLabel =
    detection?.presentation?.pendingLabel ?? t("reDetect.detectingAnnouncement")
  const compatibilityLabel = t("siteTypeSelector.keepUnknown")
  const unknownLabel = t("siteTypeSelector.unrecognized")
  const compatibilityQuery = siteTypeSearch.trim().toLowerCase()
  const showCompatibility = [
    SITE_TYPES.UNKNOWN,
    compatibilityLabel,
    unknownLabel,
  ].some((label) => label.toLowerCase().includes(compatibilityQuery))
  const siteTypeOptions = useMemo(
    () => [
      ...(detectedKnownSiteType ? [detectedKnownSiteType] : []),
      ...ACCOUNT_FORM_SITE_TYPE_OPTIONS.filter(
        (option) => option !== detectedKnownSiteType,
      ),
    ],
    [detectedKnownSiteType],
  )
  const filteredSiteTypeOptions = useMemo(
    () => filterAccountSiteTypesByQuery(siteTypeOptions, siteTypeSearch),
    [siteTypeOptions, siteTypeSearch],
  )

  const renderSiteTypeOption = (optionSiteType: AccountSiteType) => {
    const compatibility = optionSiteType === SITE_TYPES.UNKNOWN
    const optionDisplayName = compatibility
      ? compatibilityLabel
      : getAccountSiteTypeDisplayName(optionSiteType)
    const isSuggested = optionSiteType === detectedKnownSiteType

    return (
      <CommandItem
        key={optionSiteType}
        value={optionSiteType}
        checked={siteType === optionSiteType}
        onSelect={() => {
          onSiteTypeChange(optionSiteType)
          setSiteTypeSearch("")
          setSiteTypeSelectorOpen(false)
        }}
        className={cn(
          "min-h-10 items-center gap-2 py-density-2",
          compatibility && "rounded-t-none border-t text-muted-foreground",
        )}
        data-testid={getAccountManagementSiteTypeOptionTestId(optionSiteType)}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-density-1">
          <span
            className={cn(
              "flex min-w-0 items-baseline gap-2",
              compatibility && "flex-wrap gap-y-0",
            )}
          >
            <span
              className={
                compatibility ? "whitespace-normal" : "truncate font-medium"
              }
            >
              {optionDisplayName}
            </span>
            <span className="truncate font-mono text-xs text-muted-foreground">
              {optionSiteType}
            </span>
          </span>
          {isSuggested ? (
            <span className="text-xs text-link">
              {t("siteTypeSelector.recommended")}
            </span>
          ) : null}
        </span>
        {siteType === optionSiteType ? (
          <span className="sr-only">, {t("siteTypeSelector.selected")}</span>
        ) : null}
      </CommandItem>
    )
  }

  return (
    <AccountFormSection
      continuous={continuous}
      id={ACCOUNT_FORM_SECTION_ELEMENT_IDS[ACCOUNT_FORM_SECTIONS.SITE_INFO]}
      contentClassName={
        continuous
          ? "grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-4"
          : undefined
      }
      title={t("sections.siteInfo.title")}
      defaultOpen={
        ACCOUNT_FORM_MOBILE_DEFAULT_OPEN[ACCOUNT_FORM_SECTIONS.SITE_INFO]
      }
      testId={ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionSiteInfo}
    >
      {siteInfoInput && (
        <div className="col-span-full space-y-density-2">{siteInfoInput}</div>
      )}
      {detectedKnownSiteType && (
        <div
          className={
            siteTypeMismatch
              ? "col-span-full flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/30 bg-warning-soft px-3 py-density-2-5 text-sm"
              : "col-span-full flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-subtle px-3 py-density-2-5 text-sm"
          }
          role="status"
          data-testid="account-site-type-detection"
        >
          <div className="min-w-0">
            <p className="font-medium">
              {siteTypeMismatch
                ? t("siteTypeSelector.mismatch.title")
                : t("siteTypeSelector.detected.title", {
                    siteType: detectedDisplayName,
                  })}
            </p>
            <p className="text-xs text-muted-foreground">
              {siteTypeMismatch
                ? t("siteTypeSelector.mismatch.description", {
                    detected: detectedDisplayName,
                    selected: selectedDisplayName ?? siteType,
                  })
                : t("siteTypeSelector.detected.description")}
            </p>
          </div>
          {detecting ? (
            detectingLabel
          ) : siteTypeMismatch && onRestoreDetectedType ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="shrink-0"
                onClick={() => {
                  onRestoreDetectedType()
                  requestAnimationFrame(() =>
                    siteTypeTriggerRef.current?.focus(),
                  )
                }}
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
                {t("siteTypeSelector.restoreDetectedType")}
              </Button>
              {detectionAction}
            </div>
          ) : null}
        </div>
      )}
      <FormField label={t("accountDialog:form.identity.siteName")} required>
        <Input
          type="text"
          value={siteName}
          onChange={(e) => onSiteNameChange(e.target.value)}
          placeholder="example.com"
          leftIcon={<Building2 className="h-5 w-5" aria-hidden="true" />}
          data-testid={ACCOUNT_MANAGEMENT_TEST_IDS.siteNameInput}
          {...validation}
          required
        />
        {feedback}
      </FormField>

      <FormField label={t("accountDialog:form.identity.siteType")}>
        <Popover
          open={siteTypeSelectorOpen}
          onOpenChange={(open) => {
            setSiteTypeSelectorOpen(open)
            if (!open) setSiteTypeSearch("")
          }}
        >
          <PopoverTrigger asChild>
            <Button
              ref={siteTypeTriggerRef}
              type="button"
              variant="outline"
              className={cn(
                "@container w-full justify-between gap-2 px-3",
                highlightSiteType &&
                  "focus:outline-2 focus:outline-offset-2 focus:outline-ring focus:outline-solid",
                !selectedSiteType && "border-dashed",
                !selectedSiteType &&
                  !manual &&
                  !detecting &&
                  "border-warning-border",
              )}
              data-site-type-trigger=""
              disabled={detecting}
              aria-busy={detecting || undefined}
              aria-label={
                selectedDisplayName
                  ? `${t("accountDialog:form.identity.siteType")}: ${selectedDisplayName}`
                  : detecting
                    ? t("mode.detecting")
                    : t("siteTypeSelector.unknownAria")
              }
              aria-expanded={siteTypeSelectorOpen}
              data-testid={ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger}
              data-site-type={siteType ?? SITE_TYPES.UNKNOWN}
            >
              <span className="flex min-w-0 items-center gap-2">
                {selectedSiteType ? (
                  <AccountSiteTypeIcon
                    className="size-5 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                ) : detecting ? (
                  <Spinner size="sm" variant="current" aria-hidden="true" />
                ) : (
                  <HelpHintIcon
                    aria-hidden="true"
                    className={cn(
                      "size-4 shrink-0",
                      manual
                        ? "text-muted-foreground"
                        : "text-warning-indicator",
                    )}
                  />
                )}
                <span className="truncate">
                  {detecting
                    ? t("mode.detecting")
                    : (selectedDisplayName ??
                      (manual ? (
                        <>
                          <span className="@[13rem]:hidden">
                            {unknownLabel}
                          </span>
                          <span className="hidden @[13rem]:inline">
                            {t("siteTypeSelector.pending")}
                          </span>
                        </>
                      ) : (
                        unknownLabel
                      )))}
                </span>
                {!selectedSiteType && !detecting && hasAttempt && (
                  <span className="hidden font-mono text-xs text-muted-foreground @[13rem]:inline">
                    {SITE_TYPES.UNKNOWN}
                  </span>
                )}
              </span>
              <ChevronDown
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="flex max-h-(--radix-popover-content-available-height) w-[min(24rem,calc(100vw-1rem))] flex-col overflow-hidden p-0"
          >
            <Command shouldFilter={false} className="min-h-0 flex-1 rounded-md">
              <CommandInput
                autoFocus
                aria-label={t("siteTypeSelector.searchLabel")}
                placeholder={t("siteTypeSelector.searchPlaceholder")}
                className="placeholder:text-xs sm:placeholder:text-sm"
                value={siteTypeSearch}
                onValueChange={setSiteTypeSearch}
                onClear={() => setSiteTypeSearch("")}
                clearButtonLabel={t("siteTypeSelector.clearSearch")}
              />
              <CommandList className="max-h-[min(24rem,var(--radix-popover-content-available-height))] min-h-0 flex-1 p-1">
                <CommandEmpty>
                  <div className="px-3 py-4 text-center">
                    {t("siteTypeSelector.noResults")}
                  </div>
                </CommandEmpty>
                {filteredSiteTypeOptions.map(renderSiteTypeOption)}
                {showCompatibility && renderSiteTypeOption(SITE_TYPES.UNKNOWN)}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </FormField>
      {!selectedSiteType && !detectedKnownSiteType && (
        <InlineMessage
          size="sm"
          data-testid={ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeGuidance}
          className="col-span-full xl:order-last"
          tone={manual || detecting ? "info" : "warning"}
        >
          {detecting ? (
            detectingLabel
          ) : (
            <>
              {retryFailed
                ? t("siteTypeSelector.retryFailed")
                : hasAttempt
                  ? t("siteTypeSelector.notDetected")
                  : savedUnknown
                    ? t("siteTypeSelector.savedUnknown")
                    : t("siteTypeSelector.notSelected")}
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                {detectionAction}
                <NoticeActionButton
                  onClick={() => setSiteTypeSelectorOpen(true)}
                >
                  {t("siteTypeSelector.selectManually")}
                </NoticeActionButton>
                {detection && retryFailed && (
                  <NoticeActionButton
                    onClick={() =>
                      void openSiteSupportRequestPage({
                        siteUrl: detection.siteUrl,
                      })
                    }
                  >
                    {t("actions.reportUnsupportedSite")}
                  </NoticeActionButton>
                )}
              </div>
            </>
          )}
        </InlineMessage>
      )}
      {children}
    </AccountFormSection>
  )
}
