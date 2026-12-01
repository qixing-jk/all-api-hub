# MidCode account-site integration

[Site support request #1186](https://github.com/qixing-jk/all-api-hub/issues/1186) reports failed detection while signed in and requests balance refresh, key management and model pricing. Protocol investigation is current through 2026-11-29.

## Scope and site boundary

MidCode is an account-only site type, `midcode`, with a dedicated `Midcode`
adapter family. The upstream FanAPI console uses bare `/api/user/*` responses,
HTTP errors with `{error}`, JWT sessions and 64-hex API keys. New API's
`/api/status`, `/api/user/self` and `/api/user/token` protocols do not apply.
OpenAI-compatible inference alone does not establish console compatibility.

Historical protocol verification established `midcode.cc`, `www.midcode.cc`
and `ai.midcode.cc` as aliases sharing account credentials. The current live
acceptance uses `https://midcode.cc`. The notice's `ai.midaccs.com` and
`www.midaccs.com` backup hosts were unreachable during investigation and remain
unregistered; `midaccs.com` is an external card shop. No managed-site capability
is advertised.

## Authentication and identity

An existing inference API key is the preferred durable credential: the native
middleware accepts it for the whole `/api/user/*` account surface. Console JWTs
from `localStorage["token"]` also support account and key management, but expire
and have no verified refresh endpoint. Cookie-only authentication was rejected.
The integration stores an API key and optional console JWT in the existing
atomic account-credential field. A console-only import remains usable until
expiry. No password storage, silent key issuance or automatic fallback to a
different account/session is introduced.

Ordinary detection extracts the website session and verifies its profile.
Re-detection after a new login prefers the newly observed JWT, preserves an
existing API key, and verifies that both belong to the same identity. Refresh,
redemption, key management and personalized catalog requests verify the saved
provider identity before exposing account data or performing a write.

Key creation requires the user's model-group selection; defaults deliberately
hand off to the editor. A missing key is acquired through the native console
or the extension's explicit key editor, not silently during onboarding.

## Adapted behavior

| Surface | Contract and boundary |
| --- | --- |
| Balance | `/api/user/balance`: `balance_credits / 1,000,000` is native CNY. Preserve spendable credit as a canonical balance position. `balance_cny` is a cross-check, not another asset. |
| Today usage | `/api/user/stats` reports net consumption after refunds. It may be negative after a cross-day refund; retain the signed CNY amount. Parse daily request counts and `/api/user/stats/tokens` in the Asia/Shanghai day window. No referral income is inferred. |
| Keys | `/api/user/apikeys` is an unpaginated inventory; plaintext is usable only when `viewable` and present. Recoverable creation returns to inventory without a one-time-secret dialog; reveal/copy remains available later. Creation requires name and ordered `group_ids`, chosen through the shared rich grouped selector. Provider tabs show selection counts; rows show code, model count, description and official price ratio/status. Priority is within each provider, using drag or keyboard-accessible arrows. Edits replace groups only, retaining disabled-provider bindings while permitting removal of inactive groups under active providers. No rename, quota, expiry, IP constraint, status toggle or revoke-with-record is invented. |
| Write recovery | Check the latest groups before a replacement write. After creation, match the returned plaintext to its inventory row and use that row for details and secret delivery. A successful write followed by a rejected readback is uncertain and cannot be resubmitted through the same editor. Preserve dispatch/acceptance evidence and never replay ambiguous mutations. |
| Access-key deletion | Compare provider-returned plaintext with the decoded saved API key. A confirmed match enables the existing access-loss warning and acknowledgment guard; unreadable keys do not become confirmed from a prefix. |
| Redemption | `/api/user/cards/redeem {code}` consumes one code after identity verification, returning a native CNY wallet award from `credits`. Empty codes and identity mismatch dispatch no POST. Lost responses are not replayed. |
| Model catalog | Account-bound `/api/user/channels`; credential-free `/api/public/channels` fallback is labelled as public. Unknown protocol names leave the endpoint list empty and retain the model and its price facts. Verified `price_display` formats become native CNY PricingPlans for input/output/cache tokens, requests, audio/video seconds and image-size tiers. The main price identifies its reference group; detail tables retain separate group/VIP rates. Unknown and unpublished prices remain visible, never zero. Context-tier flags without published thresholds retain base rates but cannot produce complete usage quotes. |
| Invite | Read `/api/user/invite` and copy the native referral link. Referral withdrawal/unfreezing is outside this integration. |
| Announcements | Site-wide notice from `/api/public/settings`, through the existing announcement workspace. |
| Navigation | Dashboard, keys, models and billing use the verified console routes. |
| Check-in/plans | No verified check-in endpoint or subscription/allowance surface; not advertised. |
| History/tasks | Console log/task/conversation routes exist but are not adapted. History synchronization returns unsupported explicitly, without probing New API's log endpoint. |

## Routing-group controls

A single provider uses a direct list. Multiple providers use tabs with selected counts. Search appears once the provider offers at least six options. Sorting handles, arrows and priority captions appear when that provider has at least two selections. Descriptions up to 100 characters stay inline when they fit on one line. Longer or multiline descriptions can be expanded independently of selection. Availability guidance stays visible so an unavailable choice explains its restriction.

The shared resource editor receives provider-neutral categories, facts and selection rules. MidCode presentation policy localizes model counts and price-ratio facts. Keeping selection and ordering within a provider matches the native request contract.

## Validation and remaining limits

The branch was validated in controlled Chromium at `79e4da270e177a6bbc0c4aed73d599d5c2a2dd00` against base `7489e922f9df7fa47169db78d7170a0cb3de11c7` before opening the PR. Authenticated Edge CDP on 2026-11-29 used the production build from `d50778360a4ea2b7fc89285656534b1f34e2f025` to verify console onboarding, native key lifecycle, account actions and personalized CNY pricing. The key suite confirmed that the starting inventory was restored. The catalog suite passed on the same build after a runner-only locator repair, with a targeted read-only rerun that avoided repeating provider writes. Recovery from a truly expired extension session remains outside this live run. [PR #1972 and its check history](https://github.com/qixing-jk/all-api-hub/pull/1972/checks) provide a shared record of the review and CI results.

Maintain tests at the public account-completion, native-key editor, catalog
loader, history-sync and redemption boundaries. Controlled Chromium extension
tests cover session recovery, credential guidance, account catalog, native CNY
presentation and deletion confirmation. They do not prove real account credit
or actual browser login.

The maintained live runner is:

```sh
pnpm browser:cdp:isolate -- --prod
pnpm e2e:cdp:midcode -- --isolate --prod --suite=all
```

It uses ordinary UI detection/save/reopen and disposable resources. The target
website token may be temporarily removed in memory to test missing-session
guidance, then restored and its identity checked. It never seeds extension
accounts. Reports distinguish passed, failed, blocked and unselected cases,
and become successful only after owned resources and browser connections are
cleaned up. A selected suite does not establish complete product coverage.

Live invalid-card testing is background RPC plus real-backend evidence, not
content-script redemption-dialog acceptance. No valid card or paid model call
is consumed for acceptance. Nonzero financial values, another account's
credential, rejected readback, cross-day refunds and non-viewable key behavior
use controlled fixtures when the live account cannot supply them. API-key-only
and paired-key onboarding require separate live evidence from console-only
onboarding. Firefox, Safari and mobile are not established by Chromium results.

## Evidence retention

Keep this contract in Git. Raw upstream excerpts, response captures, prior
failed runs, browser screenshots, identity-specific observations and review
reports under this directory remain local and ignored. The maintained tests
own regression protection; the linked acceptance report owns current results,
build identities, independently reviewed findings and outstanding evidence
gaps. Do not publish raw credential or account evidence with this spec.
