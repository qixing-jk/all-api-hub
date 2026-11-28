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
- The observed account required CAPTCHA and had not checked in. This PR retains
  manual completion for that case. It does not automate challenge acquisition.

## Review outcomes

The original provider put rewards only in transient `data`, supplied the recovery
URL only as message parameters, and claimed that a verification wait had ended
although it never waited. Regression tests now cover persistent award fields,
exact-origin recovery routing with user override precedence, and truthful manual
instructions with localized troubleshooting hints. Passive reads reuse the shared
authentication policy. Main's execution wrapper owns admitted recovery; obsolete
read-context recovery fields were removed during integration.

Transport failures and unattributed upstream codes are reconciled with status
readback without a second POST. Provider coverage is 100% statements, branches,
functions and lines (23 tests). The focused protocol, provider, discovery,
selection, routes, messages and storage set passed 611 tests across 10 files.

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
