# Pull request proposal

**Target** `qixing-jk/key-card-consumption-design` → `main`\
**Reviewed local head** `22bd268f8c46c04473728529b566b812ee13013c`\
**Recommendation** Ready for review. No push or PR creation is authorized by this handoff.

## Title

`refactor(key-management): unify key consumption summaries and details`

## Body

Make key consumption easier to scan across account site types. Compact card summaries keep budget values together with adjacent facts, while expanded details use a shared aligned budget ledger.

The selected A+C layout is applied to OpenRouter and Nofxone. Nofxone retains exact point amounts in its summary and shows lifetime, 5-hour, daily, and weekly facts in details, including unknown reset boundaries. OpenRouter presents its limit through the shared ledger, avoids repeating the same remaining allowance, and retains independent usage windows and BYOK facts. Finite limits use a progress indicator only when limit and usage describe a compatible budget window.

## Evidence

- [Acceptance report with matched Chromium captures and validation](./acceptance.md)
- [Interactive design comparison](./comparison.html)

Chromium matched captures now use baseline `41c5c0d32d` and final head `22bd268f8c` for Kling, NanoGPT, RelayFor, OpenRouter, APIONE, and NofxOne. Summary and available expanded states cover desktop light and 400px narrow viewports, with NofxOne at 400×1200 to keep the expanded row below the sticky toolbar. Eleven other families were not individually seeded. No live site accounts were used, so provider-side behavior remains unverified. Sample keys in evidence are masked. The refreshed manifests, comparison images, and per-image SHA-256 values are in the acceptance report.
