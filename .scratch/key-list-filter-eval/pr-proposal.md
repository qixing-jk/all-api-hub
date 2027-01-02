# 本地 PR 提案

## Title

feat(key-management): combine status filtering with batch selection

## Base and head

- Base `main` at `47ca8ee166`
- Product code head `3844f2280a`; the final branch also carries the local handoff documents
- Publication remains unauthorized. This file is a local copy-ready proposal.

## Body

### Summary

- Combine native key search with count-bearing status chips and keep the counts honest while inventory data is loading or partially unavailable.
- Turn the list header control into an explicit action for selecting the current eligible results.
- Keep selections across filters and explain when selected keys outside the current filter still participate in batch actions.
- Keep service-credential accounts on their search and result-count fallback.

### User-visible behavior

The key list now presents search and native status filtering together, shows inventory counts beside the relevant controls, and makes the current-result selection action explicit. Existing card selection, batch export actions, account credential saving, and recovery actions remain available. When the inventory is incomplete, the UI keeps status labels and recovery controls without presenting zero as a complete inventory count.

### Validation

- 97 focused Key Management unit tests passed after the final refactor.
- 9 key inventory Chromium E2E scenarios passed after the final refactor.
- The synchronized branch also passed the broader affected Chromium set with 24 tests, TypeScript compilation, ESLint, staged formatting checks, and i18n extraction.

### Scope and limits

The change is validated with the repository's controlled Chromium fixtures. It has no real-site account verification, Firefox or Safari run, screen-reader run, or manual keyboard audit. No related open issue was verified during bounded repository issue search.