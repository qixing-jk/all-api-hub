import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import type { KiloCodeAccountExportSelection } from "~/features/KiloCodeExport/kiloCodeAccountExport"
import { KiloCodeBatchExportDialog } from "~/features/KiloCodeExport/KiloCodeBatchExportDialog"
import { createProfileCredentialExportSource } from "~/services/apiCredentialProfiles/credentialExport"
import { PRODUCT_ANALYTICS_ENTRYPOINTS } from "~/services/productAnalytics/contracts"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"

/** Use the same catalog, default selection and file policy as account-key batches. */
export function KiloCodeBatchProfileExportDialog({
  profiles,
  getDisplayName,
  isPopup,
  onClose,
}: {
  profiles: ApiCredentialProfile[]
  getDisplayName: (profile: ApiCredentialProfile) => string
  isPopup: boolean
  onClose: () => void
}) {
  const { t } = useTranslation(["exportTools", "common"])
  const selections = useMemo<KiloCodeAccountExportSelection[]>(
    () =>
      profiles.map((profile) => {
        const displayName = getDisplayName(profile)
        return {
          selectionId: "profile:" + profile.id,
          credential: createProfileCredentialExportSource(profile),
          sourceSnapshots: [profile],
          providerName: displayName,
          legacySiteName: displayName,
          runtimeKey: {
            accountId: profile.id,
            siteName: profile.name,
            baseUrl: profile.baseUrl,
            tokenId: 0,
            tokenName: t("common:labels.apiKey"),
            tokenKey: profile.apiKey,
            requestHeaders: profile.requestHeaders,
          },
        }
      }),
    [profiles, getDisplayName, t],
  )
  return (
    <KiloCodeBatchExportDialog
      selections={selections}
      profileEntrypoint={
        isPopup
          ? PRODUCT_ANALYTICS_ENTRYPOINTS.Popup
          : PRODUCT_ANALYTICS_ENTRYPOINTS.Options
      }
      onClose={onClose}
    />
  )
}
