import type { TFunction } from "i18next"
import { useEffect, useRef, useState } from "react"

import { Button } from "~/components/ui"
import { getAccountKeyResourceStatusPresentation } from "~/features/KeyManagement/presentation/accountKeyResourceCardAdapter"
import { getAccountKeyContextFact } from "~/features/KeyManagement/presentation/accountKeyResourcePresentation"
import { fetchDisplayAccountKeyResourceInventory } from "~/services/accounts/keys/accountKeyResourceInventory"
import { buildAccountKeyResourceRuntimeKeyId } from "~/services/accounts/keys/accountRuntimeKeys"
import { runAbortableTask } from "~/services/apiTransport/abortableTask"
import type { DisplaySiteData } from "~/types"
import { ACCOUNT_KEY_REPAIR_STEP_TIMEOUT_MS } from "~/types/accountKeyAutoProvisioning"

const VERIFICATION_STATES = {
  Loading: "loading",
  Failed: "failed",
} as const
type VerificationState =
  (typeof VERIFICATION_STATES)[keyof typeof VERIFICATION_STATES]

/** Keep only display facts for the current account's default scope. */
async function inspectKeys(
  account: DisplaySiteData,
  t: TFunction,
  signal?: AbortSignal,
) {
  const { scope, items } = await fetchDisplayAccountKeyResourceInventory(
    account,
    { signal },
  )
  return {
    scope: scope.displayName,
    items: items.map((item) => ({
      id: buildAccountKeyResourceRuntimeKeyId(item.ref),
      name: item.displayName,
      context: getAccountKeyContextFact(item, t)?.value,
      status: getAccountKeyResourceStatusPresentation(item.status, t)
        .statusLabel,
    })),
  }
}

/** A fresh read cannot certify a previous write. */
export function RepairKeyVerification({
  account,
  t,
}: {
  account: DisplaySiteData
  t: TFunction
}) {
  const [state, setState] = useState<
    Awaited<ReturnType<typeof inspectKeys>> | VerificationState | null
  >(null)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const refresh = async () => {
    const controller = new AbortController()
    pending.current = controller
    setState(VERIFICATION_STATES.Loading)
    try {
      const snapshot = await runAbortableTask(
        (signal) => inspectKeys(account, t, signal),
        {
          signals: [controller.signal],
          timeoutMs: ACCOUNT_KEY_REPAIR_STEP_TIMEOUT_MS,
        },
      )
      if (!controller.signal.aborted) setState(snapshot)
    } catch {
      if (!controller.signal.aborted) setState(VERIFICATION_STATES.Failed)
    }
  }
  return (
    <div className="mt-density-2 space-y-density-2 text-xs">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={refresh}
        loading={state === VERIFICATION_STATES.Loading}
      >
        {t("keyManagement:refreshTokenList")}
      </Button>
      {state === VERIFICATION_STATES.Failed ? (
        <p role="alert" className="text-destructive-text">
          {t("keyManagement:messages.loadFailed")}
        </p>
      ) : null}
      {state && typeof state === "object" ? (
        <div role="status" className="space-y-density-1 break-words">
          <p className="font-medium">
            {state.scope ? state.scope + " · " : null}
            {t("keyManagement:knownTotalKeys", { count: state.items.length })}
          </p>
          {state.items.map((item) => (
            <p key={item.id}>
              {[
                item.name ||
                  t("keyManagement:repairMissingKeys.invalidKeys.unnamed"),
                item.context,
                item.status,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  )
}
