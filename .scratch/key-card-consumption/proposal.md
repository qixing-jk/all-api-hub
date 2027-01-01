# Pull request proposal

**Target** `qixing-jk/key-card-consumption-design` → `main`\
**Candidate** S1 local changes on source head `2d4512dad793d9cadc74c0c70556362d9e12ace2`, based on `origin/main` `7d3c8b04ae`. No push or PR creation is authorized by this handoff.

## Title

`refactor(key-management): unify key consumption summaries and details`

## Body

Make key consumption easier to scan across account site types. Compact summaries show a progress bar and percentage only when the same finite budget reports usage and a positive limit. Exact amounts remain below the bar. Cap-only, single-value, unmatched-window, unlimited and no-consumption cases do not gain inferred progress or amounts. Expanded details keep the A+C aligned budget ledger.

NofxOne retains exact point amounts, including 0.0033 and 7.1537 points, and shows `<0.1%` for the tiny ratio. OpenRouter retains independent usage windows and BYOK facts. The bar's accessible maximum is the observed limit, and the visual fills to the cap without changing exact amount labels.

## Evidence

- [Acceptance report with S1 matched Chromium captures and validation](./acceptance.md)
- [Interactive design comparison](./comparison.html)

Chromium exercises matched saved-account fixtures for Kling, NanoGPT, RelayFor, OpenRouter, APIONE, and NofxOne in desktop light and 400px narrow dark viewports, with NofxOne at 400×1200. S1 visual comparisons pair prior local candidate `22bd268f8c` with the captured implementation based on `2d4512dad7`. Eleven other site families were not individually seeded. No live provider accounts were used, so provider-side behavior remains unverified. Fixture keys are masked. Captured manifests, comparison images and SHA-256 values are linked in the acceptance report.
