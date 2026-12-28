import { useState } from "react"

import {
  API_VERIFICATION_REQUEST_PROFILES,
  type ApiVerificationRequestProfile,
} from "~/services/verification/aiApiVerification/types"

/** Keep the explicit choice for this dialog, even while ordinary API is selected. */
export function useCliEnhancement(profile: ApiVerificationRequestProfile) {
  const [choice, setRequestProfileEnhanced] = useState<boolean>()
  return {
    requestProfileEnhanced:
      profile !== API_VERIFICATION_REQUEST_PROFILES.Default && (choice ?? true),
    setRequestProfileEnhanced,
  }
}
