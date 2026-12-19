import { resolveDeploymentApiOrigin } from "~/constants/deploymentApiOrigins"
import { SITE_TYPES } from "~/constants/siteType"
import { getSub2ApiBrowserSessionDeployment } from "~/services/accountSiteDefinitions/sub2apiBrowserSessions"
import type { AccountBrowserIdentityCapability } from "~/services/apiAdapters/contracts/accountBrowserIdentity"
import {
  getSub2ApiDocumentCookieBearerSession,
  readSub2ApiBrowserToken,
} from "~/services/apiService/sub2api/auth/browserSession"
import { SUB2API_AUTH_ME_ENDPOINT } from "~/services/apiService/sub2api/type"
import { isRecord } from "~/utils/core/object"

export const sub2ApiBrowserIdentity: AccountBrowserIdentityCapability = {
  canObserve: ({ siteType }) => siteType === SITE_TYPES.SUB2API,
  observe({ origin }) {
    if (getSub2ApiBrowserSessionDeployment(origin)) {
      const session = getSub2ApiDocumentCookieBearerSession()
      const observed = session?.describe()
      if (!observed) return null
      return {
        sessionKey: observed.id,
        cacheResult: false,
        async verify() {
          const current = session?.describe()
          return current?.id === observed.id ? current.userId : null
        },
      }
    }
    const { token, expiresAt } = readSub2ApiBrowserToken()
    if (!token) return null
    return {
      sessionKey: token,
      expiresAt,
      async verify(read) {
        // https://github.com/Wei-Shaw/sub2api: auth/me is bearer-authenticated.
        // Expired sessions are left for the website to refresh itself.
        // Split-origin deployments answer auth/me on their API origin, so the
        // dashboard origin the session was read from is not the request base.
        const body = await read({
          url: `${resolveDeploymentApiOrigin(origin)}${SUB2API_AUTH_ME_ENDPOINT}`,
          headers: { Authorization: `Bearer ${token}` },
        })
        return body?.code === 0 && isRecord(body.data) ? body.data.id : null
      },
    }
  },
}
