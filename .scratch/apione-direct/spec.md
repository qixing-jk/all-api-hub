# APIONE personal accounts

## Evidence and scope

The public billing and sidebar UI inspected on 2026-12-26 distinguishes personal funds, team funds and plan allowances. Settings opens on General. Account mounts the email and display name. The [pricing guide](https://apione.ai/docs/account/pricing-groups) also distinguishes pay-as-you-go funds and 28-day plans. The signed-out site prompts for login. A signed-in personal account confirmed the identity and wallet flow on 2026-12-27.

Use the personal workspace on [apione.ai](https://apione.ai/). A credential for the inference endpoint has no verified identity or balance contract. Leave sign-in and renewal to the website. A temporary billing tab verifies the owner and reads only personal USD. Do not include team funds or plan allowances. An unavailable amount must stay distinct from a reported zero.

## Acceptance

- Detect through Add Account, verify the email in Account settings and save. Wait for the wallet read so the initial row can display the amount. Reopen and cancel without losing identity.
- With automatic key creation enabled, queue the existing background job once when saving, including after a failed wallet read. Leave it off by default.
- If the first read during save fails, preserve the configuration and offer Refresh. A successful retry updates both open lists. A different identity must never supply the balance.
- On later refresh, retain the last verified amount across sign-out or a different account. Sign back into the saved account and verify the update survives reload. Confirm that the temporary tabs close.
- See `artifacts/live-0b8cc739/report.md` for the original live account checks and `artifacts/s1-ext/report.md` for the expanded review.

## Personal workspace capabilities

Keep one APIONE account type and the browser login on apione.ai. Console operations use an inactive tab and verify the saved email. No extra account credential is required. Sign back into the personal workspace when it expires. api.apione.ai/v1 handles inference separately.

| Workflow | Comparison and official evidence | Extension coverage |
| --- | --- | --- |
| Identity and wallet | Like EMRank, use the browser login. Billing separates personal, team and plan funds. | Preserve detection, save, refresh and USD display. |
| API keys | EMRank can reveal eligible keys. APIONE lists masks and returns a secret on creation like AI/ML API. The December 2026 console showed a masked inventory and separate idle and fixed expiration settings. | Shared native editor, create and immediately save the key, list, edit, toggle and delete. Default to personal inference, the API default group and ten idle days. Zero idle days means unlimited. A fixed date overrides idle expiry on submission. When the site returns both deadlines, display the earlier one. Choose an optional model allowlist. Edits patch only changed fields. Reopen offset timestamps in local time and send an explicit null to clear a fixed expiry. Allow retry after a failed identity check. Reconcile uncertain writes before submitting again. Project selection, other scope presets and rotation stay on the website. |
| Model square | Daya presents provider reference rates. APIONE has a broader public catalogue than the web picker. | Show provider availability and base USD rates per million tokens. Variable billing stays unpriced. Group discounts, long-context tiers and key-level access remain separate. |
| Share and announcements | TeamoRouter supports invites and EMRank supports announcements. | Copy a personal referral URL and read site notices. No payout or read-state writes. |
| Usage, plans and rewards | Usage aggregates and billing plans exist. No populated usage history or active subscription was available. The points programme covers consumption and invitations. | Keep native usage navigation. No event sync, daily metrics, plan tracking, redemption, check-in or admin work. Redemption is unverified. |

Local review captures and replay logs are kept in `artifacts/review.md` in the implementation worktree.
