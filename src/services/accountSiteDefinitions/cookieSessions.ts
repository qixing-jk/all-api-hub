import { GENERIC_SESSION_COOKIE_NAME } from "~/utils/browser/cookieString"
import { tryParseHttpUrl } from "~/utils/core/urlParsing"

import {
  CUBENCE_WEB_ORIGIN,
  DAHL_WEB_ORIGIN,
  DAYA_WEB_ORIGIN,
  EMRANK_WEB_ORIGIN,
  FOXCODE_WEB_ORIGIN,
  getGptGodConsoleOrigin,
  GPTGOD_WEB_ORIGIN,
  KRILL_WEB_ORIGIN,
  NOFXONE_WEB_ORIGIN,
  ROUTERPARK_SESSION_COOKIE_NAME,
  ROUTERPARK_WEB_ORIGIN,
  SITE_TYPES,
  WEIWAN_ORIGINS,
  WORKBUDDY_WEB_ORIGIN,
} from "./identifiers"

/** Shared by console requests and account import/save. Never match a login name globally. */
export const CONSOLE_COOKIE_SESSIONS = {
  [SITE_TYPES.CUBENCE]: {
    siteType: SITE_TYPES.CUBENCE,
    origin: CUBENCE_WEB_ORIGIN,
    loginCookieName: "token",
  },
  [SITE_TYPES.DAHL]: {
    siteType: SITE_TYPES.DAHL,
    origin: DAHL_WEB_ORIGIN,
    loginCookieName: "dahl_session",
  },
  [SITE_TYPES.DAYA]: {
    siteType: SITE_TYPES.DAYA,
    origin: DAYA_WEB_ORIGIN,
    loginCookieName: "daya_sid",
  },
  [SITE_TYPES.EMRANK]: {
    siteType: SITE_TYPES.EMRANK,
    origin: EMRANK_WEB_ORIGIN,
    loginCookieName: "__Host-gateway_session",
  },
  [SITE_TYPES.FOXCODE]: {
    siteType: SITE_TYPES.FOXCODE,
    origin: FOXCODE_WEB_ORIGIN,
    loginCookieName: "auth_token",
  },
  [SITE_TYPES.GPTGOD]: {
    siteType: SITE_TYPES.GPTGOD,
    origin: GPTGOD_WEB_ORIGIN,
    loginCookieName: "EGG_SESS",
    companion: "EGG_SESS.sig",
  },
  [SITE_TYPES.KRILL]: {
    siteType: SITE_TYPES.KRILL,
    origin: KRILL_WEB_ORIGIN,
    loginCookieName: "krill_jwt",
  },
  [SITE_TYPES.NOFXONE]: {
    siteType: SITE_TYPES.NOFXONE,
    origin: NOFXONE_WEB_ORIGIN,
    loginCookieName: "__Secure-better-auth.session_token",
  },
  [SITE_TYPES.ROUTERPARK]: {
    siteType: SITE_TYPES.ROUTERPARK,
    origin: ROUTERPARK_WEB_ORIGIN,
    loginCookieName: ROUTERPARK_SESSION_COOKIE_NAME,
  },
  [SITE_TYPES.WORKBUDDY]: {
    siteType: SITE_TYPES.WORKBUDDY,
    origin: WORKBUDDY_WEB_ORIGIN,
    loginCookieName: GENERIC_SESSION_COOKIE_NAME,
  },
} as const

export const XIAOEN_SESSION_COOKIE_NAME = "auth_token"

export const PMPLAN_SESSION_COOKIE_NAME = "pmplan_session"

export type WeiwanOrigin = (typeof WEIWAN_ORIGINS)[number]
export const WEIWAN_SITE_IDS: Readonly<Record<WeiwanOrigin, string>> = {
  "https://weiwan.me": "qiyu",
  "https://mujian.online": "mujian",
  "https://manliao.cyou": "manliao",
}

/** Each storefront uses its own customer Cookie on the verified deployment. */
export function weiwanLoginCookieName(origin: WeiwanOrigin) {
  return `storefront_${WEIWAN_SITE_IDS[origin]}_customer`
}

export type ConsoleCookieCredential = {
  origin: string
  loginCookieName: string
  companion?: string
}

/** Parse an HTTP(S) session URL without accepting embedded credentials. */
export function parseConsoleCookieUrl(url: string | undefined) {
  const parsed = tryParseHttpUrl(url)
  if (parsed && !parsed.username && !parsed.password) return parsed
}

/** Resolve exact console names without granting access to that origin. */
export function getAccountCookieCredential(
  siteType: string | undefined,
  url: string,
): ConsoleCookieCredential | undefined {
  const parsed = parseConsoleCookieUrl(url)
  if (!siteType || !parsed) return
  if (siteType === SITE_TYPES.PMPLAN)
    return {
      origin: parsed.origin,
      loginCookieName: PMPLAN_SESSION_COOKIE_NAME,
    }
  if (siteType === SITE_TYPES.XIAOEN)
    return {
      origin: parsed.origin,
      loginCookieName: XIAOEN_SESSION_COOKIE_NAME,
    }
  if (siteType === SITE_TYPES.WEIWAN) {
    const origin = WEIWAN_ORIGINS.find((value) => value === parsed.origin)
    if (origin)
      return { origin, loginCookieName: weiwanLoginCookieName(origin) }
    return
  }
  if (siteType === SITE_TYPES.GPTGOD) {
    const origin = getGptGodConsoleOrigin(parsed.origin)
    return origin ? { ...CONSOLE_COOKIE_SESSIONS.gptgod, origin } : undefined
  }
  const session =
    CONSOLE_COOKIE_SESSIONS[siteType as keyof typeof CONSOLE_COOKIE_SESSIONS]
  if (session?.origin === parsed.origin) return session
}
