# Pull request proposal

**Target** `qixing-jk/key-card-consumption-design` → `main`<br>
**Candidate** `4384b1e32b9c857e92b8d6e282719ee44faf45ad`, including the merge of `origin/main` `3b16902799c0a2aa5bcd6b86d404d4efdb8e4d49`. This is the reviewed local candidate for the authorized Ready PR.

## Title

`refactor(key-management): unify key consumption summaries and details`

## Body

Make key consumption easier to scan across account site types. Compact summaries show progress only when usage and a positive finite limit belong to the same budget. Exact amounts remain visible, and cap-only, single-value, unmatched-window, unlimited and no-consumption cases do not gain inferred progress or amounts. Expanded details use the aligned A+C budget ledger.

NofxOne retains exact point amounts, including 0.0033 and 7.1537 points, and shows `<0.1%` for the tiny ratio. OpenRouter keeps independent usage windows and BYOK facts. Progress uses the observed limit as its accessible maximum and clamps the visual fill at the cap.

**Risk Tier: Medium** — shared key-card presentation changes affect multiple account site families. Existing reported facts and no-consumption behavior are preserved, with focused component and Chromium fixture coverage.

### Explainer

- **What changed:** Compact key summaries now show a progress indicator only for matched finite usage and limit facts, while expanded details share an aligned budget ledger.
- **Why:** Consumption facts were visually inconsistent and crowded across account site types, especially in narrow summaries and multi-window details.
- **Risk and scope:** The shared presentation affects account key cards. It does not alter provider requests or infer progress from unrelated windows or cap-only facts.
- **Verification:** 137 focused component tests and all 3 Chromium saved-account fixture tests passed after syncing `main`.
- **Known limits:** Eleven site families were not individually seeded, and no live provider accounts were used. Provider-side behavior is unverified.

### Evidence

- [Acceptance report with matched Chromium captures and validation](./acceptance.md)
- [Interactive design comparison](./comparison.html)
- [Committed before/after captures and JSON manifests](./evidence/index.html)

Chromium fixtures cover Kling, NanoGPT, RelayFor, OpenRouter, APIONE and NofxOne in desktop light and narrow dark viewports, with NofxOne at 400×1200. Fixture keys are masked. Captures and manifests are linked from the acceptance report.
