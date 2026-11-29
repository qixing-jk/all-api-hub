# Refable AI account-site integration

Protocol observations were collected from the Refable console and Chromium extension origins on 2026-10-28/29. The group editor and catalog display were compared with the native console again on 2026-11-29.

## Scope and ownership

Refable (`refable.ai`) is a hosted, closed-source multi-protocol AI gateway with
its own console, account API and native key management. It is **not** a New API /
One API / Sub2API derivative: `/api/auth/*` uses a JWT access/refresh pair with
single-use rotation, the console identity is a numeric `id` + `uuid`, and the key
API is bearer-only with per-group billing modes. No managed-site/gateway support
is implied.

Registration: one account-only site type `refable`, dedicated adapter
family `Refable`, protocol owner `src/services/apiService/refable/`, account
capabilities in `src/services/apiAdapters/refable/`.

## Domains and roles

| Origin | Role | Evidence |
| --- | --- | --- |
| `https://refable.ai` | Console, session, and **all** account API routes (`/api/*`). Saved account origin. | observed requests on `/user*` |
| `https://api.refable.ai/v1` | Inference (OpenAI-compatible). Console header shows this as the account's Base URL. | `/api/keys` bundle literal `https://api.refable.ai/v1`; `GET /v1/models` 200 with `sk-` key, 401 `invalid_api_key` without |
| `https://docs.refable.ai` | Not resolvable from this network (fetch failed). Not an account origin. | probe 2026-10-28 |

`www.refable.ai` and `api.refable.ai/api/*` are not console endpoints. No regional
or alternate console alias was discovered in the console, `Integrations` page or
`/api/public/config`. Domain discovery is therefore **incomplete**: no official
docs site was reachable to confirm a canonical list.

## Authentication

Observed credential contract (all verified live):

- `POST /api/auth/refresh`
  - Body `{}` + **browser cookie** `tg_refable_refresh` (HttpOnly, Secure,
    SameSite=Lax, `domain=refable.ai`, `path=/`, 7-day expiry, 255-char JWT
    `{sub,role,typ:"refresh",ver,jti,iat,exp}`) → 200
    `{code:1,data:{access_token,refresh_token}}`.
  - Body `{refresh_token}` with `credentials: "omit"` → 200, same shape:
    refresh is **stateless** and does not require the cookie.
  - Every successful call **rotates** the refresh token (new `jti`) and the
    browser cookie is updated from the response. Replaying the consumed token →
    401 `{code:0,message:"Refresh token 已被使用或失效",error_key:"auth.sessionInvalid"}`.
    Garbage token → 401 `"Refresh token 无效或已过期"`. Empty body + no cookie →
    400 `"缺少 refresh_token"`.
- `POST /api/auth/logout` exists (`{refresh_token?}`); `POST /api/auth/signup`,
  `/verify-email`, `/resend-code`, `/auth/login`, `/auth/{provider}/url`,
  `/auth/{provider}/callback` complete the auth surface. `GET /api/auth/me`
  exists. `PUT /api/auth/password`, `POST /api/auth/restore/request|confirm`,
  `POST /api/auth/check-email` also exist (Account/SignIn/Restore chunks).
- Access token: JWT `{sub,role,typ:"access",ver,jti,iat,exp}`, `exp - iat = 7200`
  (2 hours). Sent as `Authorization: Bearer <token>`; required by every
  `/api/*` account route (cookie alone returns 401 `未登录`).
- Console client storage: `localStorage["refable-auth"] = {accessToken, user}`
  only. `refresh_token` is **deliberately stripped** from localStorage by the
  site (`pick: ["accessToken","user"]`), so the page never exposes the refresh
  token. It lives only in the HttpOnly cookie.
- An `sk-…` API key (35 chars) authenticates **inference only**:
  `GET https://api.refable.ai/v1/models` → 200. The same key against
  `/api/auth/me` and `/api/keys` → 401 `"Token 无效"`. Inference keys are not
  console credentials.

### Decision: browser Cookie session is the default and only supported method

Rejected alternatives and why:

- **Stored refresh token (Sub2API-style rotation).** Technically possible (the
  refresh is stateless and the extension can read HttpOnly cookies through the
  `cookies` permission), but rotation is single-use and shared with the website:
  consuming the token from the extension immediately invalidates the cookie the
  website itself relies on, forcing the user to log in again. That is a
  destructive side effect on a shared credential, so it is not implemented.
  Consequence: the extension must never replay or rotate the console's refresh
  token on its own.
- **Stored access token only.** 2-hour lifetime with no readable renewal
  credential; not sustainable.
- **Inference `sk-` key.** Cannot read identity, balance or keys.

Therefore `productProfile.auth` uses `usesBrowserCookieSession: true`,
`allowedAuthTypes: [Cookie]`, `defaultAuthType: Cookie`, and `supportsStoredCookie: false`.

**Transport constraint (verified, must be preserved):** the extension must call
`POST /api/auth/refresh` with `credentials: "include"` and let the **browser**
store the rotated `Set-Cookie`. Verified from a `chrome-extension://` page origin
with the real session: the rotated cookie matched the refresh token in the response,
so the website's own session stays valid. This is the opposite of the Cubence/
FoxCode pattern — do **not** install a DNR Cookie-header override for this
origin, because that path sends `credentials: "omit"` with an explicit `Cookie`
header and would consume the website's single-use refresh token **without**
updating the browser jar, silently logging the user's website out.

Per operation the adapter mints one access token by refreshing with the ambient
cookie, then sends `Authorization: Bearer <access_token>` for every other call.
MV3 extension pages holding the host permission are exempt from CORS, and every
probe row below returned its real JSON body from the extension origin despite the
response carrying no `Access-Control-Allow-Origin` (the site sets
`Access-Control-Allow-Credentials: true` and `Vary: Accept-Encoding, Origin`).

Acquisition is fully automatic: no manual token/cookie paste is required. A
per-account Cookie import is **not** offered (it would reintroduce the rotation
conflict); recovery is "sign in to refable.ai again".

## Read-only verification matrix (2026-10-29)

All rows below were read live from the console origin, and the starred rows were
re-verified from a `chrome-extension://` page origin with the real access token
(`probe-ext-auth-real`), which is what the extension actually does.

| Operation | Endpoint | Result |
| --- | --- | --- |
| Public config / feature switches | `GET /api/public/config` | 200 `{code:1,data:{features,oauth,social,turnstile,currency}}` |
| Identity | `GET /api/auth/me` *(starred)* | 200 `{id:number,uuid,email,username,avatar,balance:"0.000000",used_amount:"0.000000",status:1}` |
| Account detail | `GET /api/account` | 200 adds `group_id`, `ip`, `last_login_at`, `linked_accounts[]`, `has_password` |
| 30-day usage | `GET /api/usage/summary?range=30d&tz=%2B08:00` *(starred)* | 200 `{range,totals:{requests,tokens,cache_read_tokens,cache_write_tokens,cost,avg_ms},rpm,series[],tz_offset_minutes}` |
| Per-model usage | `GET /api/usage/by-model?range=today&tz=…` | 200 `data: []` |
| Request logs | `GET /api/usage/logs?page=1&size=30` | 200 `{list,total,page,size,summary}` |
| Log filters | `GET /api/usage/log-filters` | 200 `{models,keys}` |
| Key inventory | `GET /api/keys?size=50` *(starred)* | 200 `{list,total,page,size}` |
| Key options | `GET /api/keys/options` | 200 `{models[70],groups[8],models_by_group}` |
| Model catalog | `GET /api/models/available`, `GET /api/models` | 200 `{list,count,updated_at}` with `input_price/output_price/cache_price/cache_write_price` per M tokens |
| Invitation | `GET /api/invite` *(starred)* | 200 `{code,invite_url,stats}` |
| Announcements | `GET /api/notices?page=1&size=20` *(starred)* | 200 `{list:[{id,title,content,priority,scope,starts_at,created_at}],total,…}` |
| Notification state | `GET /api/notifications` | 200 `{notices:{unread,read_id,latest_id,latest},tickets:{unread}}`; read mark is `POST /api/notifications/notices/read` |
| Check-in status | `GET /api/checkin/status` | 200 `{enabled:false,checked_in_today:false,streak:0,today_reward:null}` |
| Status page | `GET /api/status` | 200 components + `uptime_history` |
| Public stats | `GET /api/public/stats` | 200 `{models,users,tokens_30d,uptime_90d}` |
| Billing presets/orders | `GET /api/billing/presets`, `/api/billing/orders` | 200 |
| Subscription plans | `GET /api/billing/plans`, `/api/billing/subscription` | 403 `{code:0,message:"该功能当前未开放",error_key:"featureDisabled"}` |
| Channel status | `GET /api/status/channels` | 403 `featureDisabled` |
| Single key detail | `GET /api/keys/{id}` | 404 `Route GET:/keys/{id} not found` — **no detail route** |
| Redeem | `GET/POST /api/redeem` | 404 (no redemption route in the app) |
| Account-scoped announcements | e.g. `/api/me/notices` | not present; announcements are site-wide only |

## Key management contract (verified with a disposable key)

Created `aah-probe-disposable` on group 43, then renamed, disabled and deleted it;
inventory returned to 0. No user key was touched.

- **Create** `POST /api/keys` → 201 `{code:1,message:"创建成功（请立即保存，此后无法再次查看）",data:{…record,raw_key:"sk-…"}}`.
  Body observed from the site bundle: `{name?, models: string[], quota_limit: number|null,
  rpm_limit: number, concurrency_limit: number, ip_whitelist: string, group_id: number|null,
  expires_at: ISO|null}`. The site also sends `cf-turnstile-response` **only when
  `turnstile.scopes.apiKey` is true**; live config has `scopes.apiKey: false`, so
  no challenge is attached and creation succeeds without a token.
- **`raw_key` is one-time**: it appears only in the create response. The list rows
  expose `key_prefix` only — **masked inventory, no reveal endpoint**.
- **List** `GET /api/keys?size=50` → rows `{id,name,key_prefix,status,group_id,group_name,
  group_multiplier,group_billing_mode,models,quota_limit,used_amount,rpm_limit,
  concurrency_limit,ip_whitelist[],expires_at,last_used_at,created_at}`.
  `quota_limit: null` = unlimited; `used_amount` is a decimal **USD string**;
  `ip_whitelist` is an array in reads but a newline/comma string on write.
- **Update** `PUT /api/keys/{id}` with only `{name}` succeeded and left `group_id`,
  `quota_limit`, `rpm_limit`, `concurrency_limit`, `expires_at`, `status` and
  `models` unchanged — **partial update, not a whole-record replace**. The site's
  submit always sends name, models, quota_limit, rpm_limit, concurrency_limit,
  ip_whitelist, group_id and conditionally `expires_at`; `expires_at` is omitted
  when the form stays on "keep", which preserves the current expiry.
- **Status** `PUT /api/keys/{id} {status}` — `1` active, `2` disabled. The site's
  toggle also uses PUT.
- **Delete** `DELETE /api/keys/{id}` → 200 `{code:1,message:"删除成功",result_key:"deleted"}`.
  A repeated delete → 404 `key.notFound`. (One first attempt answered HTTP 500
  `Internal server error`; the immediate retry succeeded and the record was gone.
  Treat 5xx on delete as *uncertain*, read back, and never blind-replay.)
- **Bulk** `POST /api/keys/bulk` `{action:"revoke"|"disable", ids:[…]}` → `{affected}`.

Native editor fields (labels read from the site bundle `locales-*`):
name, billing/model group (`group_id`, "Billing group"), allowed models
(`models`, empty = all), quota (`quota_limit`, null = unlimited), RPM,
concurrency, IP whitelist, expiry (`never|7d|30d|90d|keep`). `group_billing_mode`
is `token` or `per_request`; `per_call` prices come from `keys/options.groups`.

## WAF / network observations

- `curl` and Node (non-browser TLS) get Cloudflare **403 "Attention Required"**
  for every `refable.ai/api/*` request regardless of UA/`sec-ch-ua`. Only browser
  contexts work; a plain server-side probe cannot establish this deployment.
- From a `chrome-extension://` origin, anonymous `GET /api/public/config` and
  bearer-authenticated account reads returned **200** with correct JSON, and
  `credentials:"include"` refreshes sent the HttpOnly cookie successfully. So the
  console API is reachable from extension pages given the host permission.
- **Burst sensitivity (unresolved):** rapid-fire bursts of `/api/*` from the
  extension origin intermittently produced Cloudflare HTML 403 responses, and
  several burst probes hung until the CLI call timed out; the same paced
  (≈1.5 s apart) sequence returned 200/401 correctly. This is unresolved and is
  recorded as a risk: the adapter should keep requests sequential, and a
  Cloudflare HTML body must surface as a transport failure rather than being
  parsed as a console envelope. Re-verify with paced live runs before claiming
  stable background polling.

## Capability dispositions

| Capability | Disposition | Reason |
| --- | --- | --- |
| Onboarding / detection | Adapted | Detects and saves via the ambient console session; no manual credential. |
| Identity, balance, today's usage | Adapted | `/api/auth/me` + `/api/account` + `/api/usage/summary?range=today`. |
| Usage history (logs, by-model) | Adapted | `/api/usage/logs`, `/api/usage/by-model`. |
| Native key CRUD + editor fields | Adapted | See key contract above; one-time secret, no reveal route. |
| Model catalog + prices | Adapted | `/api/models/available` (account-scoped) and `/api/models` (public). |
| Invitation link | Adapted | `/api/invite`. |
| Announcements | Adapted | Site-wide notices from `/api/notices`. |
| Check-in | Upstream disabled | `features.checkin:false`, `/api/checkin/status` `enabled:false` on this deployment. |
| Subscription / plans | Upstream disabled | `/api/billing/plans` 403 `featureDisabled`. |
| Redemption | Upstream unsupported | No `/api/redeem` route; only paid recharge. |
| Recharge / orders / epay | Deferred | Real payment flow, no automated write is appropriate. |
| Team, discussion, tickets, migration, playground, generation | Deferred | Console-only product flows outside the account-adaptation scope. |
| Managed site / channels | N/A | Account-only provider; `/api/status/channels` is feature-disabled. |

## Console routes (SPA, extracted from the entry bundle)

`/signin`, `/signup`, `/user` (overview), `/user/keys`, `/user/usage`,
`/user/models`, `/user/errors`, `/user/status`, `/user/announcements`,
`/user/invite`, `/user/recharge`, `/user/subscription`, `/user/account`,
`/user/tickets`, `/user/access` (tool setup guide), plus feature-disabled
`/user/team|discussion|migration|playground|images|videos|generate|chat`.

Definition route mapping: `loginPath: "/signin"`, `usagePath: "/user"`,
`adminCredentialsPath: "/user/keys"`, `pricingPath: "/models"`,
`checkInPath: null` (feature disabled), `redeemPath: null`,
`accessTokenPath: null` (no manual credential), `siteAnnouncementsPath:
"/user/announcements"`.

## Billing, usage and editor behavior

- Refable reports balance, settled usage and key budgets in USD. Retain exact decimal values and source evidence. A missing charge remains unavailable. An unlimited key has no finite remaining amount.
- Use the system IANA time zone for local day boundaries and pass the numeric offset to Refable's usage API.
- The billing-group selector shows the provider's descriptions, token or per-request pricing and recent request outcomes. Use reported samples in chronological order and leave empty histories empty. Keep the group ID as the saved value. Native samples observed on 2026-11-29 had `per_call.unpriced: 0`; the console's presentation for partially priced groups remains unverified.
- Refable supplies an optional catalog CNY rate in `/api/public/config` under `currency.cnyRate`. The model list and comparison prefer it for display, with the configured account rate as fallback. Saved account rates are retained.

## Validation boundary

The initial live investigation verified browser cookie rotation, account reads and a disposable key lifecycle. Controlled extension tests cover onboarding, refresh after closing the console tab, and native key create and edit. Authenticated acceptance of the final extension build requires an independent Refable sign-in in the isolated browser profile. Copying the daily browser's single-use refresh cookie would invalidate one profile's session on rotation. Firefox and Safari remain unverified.

The local branch review and raw captures live under this feature directory. They include private browser evidence and stay local.
