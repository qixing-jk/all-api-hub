import { useTranslation } from "react-i18next"

import { Heading6 } from "~/components/ui"
import type { IdentityExchange } from "~/services/verification/modelQuality/modelAuthenticity"

import { VerificationRequestDetails } from "./VerificationRequestDetails"

/** Keep each request visible and independently expandable, including partial batches. */
export function IdentityRequestRows({
  requests,
}: {
  requests: IdentityExchange[]
}) {
  const { t } = useTranslation("aiApiVerification")
  return (
    <div className="mt-density-4 border-t border-border-subtle pt-density-3">
      <Heading6 className="mb-density-1 text-xs text-muted-foreground">
        {t("verifyDialog.generation.requestDetails")}
      </Heading6>
      <div className="divide-y divide-border-subtle">
        {requests.map(
          ({ sample, failed, latencyMs, input, output, message }) => (
            <VerificationRequestDetails
              key={sample}
              label={t("verifyDialog.tools.identity.request", {
                number: sample,
              })}
              preview={{ failed, latencyMs, status: output.status, message }}
              input={input}
              output={output}
            />
          ),
        )}
      </div>
    </div>
  )
}
