import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { resolveDeploymentApiOrigin } from "~/constants/deploymentApiOrigins"
import { AuthTypeEnum } from "~/types/auth"
import type { CheckInMethodId } from "~/types/checkIn"
import { isFirefox } from "~/utils/browser"

import { LUNA_AI_WEB_ORIGIN, SITE_TYPES } from "./identifiers"

export const LUNA_AI_CHECK_IN_ENDPOINT = "/api/v1/user/points/check-in"

type Sub2ApiBrowserSessionDeployment = {
  origin: string
  csrfCookie: string
  renewalLock: string
  readPaths?: readonly string[]
  writePaths?: readonly string[]
  checkIn?: { methodId: CheckInMethodId; path: string }
}

const deployments: readonly Sub2ApiBrowserSessionDeployment[] = [
  {
    origin: LUNA_AI_WEB_ORIGIN,
    csrfCookie: "luna_auth_csrf",
    renewalLock: "luna-auth-refresh",
    readPaths: [
      "/api/v1/keys",
      "/api/v1/groups/available",
      "/api/v1/groups/rates",
      "/api/v1/channels/available",
      "/api/v1/model-plaza",
    ],
    writePaths: ["/api/v1/keys"],
    checkIn: {
      methodId: AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn,
      path: LUNA_AI_CHECK_IN_ENDPOINT,
    },
  },
]

/** The document-bound Cookie transport is available in Chromium extensions. */
function supportsSub2ApiBrowserSession(): boolean {
  return !isFirefox() && import.meta.env.BROWSER !== "safari"
}

/** Resolve the deployment before detection, but never override another known family. */
export function getSub2ApiBrowserSessionPolicy({
  url,
  siteType,
  authType,
}: {
  url?: string | null
  siteType?: string
  authType?: AuthTypeEnum
}) {
  if (
    !url ||
    (siteType &&
      siteType !== SITE_TYPES.UNKNOWN &&
      siteType !== SITE_TYPES.SUB2API)
  )
    return
  const deployment = getSub2ApiBrowserSessionDeployment(url)
  if (!deployment) return
  const supported = supportsSub2ApiBrowserSession()
  // Saved Cookie accounts stay browser-owned even on an unsupported browser.
  const browserOwnedCookieSession = authType === AuthTypeEnum.Cookie
  return {
    deployment,
    supported,
    // Other protocols cannot be probed with an origin-bound document lease.
    checkInMethodIds: browserOwnedCookieSession
      ? deployment.checkIn
        ? [deployment.checkIn.methodId]
        : []
      : undefined,
    defaultAuthType: supported ? AuthTypeEnum.Cookie : AuthTypeEnum.AccessToken,
    browserOwnedCookieSession,
  }
}

/** Only explicit, same-origin deployments can use browser-cookie renewal. */
export function getSub2ApiBrowserSessionDeployment(
  url: string,
  registered: readonly Sub2ApiBrowserSessionDeployment[] = deployments,
): Sub2ApiBrowserSessionDeployment | undefined {
  try {
    const target = new URL(url)
    if (
      target.protocol !== "https:" ||
      target.username ||
      target.password ||
      new URL(resolveDeploymentApiOrigin(target.origin)).origin !==
        target.origin
    )
      return
    return registered.find(({ origin }) => origin === target.origin)
  } catch {
    return
  }
}
