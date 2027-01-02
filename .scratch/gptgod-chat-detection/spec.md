# GPT-GOD `.chat` account-origin support

## Request and scope

Item 468, comment `e26668`, records the request “那肯定要啊，那从chat的有啥用，反倒依赖到online去了，它能独立用就该独立用啊”。 A user signed in at `https://gptgod.chat` must be able to add and use a GPT-GOD account from that session alone. The ordinary extension path must identify the account, save it with its `.chat` console origin, reopen it and refresh it without a signed-in `.online` page.

In scope are existing GPT-GOD account operations reachable through the selected console origin, including balance, key management, model and pricing views, invite-link retrieval, redemption availability and check-in discovery, execution and same-day reconciliation. Inference continues to use the documented `api.gptgod.online` gateway. Purchases and paid inference are outside this repair. The authorized live check-in records its actual irreversible result. Other site integrations and `token.stellaisle.com` remain outside this item.

## Release and domain evidence

The GPT-GOD `.online` integration shipped in 4.17.0. `.chat` account-origin support is a change to that released integration. The original detection-only baseline is `3f13f22ca1a686a727092ac622976691898a82b4` after refreshing onto `origin/main` `942e42ce95fc731317468a42e63ec66654748fda`.

The retained 2027-01-02 investigation found the same GPT-GOD UID and account facts through both consoles. A `.chat` Cookie does not automatically accompany navigation to `.online`, while the `.chat` `/keys/doc` page and its client specify `api.gptgod.online` for inference. A temporary authorized key was removed after read-only verification. These observations support shared account/API contracts while keeping browser Cookies scoped to the selected console origin. They do not establish that every future route or deployment behavior is interchangeable.

## Alternatives and decision

1. Redirect or normalize `.chat` to `.online`. This is less code but cannot use the browser's origin-scoped `.chat` Cookie and would reintroduce the required `.online` login dependency.
2. Add a second site type. That isolates origins but duplicates a verified shared account and adapter contract, adds another user choice, and risks duplicate account records.
3. Keep one GPT-GOD type and preserve the selected supported console origin through identity, Cookie capture, saved URL and console API requests. Keep the public inference gateway canonical at `api.gptgod.online` and keep same-account duplicate detection canonical. This is chosen because it matches the observed origin and account boundaries with a small provider-owned change. Reassess if the aliases diverge in account identity, Cookie format or console routes.

The cookie-session registry is shared infrastructure, so its only change is a GPT-GOD-specific origin resolver for the two verified aliases. No generic transport policy or other site type changes.

The saved console origin is HTTPS-only for the two recognized GPT-GOD hostnames. HTTP input keeps the selected hostname and upgrades its scheme before either a normal save or the configuration-only save used after a failed account-data refresh. The URL profile carries this host-scoped policy so other account types retain their prior storage behavior.

## Implementation and regression coverage

A GPT-GOD account defaults to Cookie authentication on either supported console. The supplied console URL determines its saved origin. Both console hostnames are recognized. Account creation stores the origin supplied by the detected page, content-session confirmation and browser identity read from that same origin, and GPT-GOD console transport binds Cookie requests to the saved origin. Inference routes and the canonical credit-asset identifier remain unchanged. Existing `.online` accounts require no migration.

Focused tests first reproduced the `.chat` failures in account-site profile recognition, browser identity/content-session extraction and authenticated console transport. The corresponding regressions then passed, including saved-origin normalization, shared duplicate identity and `.online` compatibility. Follow-up account-flow tests verify that HTTP input for both recognized console hosts is saved as the matching HTTPS origin even when refresh fails. The live GPT-GOD runner accepts only the two verified HTTPS console origins and uses the selected host for onboarding, probes, keys and check-in status. The optional E2E visual capture gives each origin a distinct ID.

## Acceptance checklist

| Workflow | Evidence required | Status |
| --- | --- | --- |
| Normal Add Account from `.chat` | Detection, confirmed console identity, saved `.chat` origin and visible saved account | Passed, see [acceptance report](report.md) |
| Reopen and refresh | Same UID and current balance after the native `.chat` tab is closed | Passed, see [acceptance report](report.md) |
| Existing GPT-GOD capabilities | Live `.chat` read-only probe, extension UI and reversible disposable key lifecycle | Passed, see [acceptance report](report.md) |
| Check-in | Native status, extension discovery, fresh claim and same-day reconciliation | Passed, see [acceptance report](report.md) |
| Native page inventory and unsupported capabilities | Inspect relevant `.chat` pages and record observed absence or unverified status | Completed, see [acceptance report](report.md) |
| Chromium comparison | Same `.chat` session and entry on baseline and final candidate, with captured outcomes | Passed, see [acceptance report](report.md) |

The [acceptance report](report.md) is the current reviewer entry point. It includes exact source/build provenance, live and controlled evidence, capability boundaries and browser cleanup.

## Related investigation

The original report is [GPT-GOD support #866](https://github.com/qixing-jk/all-api-hub/issues/866). Its 2027-01-02 comment supplies the `.chat` address. `token.stellaisle.com` in that historical report is separate work and is excluded here.
