# WorkBuddy personal credits · Item 223

First integration, with no shipped type or migration. The local acceptance report is `artifacts/report.md`. Read-only discovery on 2026-12-23 used public frontend assets from https://assets.workbuddy.cn/web/usercenter/8f299bc595bd89827f0ad2ed90c85eb4fb331887/assets/ (index-B3CTfGec.js, config-YyQ_cdeR.js) and https://greasyfork.org/zh-CN/scripts/607600/code archived under artifacts. Native pages reviewed by prior discovery include / and /profile/plans-usage, with an anonymous OIDC login redirect on GET /console/account (session cookie also observed in this worktree). Authenticated pages and cookie lifetime unverified. No live personal login was used.

- [x] One dedicated account family for https://www.workbuddy.cn only. Assets host serves scripts. No evidence for shared accounts elsewhere or a New API contract. No enterprise, overseas, desktop bearer, access-token or key fallback.
- [x] Fresh form detects Cookie and verifies personal data.uid and nickname (UID fallback), captures no bearer. Invalid session prompts login. Mismatched identity must stop before billing. Use the established cookie operation snapshot, browser permissions and origin checks. No new permissions.
- [x] Use native quota asset and shared account card/ledger. POST /billing/meter/get-user-resource-summary {} returns data.TotalCredits (12.5 means 12.5 points, no exchange rate, monetary totals or inferred income). Show CreditGroups[].CycleRemainCapacity as components only. Query valid package detail for the nearest positive remaining expiry where package codes are present. Never add package or group amounts to the total. Real zero and unknown must differ.
- [x] Exclude daily metrics, check-in, growth, redemption, invitations, key operations, models, pricing, administration and all provider writes by scope. Usage link goes to plans-usage.
- [x] MSW tests cover identity changes, enterprise rejection, zero, missing total, optional package failure and expiry. Chromium uses a disposable profile with a simulated personal account and no provider writes. Reproduce with `pnpm build:e2e` then `pnpm exec playwright test e2e/workbuddy.spec.ts --project=chromium`. Set `AAH_VISUAL_CAPTURE_DIR` to a fresh directory and `AAH_VISUAL_CAPTURE_CONTEXT=1` for captures. The original baseline could not identify this account.

## Scope and evidence limits

The official frontend reads `code === 0` and defaults missing type to personal. Its billing summary distinguishes plan_base, plan_bonus, addon, benefit and model_exclusive. The domestic frontend's `yC` queries paid packages for purchases and free packages for rewards, combining both for plans. Use both valid-period queries with codes from the summary. Omit the next expiry if either list is incomplete, has 200 entries, or lacks usable dates on active amounts. An authorized future check should verify the authenticated cookie name, envelope, dates, dashboard totals and same-account renewal on the domestic site.

The existing account draft requires an exchange-rate field. Supply its normal fallback when blank and keep existing invalid values or manual overrides editable on a type switch. No conversion applies to the native credits. Sharing Cookie onboarding with NofxOne leaves its routes, keys, manual check-in and dashboard independent. WorkBuddy explicitly rejects the shared New API consumption-log fallback that otherwise runs after save.

## Account boundaries and recovery

The domestic console has a fixed origin. Check stored Cookies against the final storage origin during import and save, including sites such as NofxOne that rewrite editable URLs. Preserve browser-only sessions without a stored header, same-origin paths, and self-hosted destinations. Discard inherited Cookies on origin changes even when an intermediate token edit omits the Cookie field. An explicit replacement remains possible. No data migration can infer the original source of previously rewritten records.

The balance-only policy excludes key inventory and model sources, including direct account links. A draft can switch back to a gateway without losing custom check-in links. Saved and imported balance-only accounts discard them.

## Expiry evidence

The pinned frontend distinguishes plan renewal from monthly credit resets. See `wU`, `H8`, `X_e`, `Uh`, `pQ` and `planCreditsTip` in index-B3CTfGec.js and the status enum in config-YyQ_cdeR.js. Use the precise current balance or its current-cycle fallback. A multi-cycle plan with no reset date or no current amount makes the earliest expiry uncertain across both lists. Preserve the total and groups in that case. Plain packages without cycle information retain the original package fields from the public script. Both shapes still need authenticated response confirmation.
