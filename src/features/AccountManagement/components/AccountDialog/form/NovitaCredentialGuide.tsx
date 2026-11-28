import type { ComponentProps } from "react"

import { SITE_TYPES } from "~/constants/siteType"

import {
  ConsoleApiKeyCredentialGuide,
  type ConsoleCredentialActions,
} from "./ConsoleApiKeyCredentialGuide"

export interface NovitaCredentialActions extends ConsoleCredentialActions {
  onVerify: () => void
}

/** Preserves Novita's acquisition and verification controls in the shared credential editor. */
export function NovitaCredentialGuide(
  props: Omit<
    ComponentProps<typeof ConsoleApiKeyCredentialGuide>,
    "siteType" | "siteUrl" | "actions"
  > & { actions: NovitaCredentialActions },
) {
  return (
    <ConsoleApiKeyCredentialGuide {...props} siteType={SITE_TYPES.NOVITA} />
  )
}
