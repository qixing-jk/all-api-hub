import { SITE_TYPES } from "~/constants/siteType"
import {
  CUBENCE_WEB_ORIGIN,
  FREEMODEL_WEB_ORIGIN,
  GPTGOD_WEB_ORIGIN,
  KRILL_WEB_ORIGIN,
  NOFXONE_WEB_ORIGIN,
  REFABLE_WEB_ORIGIN,
  SHAREDCHAT_WEB_ORIGIN,
  WORKBUDDY_WEB_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"

export const consoles = [
  {
    site: SITE_TYPES.CUBENCE,
    origin: CUBENCE_WEB_ORIGIN,
    cookie: "token",
    path: "/api/v1/auth/me",
    profile: (id: number) => ({
      user: {
        id,
        active: true,
        username: "member",
        normal_balance: 1000000,
        charity_balance: 0,
      },
    }),
  },
  {
    site: SITE_TYPES.KRILL,
    origin: KRILL_WEB_ORIGIN,
    cookie: "krill_jwt",
    path: "/api/auth/me",
    profile: (id: number) => ({
      success: true,
      data: { id, email: "member@example.org", enterprise_memberships: [] },
    }),
  },
  {
    site: SITE_TYPES.GPTGOD,
    origin: GPTGOD_WEB_ORIGIN,
    cookie: "EGG_SESS",
    path: "/api/user/info",
    profile: (id: number) => ({
      code: 0,
      data: {
        uid: id,
        email: "member@example.org",
        tokens: 42,
        checkin: false,
      },
    }),
  },
  {
    site: SITE_TYPES.WORKBUDDY,
    origin: WORKBUDDY_WEB_ORIGIN,
    cookie: "session",
    path: "/console/account",
    profile: (id: number) => ({ code: 0, data: { uid: id, type: "personal" } }),
  },
  {
    site: SITE_TYPES.FREEMODEL,
    origin: FREEMODEL_WEB_ORIGIN,
    cookie: "session",
    path: "/api/auth/me",
    profile: (id: number) => ({ user: { id, name: "member" } }),
  },
  {
    site: SITE_TYPES.SHAREDCHAT,
    origin: SHAREDCHAT_WEB_ORIGIN,
    cookie: "session",
    path: "/frontend-api/getme",
    profile: (id: number) => ({
      code: 1,
      data: { id: String(id), name: "member" },
    }),
  },
  {
    site: SITE_TYPES.NOFXONE,
    origin: NOFXONE_WEB_ORIGIN,
    cookie: "__Secure-better-auth.session_token",
    path: "/api/auth/get-session",
    profile: (id: number) => ({
      session: { userId: String(id) },
      user: { id: String(id), name: "member" },
    }),
  },
  {
    site: SITE_TYPES.REFABLE,
    origin: REFABLE_WEB_ORIGIN,
    cookie: "",
    path: "/api/auth/me",
    profile: (id: number) => ({
      code: 1,
      data: { id, username: "member", balance: "2", used_amount: 0 },
    }),
  },
]
export type ConsoleCase = (typeof consoles)[number]

/** Synthetic dashboard responses for the registered console protocols. */
export function dashboard(path: string) {
  switch (path) {
    case "/api/subscription":
      return {
        success: true,
        data: { credit_balance_usd: 3, subscriptions: [] },
      }
    case "/billing/meter/get-user-resource-summary":
      return { code: 0, data: { TotalCredits: 0 } }
    case "/api/billing":
      return { creditCents: 500, signupCreditCents: 0 }
    case "/api/usage":
      return {}
    case "/frontend-api/vibe-code/quota":
      return {
        code: 1,
        data: { codex: { currentUsage: { totalRequests: 3 } } },
      }
    case "/api/auth/refresh":
      return { code: 1, data: { access_token: "fixture" } }
    case "/en/dashboard":
      return '<div data-slot="card"><div data-slot="card-description">Remaining points</div><div data-slot="card-content"><p>$38 points</p></div></div>'
    default:
      return undefined
  }
}
