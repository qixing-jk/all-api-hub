import { CalendarDays, Ticket } from "lucide-react"
import { useTranslation } from "react-i18next"

import { FormField, Input, Switch } from "~/components/ui"
import type { CheckInConfig } from "~/types"

const FIELD_IDS = {
  customUrl: "account-custom-check-in-url",
  openRedeem: "open-redeem-with-checkin",
  redeemUrl: "account-custom-redeem-url",
} as const

/** External links are independent of provider discovery and execution. */
export function AccountExternalCheckInFields({
  checkIn,
  onCheckInChange,
}: {
  checkIn: CheckInConfig
  onCheckInChange: (value: CheckInConfig) => void
}) {
  const { t } = useTranslation("accountDialog")
  return (
    <>
      <FormField
        label={t("accountDialog:form.checkIn.external.url")}
        description={t("accountDialog:form.checkIn.external.description")}
      >
        <Input
          type="url"
          id={FIELD_IDS.customUrl}
          value={checkIn.customCheckIn?.url ?? ""}
          onChange={(event) =>
            onCheckInChange({
              ...checkIn,
              customCheckIn: {
                ...(checkIn.customCheckIn ?? {
                  openRedeemWithCheckIn: true,
                }),
                url: event.target.value,
              },
            })
          }
          placeholder="https://cdk.example.com/"
          leftIcon={<CalendarDays className="h-5 w-5" />}
        />
      </FormField>

      {checkIn.customCheckIn?.url && (
        <div className="flex w-full items-center justify-between gap-x-4 gap-y-density-4">
          <label
            htmlFor={FIELD_IDS.openRedeem}
            className="text-sm font-medium text-secondary-foreground"
          >
            {t("accountDialog:form.checkIn.external.openRedeem")}
          </label>
          <Switch
            checked={checkIn.customCheckIn?.openRedeemWithCheckIn ?? true}
            onChange={(openRedeemWithCheckIn) =>
              onCheckInChange({
                ...checkIn,
                customCheckIn: {
                  ...(checkIn.customCheckIn ?? { url: "" }),
                  openRedeemWithCheckIn,
                },
              })
            }
            id={FIELD_IDS.openRedeem}
          />
        </div>
      )}

      <FormField
        label={t("accountDialog:form.checkIn.external.redeemUrl")}
        description={t(
          "accountDialog:form.checkIn.external.redeemUrlDescription",
        )}
      >
        <Input
          type="text"
          id={FIELD_IDS.redeemUrl}
          value={checkIn.customCheckIn?.redeemUrl ?? ""}
          onChange={(event) =>
            onCheckInChange({
              ...checkIn,
              customCheckIn: {
                ...(checkIn.customCheckIn ?? { url: "" }),
                redeemUrl: event.target.value,
              },
            })
          }
          placeholder="https://example.com/console/topup"
          leftIcon={<Ticket className="h-5 w-5" />}
        />
      </FormField>
    </>
  )
}
