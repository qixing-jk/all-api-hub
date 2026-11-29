# Loxo daily check-in review

Status: ready-for-human

PR: https://github.com/qixing-jk/all-api-hub/pull/1931
Related reports: #1812, #1879, #1909 (all describe loxo.cc check-in detection).

## Contract and evidence

Reviewed PR head `d2738a77034b67c0817f7c871b234aa10a2e4588` and integrated main
`a02649d5fc15a8f14ba67b0789e23501269aa28c`. On 2026-11-29, the authenticated
native `/check-in` page and its `CheckInView-Cwqjyd1j.js` asset confirmed:

- GET `/api/v1/user/check-in?timezone=<browser timezone>` returns explicit
  `enabled`, `checked_in_today`, and `captcha_required` booleans.
- The native POST uses `/api/v1/user/check-in` without a timezone query. Its
  ordinary body is `{}`; verification-enabled deployments require native tokens.
- Rewards are displayed as USD wallet balance. Preserve the returned grant,
  including zero, through the shared awards contract; do not infer it from a
  balance delta.
- The observed account required CAPTCHA and had not checked in. Verification
  continuation follows the existing account/global preference and website
  assistance reminders. The user completes the challenge in the native page.
- The native asset renders Turnstile before the claim click; Tencent/Aliyun
  verification is opened by the click. Wait for inline verification before the
  one native click, recheck identity after the wait, then use shared readback.
  Preserve `today_reward` as the USD wallet grant after a confirmed native claim.

## Review outcomes

The original provider omitted persistent rewards and never used verification
continuation. The first review added a manual-only message and duplicate docs;
user review rejected that unnecessary special treatment. Remove the unreleased
`nativePageCheckInRequired` key and follow the existing preference/reminder flow.
No migration is needed for this unreleased feature. Main release 4.12.0 was
merged before the follow-up; shared released contracts remain intact.

Reuse `clickNativeCheckInPageAction`, `resolveVerificationContinuation`, the
Sub2API execution binding guard, and native-page verification/reminder handlers.
The shared native action gains opt-in inline-verification preparation, a fresh
identity check before mutation, and an optional authoritative award mapper.
Defaults for existing consumers are unchanged. No notification setting or new
provider-specific notification is introduced. Existing check-in telemetry covers
results; no event or permission is added. Browser APIs remain shared WebExtension
wrappers; container/incognito bindings cannot fall back to the default page.

Acceptance inventory for this follow-up:
- continuation off: manual result, no page or reminder;
- account override/global continuation: same-attempt page action, custom route;
- inline CAPTCHA: existing reminder, no premature click, one click after completion;
- CAPTCHA opened by the button: existing post-click wait;
- timeout/undelivered preparation: no claim and shared recovery result;
- identity changed/missing after verification: no claim;
- bound tab/container/incognito: no unsafe context change;
- cancellation: no page; uncertain API submission: status only, no second mutation;
- native success: authoritative day-stable status and zero/nonzero/absent USD award;
- real Chromium: saved-account preference and visible reminder continuation;
- remote current-head checks, coverage and review.

## Acceptance gaps and retained local evidence

`artifacts/` and `evidence/` are local review-only outputs excluded from Git.
`artifacts/pr1931-intake.json` and `pr1931-coverage.json` retain original-head
feedback. `artifacts/coverage/` retains scoped coverage. Native page evidence is
also retained locally at `.playwright-cli/loxo-checkin-1812.png`.

The production Chromium build at `818d8acd3b8fa9de5de6b616bd7144fff5469841`
passed normal account detection, Loxo method detection without manual selection,
save/reopen persistence, account execution with native-verification instructions,
and the result menu's actual navigation to `https://loxo.cc/check-in`.
The source website session was transferred by origin and source/target/detected
identities matched. No extension accounts were seeded; the temporary transfer
file was consumed and removed. No fresh claim was made: the live account requires
native CAPTCHA. Protocol tests cover successful claims, zero/nonzero awards,
already-checked state, disabled state, authentication renewal and no POST replay.

Local screenshots: `evidence/persisted-selection.png`,
`evidence/manual-required.png`, and `evidence/recovery-native.png`. The local
review report is `artifacts/acceptance.md`. No comparable original-PR UI capture
was retained; failing behavior tests establish the before state for the fixes.

Development attempts are retained separately. The launcher initially selected
another checkout's Vite service. A dedicated server on port 3014 later lost a
dynamically loaded protocol module (`ERR_CONNECTION_REFUSED`), so its failed
method detection is not live product acceptance. Installed desktop Chrome/Edge
also returned unpacked-extension IDs without installed entries. The successful
run used the project's bundled Chromium and the verified production build.
Firefox/Safari live runtime and a fresh native CAPTCHA claim remain unverified.

## Verification continuation follow-up acceptance

On 2026-11-29 the production Chromium build was loaded by exact extension path
and exercised against the existing UI-created account (native identity 1753).
The account override was saved through the normal editor. Quick check-in showed
the existing in-page verification reminder; its button opened the waiting native
`/check-in` page with a visible Cloudflare challenge. No claim POST occurred before
verification. Native status remained not checked, `captcha_required: true`, with
`today_reward: 0`. A fresh claim after human completion, system-notification OS
rendering, and Firefox/Safari live runtime remain unverified.

Tests first reproduced missing continuation, premature click for inline/shadow-DOM
verification, lost native awards, wrong timeout classification, stale identity,
and stale admission during verification; each now passes. The related 13-file
set passed 613 tests, followed by 105 tests for the final boundary cases. Native
helper coverage tests and existing reminder tests cover notification dispatch,
post-click verification, wait timeouts, and existing PM-API behavior. Production
build and the repository TypeScript command passed. The bare stock `tsc` command
was not the repository's configured checker and produced unrelated global-type
errors; `pnpm compile` is the applicable check.

Retained live runner: `artifacts/accept-continuation.mjs`, invoked through
`artifacts/live.mjs prod ui step` with CDP 9314 and the verified task profile.
Screenshots: `evidence/continuation-setting.png`,
`evidence/continuation-reminder-final.png`, and
`evidence/continuation-native-final.png`. Current evidence and baseline comparison
are in `artifacts/acceptance.md`. The saved test account's scheduled execution
was turned off after acceptance.

## Shared page verification

Preparation observes the action's form or section and visible blocking dialogs.
A visible disabled control can locate the verification UI and has to become
actionable before it can be clicked. Password login supplies its own form as
the preparation scope. After a click, the observer compares visible widgets and
challenge resources against the baseline. A form can display a new challenge
by reusing its existing image element.

Native check-in preparation returns the providers whose verification is still
present and complete. The final content action verifies current page identity
and challenge evidence before clicking. Verification responses stay in the
page. The background reuses the admitted account to resolve the latest
continuation preference after a wait. Native flows that start verification
by clicking retain their existing identity-read sequence.

The focused tests cover independent forms, blocking dialogs, a disabled claim
control, a changed CAPTCHA image, missing or expired verification at the
final click, and continuation disabled during the wait. Existing native
check-in and password login have Chromium fixtures. A human-completed Loxo
claim remains a separate live acceptance gap.
