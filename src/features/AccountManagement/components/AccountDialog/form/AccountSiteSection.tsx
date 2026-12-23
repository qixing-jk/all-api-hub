import { Building2, ChevronDown, RotateCcw } from "lucide-react"
import { useMemo, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { AccountSiteTypeIcon } from "~/components/icons/productIcons"
import {
  Button,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  FormField,
  Input,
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

/** Site metadata and the identity fields assigned to the site section. */
export function AccountSiteSection({
  continuous,
  siteInfoInput,
  siteName,
  siteType,
  detectedSiteType,
  onRestoreDetectedType,
  onSiteNameChange,
  onSiteTypeChange,
  validation,
  feedback,
  children,
}: {
  continuous?: boolean
  siteInfoInput?: ReactNode
  siteName: string
  siteType: AccountSiteType
  detectedSiteType?: AccountSiteType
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
    const optionDisplayName = getAccountSiteTypeDisplayName(optionSiteType)
    const isSuggested = optionSiteType === detectedKnownSiteType

    return (
      <CommandItem
        key={optionSiteType}
        value={optionSiteType}
        checked={selectedSiteType === optionSiteType}
        onSelect={() => {
          onSiteTypeChange(optionSiteType)
          setSiteTypeSearch("")
          setSiteTypeSelectorOpen(false)
        }}
        className="min-h-10 items-center gap-2 py-density-2"
        data-testid={getAccountManagementSiteTypeOptionTestId(optionSiteType)}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-density-1">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="truncate font-medium">{optionDisplayName}</span>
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
        {selectedSiteType === optionSiteType ? (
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
          data-testid={ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeDetection}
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
          {siteTypeMismatch && onRestoreDetectedType ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="shrink-0"
              onClick={() => {
                onRestoreDetectedType()
                requestAnimationFrame(() => siteTypeTriggerRef.current?.focus())
              }}
            >
              <RotateCcw aria-hidden="true" className="size-3.5" />
              {t("siteTypeSelector.restoreDetectedType")}
            </Button>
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
              className="w-full justify-between gap-2 px-3"
              aria-label={
                selectedDisplayName
                  ? `${t("accountDialog:form.identity.siteType")}: ${selectedDisplayName}`
                  : t("accountDialog:form.identity.siteType")
              }
              aria-expanded={siteTypeSelectorOpen}
              data-testid={ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger}
              data-site-type={siteType ?? SITE_TYPES.UNKNOWN}
            >
              <span className="flex min-w-0 items-center gap-2">
                <AccountSiteTypeIcon
                  className="size-5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="truncate">
                  {selectedDisplayName ??
                    t("accountDialog:form.identity.siteType")}
                </span>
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
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </FormField>
      {children}
    </AccountFormSection>
  )
}
