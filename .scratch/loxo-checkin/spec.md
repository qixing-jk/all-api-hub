# Loxo daily check-in review

Status: ready-for-agent

PR: https://github.com/qixing-jk/all-api-hub/pull/1931
Related reports: #1812, #1879, #1909 (all describe loxo.cc check-in detection).

## Contract and evidence

Reviewed PR head `d2738a77034b67c0817f7c871b234aa10a2e4588` and integrated main
`c5ad3f9b25ad3127280bf91b73140ea76e7d7595`. On 2026-11-29, the authenticated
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

Candidate-extension onboarding/recovery acceptance and a fresh claim are not yet
verified. A dedicated development server was generated on port 3014 after the
launcher mistook another checkout's Vite server for this one. Both desktop Edge
and Chrome returned an unpacked-extension ID but no installed extension; live UI
verification remains pending this environment issue. A scoped website-session
transfer verified identical source/target identity; no extension accounts were
seeded, and the temporary transfer file was consumed and removed.
