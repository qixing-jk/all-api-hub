# TeamoRouter live evidence index

Captured 2026-10-28 from an authenticated Edge session. Personal identifiers (email, `user_id`, org id,
membership id, invite code) are redacted; response shapes are unchanged.
Raw artifacts in `artifacts/` (git-ignored). Secrets are redacted everywhere.

## Transport

- Console app: Next.js (App Router) at `https://teamorouter.com`; `X-Powered-By: Next.js`,
  `Server: nginx/1.24.0`.
- Every `/api/*` and `/v1/*` path below is served by the same gateway origin as the
  console; `api.teamorouter.com` returns the identical API (only `/` 301s to
  `https://teamorouter.cn/`).
- CORS preflight on `/v1/...` answers `Access-Control-Allow-Origin: *`,
  `Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS`,
  `Allow-Headers: authorization | x-api-key | content-type` (echoed per request).

## Auth credentials observed

| Credential | Storage | Shape | Lifetime |
| --- | --- | --- | --- |
| Console bearer | `localStorage["teamo.router.auth.token"]` (raw string) | HS256 JWT, `iss=teamo-token-service`, `sub=u-…`, claims `iat`/`exp` only | `exp - iat = 2 592 000 s` (30 days) |
| Inference API key | user-managed, shown once at creation | `sk-teamo-…` | no expiry field in list/create payloads; revoked explicitly |
| Cached user | `localStorage["teamo.router.auth.user"]` | `{userId, username, registerTime, registerUrl, …}` | client cache only |

Both credentials authenticate the same account surface (verified below). No refresh
endpoint exists in the shipped chunks (`refresh_token` appears only in a telemetry
redaction denylist); expiry of the console JWT requires a new interactive login.

## Verified requests (console bearer)

```
GET /api/user/me
200 {"user_id":"u-<redacted>","last_login_time":1793110595,
     "last_login_source":"google","username":"<redacted>@example.com",
     "email":"<redacted>@example.com","register_time":1793110595,
     "register_url":"teamorouter.com","…":"…"}

GET /v1/orgs/current
200 {"code":"ok","message":"ok","data":{"current_org":{"org_id":"<orgId>",
     "name":"…的组织","membership_id":"<membershipId>","role":"admin",
     "permissions":["member_manage","department_manage","budget_manage",
                    "billing_manage","api_key_manage","usage_export","verification_submit"],
     "verification_status":"unverified","created_by_user_id":"u-…"}},
     "request_id":"…"}

GET /v1/billing/me/balance?org_id=<orgId>
200 {"code":0,"message":"success","data":{"user_id":"org:<orgId>",
     "total_balance":"0.00000000","frozen_balance":"0.00000000",
     "available_balance":"0.00000000","lifetime_spent":"0.00000000",
     "status":"ACTIVE","totalBalance":0,"frozenBalance":0,"availableBalance":0,
     "lifetimeSpent":0,"currency":"USD","expired_time_deadline":1793189737}}

GET /v1/orgs/<orgId>/api-keys?page_size=100&status=active
200 {"code":"ok","data":{"items":[{"api_key_record_id":430382,
     "key_id":"ak-5970ccd9c9214559a9d37ad5ff666480","key_prefix":"sk-teamo-9331ef4",
     "name":"1","status":"revoked","issued_at":"2026-10-27T22:25:09+08:00",
     "last_used_at":null,"owner_email":"…","owner_membership_id":"<membershipId>",
     "owner_user_id":"u-…","department_id":null,"department_name":null}],
     "page":1,"page_size":100,"total_count":2,"total_pages":1}}

GET /v1/billing/me/transactions?page=1&page_size=3&category=usage&org_id=<orgId>
200 {"code":0,"data":{"transactions":[],"page":1,"page_size":3,
     "total_count":0,"total_pages":0}}      (same envelope for category=purchase)

GET /v1/orgs/<orgId>/usage/summary
200 {"code":"ok","data":{"daily":[],"models":[],"total_cache_creation_tokens":0,
     "total_cache_read_tokens":0,"total_cached_input_tokens":0,
     "total_completion_tokens":0,"total_cost":"0.00000000","total_prompt_tokens":0}}

GET /v1/billing/me/model-discount-caps
200 {"code":0,"data":{"user_id":"u-<redacted>","claude":"10.0","gpt":"10.0","gemini":"10.0",
     "minimum_fold":"0.0","routing_strategy":"custom_discount",
     "minimum_fold_enabled":false,…}}

GET /api/referrals/summary
200 {"invite_code":"<inviteCode>","invite_url":"https://teamorouter.com/share?i=<inviteCode>",
     "invite_message":"…","total_invited_users":0,"total_reward_amount_usd":0.0,
     "total_reward_count":0,"available_reward_amount_usd":0.0,"reward_rate":0.05,
     "first_reward_rate":0.1,"repeat_reward_rate":0.05,"invitee_reward_cap_usd":999.0}

GET /v1/models/pricing        (no auth required)
200 {"models":[{"id":"gpt-6.1-terra","display_name":"GPT 6.1 Terra","owned_by":"openai",
     "billing_mode":"token","context_window":1000000,
     "cost":{"input":0.171,"output":0.855,"cached_input":0.00855,…},
     "list_cost":{"currency":"USD","input":1.0,"output":5.0,…},
     "discount_rate":0.171,"suppliers":["openai","azure"],…}]}
```

Key creation/revocation (originally tested with the console bearer, then repeated with
an `x-api-key` credential; both succeed):

```
POST /v1/orgs/<orgId>/api-keys            body {"name":"…"}
200 {"code":"ok","data":{"api_key":"sk-teamo-…",     ← only occurrence of plaintext
     "api_key_record":{"api_key_record_id":432924,"key_id":"ak-…",
                       "key_prefix":"sk-teamo-…","name":"…","org_id":"<orgId>",
                       "owner_membership_id":"<membershipId>","status":"active"}}}

POST /v1/orgs/<orgId>/api-keys            body {}                 → 200 but code
     "invalid_request", "name must not be empty"  (HTTP 200, error in envelope)

POST /v1/orgs/<orgId>/api-keys/{api_key_record_id}/revoke   body {}
200 {"code":"ok","data":{"api_key_record_id":…,"revoked":true,
     "revoked_at":"2026-10-28T20:40:53+08:00"}}
     repeat of the same call is idempotent (same revoked_at)
     unknown id → 404 {"code":"not_found","message":"api key not found"}

GET /v1/orgs/<orgId>/api-keys/{id}        → 404 404 page not found
     (no single-key detail route exists; the list is the only inventory)
```

Error envelopes:

```
missing auth  → 401 {"error":{"message":"Missing auth credential. Provide x-api-key:
                    sk-teamo-* or Authorization: Bearer <token>.",
                    "type":"missing_auth_credential","code":401,"details":null},
                    "trace_id":"…"}
bad key       → 401 {"error":{"message":"此 API Key 格式不完整，可能在复制时有所遗漏。…",
                    "type":"invalid_api_key","code":401,
                    "details":{"credential_source":"x-api-key"}},"trace_id":"…"}
unknown route → 404 {"error":{"message":"No gateway route matched this request path.",
                    "type":"route_not_found","code":404,"details":null},"trace_id":"…"}
org mismatch  → 403 {"code":403,"message":"organization identity does not match",
                    "request_id":"…"}     (/v1/billing/me/api-key-counts)
```

## Credential matrix (observed)

| Operation | console JWT | `sk-teamo-*` key |
| --- | --- | --- |
| `GET /api/user/me` | 200 | 200 |
| `GET /v1/orgs`, `/v1/orgs/current` | 200 | 200 |
| balance / transactions / usage summary | 200 | 200 |
| `GET /v1/orgs/{id}/api-keys` | 200 | 200 |
| `POST /v1/orgs/{id}/api-keys` (create, plaintext returned) | 200 | 200 |
| `POST /v1/orgs/{id}/api-keys/{id}/revoke` | 200 | 200 |
| `GET /api/referrals/summary` | 200 | 200 |
| `GET /v1/models` (inference catalog) | 200 | 200 |

Cross-org probe: `GET /v1/billing/me/balance?org_id=999999` with a valid key returns
`200` with a synthetic `user_id:"org:999999"` and all-zero balances — the gateway does
**not** validate the org id against the credential. The integration must therefore take
the org id from `/v1/orgs/current` and never accept a user-supplied org for reads.

## Site feature survey

- Dashboard tabs: Billing (wallet balance, purchase history, billing detail), Routing
  (discount caps), API Keys, Usage, Cost, Members, Budgets, Verification.
- Wallet: USD, prepaid top-up (Stripe / Alipay / OKX / Payssion / Plisio / USDT /
  wire transfer); promo "bonus credits" campaigns (current: +10% top-up until Nov 3).
  `expired_time_deadline` is present in the balance payload; the account had
  `0.00000000` available, `0` lifetime spend.
- Keys: name-only creation, masked `key_prefix` inventory, revoke (keeps the record),
  per-key `request_used`/`request_count`, no expiry, no plaintext reveal.
- Usage: per-org token/cost summary by day and model; per-request billing
  transactions by model.
- Referral: invite code `<inviteCode>`, invite URL `https://teamorouter.com/share?i=…`,
  cashback rates (5% recurring / 10% first), payout account and withdrawal flows exist
  in the console (not in scope here).
- No check-in / daily sign-in feature exists in the console (grep of shipped chunks for
  `check-in`, `签到`, `checkin` finds only unrelated prose). Bonus credits arrive through
  top-up campaigns, not daily attendance.
- No redemption-code entry flow in the dashboard (vouchers appear only as an excluded
  payment category in promo copy).
- Announcements: `/api/announcement-center/feed` (site-wide notice center).

## Domains discovered

| Origin | Role | Evidence |
| --- | --- | --- |
| `https://teamorouter.com` | Canonical console + account API + gateway | homepage, docs, dashboard |
| `https://teamorouter.cn` | Same Next.js build (identical chunk hashes) and same gateway API; `…/api/user/me` and `…/v1/models` answer the same 401 envelope | direct probe |
| `https://www.teamorouter.com` | 301 → apex | direct probe |
| `https://api.teamorouter.com` | Same gateway API for `/v1/*` and `/api/*`; `/` 301 → `https://teamorouter.cn/`; documented OpenAI-compatible base URL `https://api.teamorouter.com/v1` | docs page + probe |
| `https://docs.teamorouter.com` | does not resolve | probe |

This initial capture did not establish credential equivalence between `.com` and
`.cn`. The later credentialed probe recorded in `spec.md` confirmed it; these
response samples retain their original capture date.

## Site type observations

- Not New API / One API: `/api/status` → `route_not_found`; envelopes are
  `{code,message,data,request_id}` / `{error:{…},trace_id}`.
- The console is a white-label Next.js template (`moyiapi-ui` brand config alongside
  `teamorouter`, `ccSwitchPreset` feature flag); branding therefore cannot be used as a
  detection signal.
- Provider advertises first-class CC Switch / Claude Code / Codex client support and a
  `sk-teamo-*` key prefix.
