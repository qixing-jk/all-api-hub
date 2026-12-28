import { useCallback, useState } from "react"

import type { ApiVerificationApiType } from "~/services/verification/aiApiVerification"

export type VerificationModelSwitch = {
  carried?: string
  remembered?: string
  resultsReset?: boolean
  enhancementReset?: boolean
}

type Session = {
  last: Partial<Record<ApiVerificationApiType, string>>
  carried?: string
  resultsReset: boolean
  enhancementReset: boolean
}

/** Only explicit configuration changes record a model. Discovery never writes a preference. */
export function useVerificationModelSwitch(
  apiType: ApiVerificationApiType,
  modelId: string,
  hasResults: boolean,
  enhanced: boolean,
) {
  const [session, setSession] = useState<Session>()
  const resetModelSwitch = useCallback(() => setSession(undefined), [])
  const current = modelId.trim()

  const recordSwitch = (
    next: ApiVerificationApiType,
    clientChanged = false,
  ) => {
    const changed = next !== apiType
    setSession((previous) => ({
      last:
        changed && current
          ? { ...previous?.last, [apiType]: current }
          : (previous?.last ?? {}),
      carried: changed ? current : previous?.carried,
      resultsReset: hasResults,
      enhancementReset: clientChanged && enhanced,
    }))
  }

  const remembered = session?.last[apiType]
  const modelSwitch: VerificationModelSwitch = {
    carried: session?.carried,
    remembered: remembered !== current ? remembered : undefined,
    resultsReset: session?.resultsReset && !hasResults,
    enhancementReset: session?.enhancementReset && !enhanced,
  }
  return { modelSwitch, recordSwitch, resetModelSwitch }
}
