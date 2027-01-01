# Key consumption cards acceptance

**Review target** S1 candidate on branch `qixing-jk/key-card-consumption-design`, based on `origin/main` `7d3c8b04ae`. The final working-tree Chromium build identifies source head `9767aeedc119ef2672e264d94dbdd944b653b9a3` plus the cap-only summary repair and tests. It implements C's collapsed-summary progress treatment and presents periodic cap-only budgets as period plus exact limit, while retaining A+C details, OpenRouter and NofxOne behavior. It has not been pushed or published.

## User outcome

The issue was abrupt, crowded key consumption information across site types. The agreed A+C direction keeps summaries compact and puts expanded budgets in one shared full-width ledger. S1 adds C's on-demand progress display to collapsed summaries when the same finite budget reports both a positive limit and usage. It shows the used percentage and track, followed by the reported exact used, limit and remaining amounts. NanoGPT caps alone, unlimited quota, OpenRouter independent usage windows, single-value facts and cards without consumption do not gain an inferred bar or number. NofxOne retains exact points, including 0.0033 / 7.1537, and shows `<0.1%` for its tiny ratio. Expanded details and their A+C behavior remain available.

On the New API Kling fixture, the prior narrow budget cell wrapped the consumption row into several lines and left the lifetime label on its own line. The candidate keeps the budget fact and neighboring usage in a compact, wrapping summary flow. NanoGPT and RelayFor keep their reported windows, reserved amounts, reset times, and exact missing-value labels in aligned details. OpenRouter's baseline printed the limit, remaining allowance, and usage as repeated text in a general grid. The candidate presents its limit and remaining allowance in the shared ledger and retains all separately reported lifetime, daily, weekly, monthly, and BYOK facts. OpenRouter does not show a progress bar because its reported limit and usage belong to different windows.

I retained the selected A+C direction. A small change to the existing adapters would be less code but would preserve the inconsistent OpenRouter path and Nofxone joined text. A fixed right-side balance column would make comparisons faster, though it has additional layout work and is less suited to multiple independent windows. The shared-ledger direction has moderate component wiring and adds one shared rendering contract. The selected A+C approach uses the existing budget facts and shared card, has low ongoing duplication, and keeps the metadata columns unchanged. The Nofxone-specific exact summary display is deliberately limited to Nofxone because its cumulative points were already exposed at exact precision and the shared compact rounding hid meaningful observed values. Revisit the summary density if matched captures show it consumes too much width across representative site types.

The change has no consequential asynchronous event order. The captured cards render already returned inventory facts, and expand is a local disclosure action. Loading and request order were not altered. No live site accounts were used. Requests in these Chromium runs were controlled fixtures, so the captures establish the extension's UI with reported fixture values and do not establish provider behavior.

## Acceptance rows

| Surface and state | Baseline observation | Candidate observation | Automated result | Visual evidence |
| --- | --- | --- | --- | --- |
| New API, Kling summary, desktop light and narrow dark at 400px | Budget occupied a narrow grid cell and the lifetime label wrapped below it. | Budget facts stay together with usage in a compact, wrapping summary row. The narrow card retains all facts without overflow. | Chromium checks the key, summary values, and compact budget summary height at desktop width. | Paired captures below. |
| New API, Kling expanded details | Generic facts and consumption fields used the previous nested narrow grid. | The consumption budget uses the shared aligned ledger. | Chromium verified the expanded panel and lifetime label. | Paired captures below. |
| NanoGPT, finite daily, weekly, and monthly limits | Summary repeated each long cap label and showed “剩余 N/A” for unreported amounts. | Summary shows one period column per reported cap with exact USD value, without missing remaining values or repeated long prefixes. Expanded details retain N/A for unreported ledger facts. | Chromium asserts all three period/value pairs, no summary “剩余” or repeated long prefix, no cap-only progress bar, and N/A in expanded details. | S1 repair captures below. |
| RelayFor, recurring daily and weekly spend | Windows and reservation data appeared in the prior card layout. | Summary remains compact. Expanded facts use the common ledger with reported reserve and reset information. | Chromium verified remaining usage and reserve text and opened details. | Paired captures below. |
| OpenRouter, team workspace | Limit, remaining, and usage were ungrouped fact values in the prior card. | Limit and remaining use the shared budget component. Separately reported usage windows and BYOK fields remain visible. No mismatched-window progress bar is shown. | Component tests and Chromium verified workspace selection, limit group, and BYOK detail. | Paired captures below. |
| APIONE, metadata without budget facts | No budget fact in the card. | No budget track, progress indicator, or budget placeholder. | Chromium verified metadata and the absence of the budget row. The shared renderer emits rows only for actual budget facts. | Paired captures below. |
| Other no-consumption families | Their adapters do not supply key budget or consumption facts. | The shared renderer does not synthesize facts or fallback tracks when no budget fact exists. | Structural behavior is covered at the card boundary. The browser fixture represents APIONE. The other eleven families were not separately seeded in this run. This is a declared site-family coverage limit. | The representative APIONE captures are paired below. |
| NofxOne, saved-account summary and expanded details | Summary joined exact lifetime amounts, and details omitted that cumulative budget while showing 5h/day/week without the unknown reset boundary. | Summary retains 7.1537 and 0.0033 points. Expanded details include lifetime and all three windows, with “周期未知” on every unknown-boundary window. | Chromium runs the saved-account entry with a masked key and a controlled NofxOne-shaped response. It asserts exact summary amounts, three unknown-window labels, and closed/open disclosure states. | Matched Chromium pairs below for desktop light at 1280×900 and narrow dark at 400×1200. Fixture evidence establishes extension rendering, not live NofxOne behavior. |
| Finite budget progress and compact unlimited quota | Candidate 13e04b6ace defaulted finite progress to a maximum of 100 and duplicated Kling unlimited quota. | The progress maximum is the actual limit and the bar clamps to its cap. Unlimited quota appears once. | Focused card component tests cover 10/25, 25/25 and 30/25, ARIA values and compact unlimited state. | 92 related component and presentation tests pass. Full Chromium key matrix passes. |
| OpenRouter remaining allowance | The expanded view rendered both limit-ledger remaining and the duplicate standalone remaining value from the same native budget. | The shared ledger presents remaining once while retaining the reported limit and all independent usage/BYOK windows. A standalone remaining fact remains available when there is no limit ledger. | Presentation tests verify both duplicate suppression and the no-ledger fallback. Chromium checks one remaining label and absence of a mismatched-window progress bar. | Full Chromium matrix passes. |
| S1, proportional finite budget summaries | Collapsed cards listed amounts without a percentage track. | RelayFor same-window daily usage shows 40% and a bar above exact values. NofxOne shows `<0.1%` and exact points. NanoGPT cap-only, OpenRouter cross-window facts, APIONE metadata and Kling unlimited state show no collapsed bar. Details remain expandable. | Red-green component tests verify percentage, precision, actual budget maximum, cap-only and unlimited omission. Chromium matrix passes on controlled saved-account fixtures. | Same-entry matched Chromium comparisons and reviewed desktop/narrow panels in [S1 visual evidence](#s1-collapsed-summary-progress-evidence). Provider behavior was not live-tested. |

## Verification

- `pnpm vitest run tests/features/KeyManagement/inventory/KeyResourceCard.test.tsx` passed all 32 tests. The related card and presentation set passed all 92 tests. Coverage includes actual limit maximum and clamping, exact finite-summary amounts, and no-summary-bar unlimited/cap-only cases.
- `pnpm exec playwright test e2e/keyCardConsumption.spec.ts --project=chromium` passed all 3 tests. Controlled saved-account fixtures assert RelayFor 40%, NanoGPT no bar, OpenRouter no cross-window bar, APIONE no budget row, and NofxOne exact values plus `<0.1%`. Chromium 156.0.8078.4, DPR 1, zh-CN. Captures use 1280×900 desktop light, 400×900 narrow dark and NofxOne 400×1200 narrow dark.
- Captured source tree head `2d4512dad793d9cadc74c0c70556362d9e12ace2` plus local S1 changes, input hash `702d0eac2b7f48c4386bee650cde01a3518c2d91c50b3da8aa0ea8ca7fcef904`. Images and manifests are retained under `../visual-captures/key-card-progress-20270101-093336`. Matched composites use prior candidate `22bd268f8c` with the same saved-account fixtures and viewport.
- `pnpm compile`, targeted ESLint, Prettier checks for all five changed tracked files, and `git diff --check` passed.
- Fixtures are controlled Chromium inputs. No provider account or key was used. No consequential event ordering changed. Card rendering and detail expansion remain local interactions.
- The five-family comparison reran `e2e/keyCardConsumption.spec.ts` test `key consumption on saved accounts` with fixture label `key-budget-matrix-r1-final`, desktop light at 1280×900 and narrow dark at 400×900. Baseline run `run-rDu196` used build `41c5c0d32d4539cebc25e3699c5eb1f731e68b31` and input hash `606fb9824f48d397946c7e67b706f179fae79a23a66c4099c95746acc519c09e`. Candidate run `run-kCLbY4` used build `22bd268f8c46c04473728529b566b812ee13013c` and input hash `b49aa3d4f0a4eeaa64a546c445db72d782edc19f741177cf35d843062c6ce70b`.
- NofxOne was also refreshed because the earlier `run-ogUio4` images had a stale build commit stamp. Baseline `run-DgpZyO` and candidate `run-RzndkX` use the same `Nofxone consumption on a saved account` entry and `nofxone-points-tall-v2` fixture at 1280×900 desktop light and 400×1200 narrow dark. The respective build/input identities match the pair above.
- The baseline checkout did not contain this newer maintained spec. I copied the spec into the temporary baseline checkout and removed only assertions that require repaired candidate behavior, including compact Kling height, duplicate OpenRouter remaining suppression, and exact NofxOne summary values. Capture navigation, fixture responses, viewport, theme, account entry, and disclosure actions stayed the same. The baseline UI source remained at `41c5c0d32d`. An initial baseline attempt failed exactly at the candidate-only Kling height assertion and is retained as `artifacts/baseline-first-attempt-failure-run-LnwOX8`.
- Chromium 156, DPR 1, `zh-CN`, masked fixture keys, saved-account key-management entry. No live account or actual key was used. Summary was captured before details were opened. Expansion is a local disclosure action and has no consequential event-order dependency. APIONE has no details disclosure in this workflow, so only its summaries are captured.
- All 22 before/after images and their SHA-256 hashes are listed below. The comparison tool marks expected card-height changes as `dimension-mismatch`; two pairs are same-dimension. I inspected representative Kling summary, NanoGPT expanded details, RelayFor narrow details, OpenRouter expanded details, APIONE summary, and NofxOne summary/details at natural scale. Those comparisons show compact summaries and aligned expanded ledgers while preserving the fixture values. The remaining pairs are linked for independent inspection.
- Old five-family candidates from `run-mJiJCf` and their comparison images are superseded in this report. The old NofxOne candidate `run-ogUio4` is also superseded because its build stamp was `13e04b6ace1943a5ba1dc158652221c5b6d07745`, despite its content hash matching the final tree. No acceptance link now treats either old candidate as final-head evidence.
- Fixture credentials are masked. No live provider behavior was observed.

## S1 collapsed-summary progress evidence

**RelayFor desktop light** — collapsed summary adds a 40% track while preserving exact daily amounts. [Full panel](../visual-captures/key-card-progress-20270101-093336/relay-summary-desktop-light.context.png).

![RelayFor summary before and after](../visual-comparisons/key-card-progress-r1/run-4RlLqG/comparison.png)

**NanoGPT desktop light** — daily, weekly and monthly caps remain amount facts and show no progress track. [Full panel](../visual-captures/key-card-progress-20270101-093336/nano-summary-desktop-light.context.png).

![NanoGPT summary before and after](../visual-comparisons/key-card-progress-r1/run-5dDCRW/comparison.png)

**NofxOne desktop light** — the bar reports `<0.1%`, with exact `0.0033 points` and `7.1537 points`. [Full panel](../visual-captures/key-card-progress-20270101-093336/nofxone-summary-desktop-light.context.png).

![NofxOne summary before and after](../visual-comparisons/key-card-progress-r1/run-Lm0UeP/comparison.png)

**400px dark review** — [RelayFor](../visual-captures/key-card-progress-20270101-093336/relay-summary-narrow-dark.context.png), [NofxOne](../visual-captures/key-card-progress-20270101-093336/nofxone-summary-narrow-dark-tall.context.png), and [NanoGPT](../visual-captures/key-card-progress-20270101-093336/nano-summary-narrow-dark.context.png) show responsive wrapping, exact amounts and cap-only exclusion.

**No-progress controls** — [Kling unlimited](../visual-comparisons/key-card-progress-r1/run-MrmOP3/comparison.png), [OpenRouter independent-window](../visual-comparisons/key-card-progress-r1/run-J3PiA3/comparison.png), and [APIONE metadata-only](../visual-comparisons/key-card-progress-r1/run-GbjdFI/comparison.png) matched 1280×900 desktop light states and remain unchanged by S1.

These pairs use prior candidate `22bd268f8c` and the S1 captured tree described above. Full captures, manifests and hashes remain in local artifact directories. Fixture keys are masked.

Each composite labels the earlier source on the left and final `22bd268f8c` on the right. The five-family baseline/candidate runs are `run-rDu196` and `run-kCLbY4`. NofxOne baseline/candidate runs are `run-DgpZyO` and `run-RzndkX`. Paired runs share the same saved-account entry and state fixture within each test. Hashes below identify each source PNG byte-for-byte.

### Kling

**summary, light-1280x900** · dimension-mismatch. Before `[41c5c0d32d]` `10e1cca00a2633e26c52e153cdc3eb5d7c70ec6b7a22ce8fae51ca96472fb2c8` · after `[22bd268f8c]` `141c44f572c97466677c474ce4d57b7f61f151cd41e0033d045d049030e86336`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-KmYCD4/report.json).

![kling summary light-1280x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-KmYCD4/comparison.png)

**summary, dark-400x900** · dimension-mismatch. Before `[41c5c0d32d]` `a7135313e21dbb536615ad8d7fcd69c005c1e2c76b7fb1eeca811b1edd188d92` · after `[22bd268f8c]` `21aff6ec7d30f2a06a52c3aec18e00615d0f1c5eec45469e0fc3193b527f931d`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-xqBpiz/report.json).

![kling summary dark-400x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-xqBpiz/comparison.png)

**details, light-1280x900** · dimension-mismatch. Before `[41c5c0d32d]` `c5df1a3cff7fc3b43ea035053e7e10a7d51aedaf770434722178fc0c295fcac6` · after `[22bd268f8c]` `e3ea6060e5f342ecdabb70b617b186fa84f172d0ae8605d390611603f6b836e0`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-C7RGNl/report.json).

![kling details light-1280x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-C7RGNl/comparison.png)

**details, dark-400x900** · dimension-mismatch. Before `[41c5c0d32d]` `54fdf1397c3e77d4eb5fc7d547bded43b111cf2ec7709a4b8fcea4433064e710` · after `[22bd268f8c]` `bb66a78b71b833a17f7720af4efb1b4ebb07f01671e1aef83b29533b73e1e339`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-6BCe1b/report.json).

![kling details dark-400x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-6BCe1b/comparison.png)

### Nano

**summary, light-1280x900** · dimension-mismatch. Before `[41c5c0d32d]` `5f613d04d5576602764103a7ad02e2f0a73ff9f1fcc20be90b8b0c3584d4c5c5` · after `[22bd268f8c]` `3a0c39ddaed8d64ee2ff9c513c2f8867a8d2f0ee96119e99bf6ca70ba9174202`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-vGOKoj/report.json).

![nano summary light-1280x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-vGOKoj/comparison.png)

**summary, dark-400x900** · dimension-mismatch. Before `[41c5c0d32d]` `f550778af14a437f70b64f61b88ef0dabf969a566bfd4f1436f0fed87ae23a33` · after `[22bd268f8c]` `164d4c5743b86705430d590b340d1ff4d0819a4a7eef53fcc9eb2f44451d25c8`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-S2UV1h/report.json).

![nano summary dark-400x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-S2UV1h/comparison.png)

**details, light-1280x900** · dimension-mismatch. Before `[41c5c0d32d]` `9720ab0ceb63df013d10eecb00426f831dcef8f5a883ee49510250ad66e43689` · after `[22bd268f8c]` `1dd458c1a1a948fa64d16481d7e881b181988722c20659dc143419db54d290e3`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-QxN8EA/report.json).

![nano details light-1280x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-QxN8EA/comparison.png)

**details, dark-400x900** · dimension-mismatch. Before `[41c5c0d32d]` `d8d68e8ae889eb826ab68bceaf28497f8386cd4a0b71884fe1962ee1d9a2c78a` · after `[22bd268f8c]` `4449155c89a490515decb3773fc2b8d58674d21f6f532e8f24d367108e277ae3`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-wkMq4Y/report.json).

![nano details dark-400x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-wkMq4Y/comparison.png)

### Relay

**summary, light-1280x900** · dimension-mismatch. Before `[41c5c0d32d]` `65f5f1524c630725e807fced306d1047a45acece4bbd6b633fa851b88d03ea40` · after `[22bd268f8c]` `5ee1607dafef5956940de6958fa700d72d8875eadb15441cc8c979ed105f1ded`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-GW7D0n/report.json).

![relay summary light-1280x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-GW7D0n/comparison.png)

**summary, dark-400x900** · dimension-mismatch. Before `[41c5c0d32d]` `f101308aa081c025cc93173d9871b571a55a13daba8d60ff91d1d6804f624cc0` · after `[22bd268f8c]` `11e17fbc966885bc08f2d21bcdfcdef3fefb0753c8751ed5156d973432a43f58`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-dUJxe7/report.json).

![relay summary dark-400x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-dUJxe7/comparison.png)

**details, light-1280x900** · dimension-mismatch. Before `[41c5c0d32d]` `76b2467d52d2ea7b04f31b7e6ce375b332780eaef3d6b6d341ecdfeffdfb388a` · after `[22bd268f8c]` `efbfe797cc0756fcfb1e08588e73a81453c52b5032482cd9aac494eca0c1b09d`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-4fHlmv/report.json).

![relay details light-1280x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-4fHlmv/comparison.png)

**details, dark-400x900** · same-dimensions. Before `[41c5c0d32d]` `26cc61043647cbea51790a9b24bc81cf86f7ac83886a9517af2e54841d49b426` · after `[22bd268f8c]` `3d241d17931e2561fda0b41b7752417ea179b2a5bf61720f9fc812b96b6adcde`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-bRgaWl/report.json).

![relay details dark-400x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-bRgaWl/comparison.png)

### Openrouter

**summary, light-1280x900** · same-dimensions. Before `[41c5c0d32d]` `4259d84988e6f097936240e2c4bb668e739686eb90e2789b805f9a6bb5558275` · after `[22bd268f8c]` `341393ba294f6cc1b599d6d8da6a5f1dc7f5ab1b5fe596d0357691b95f908ff3`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-5SJ1F1/report.json).

![openrouter summary light-1280x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-5SJ1F1/comparison.png)

**summary, dark-400x900** · dimension-mismatch. Before `[41c5c0d32d]` `6e41864f5aed781eabdd601378b56587010ad419e9fc2038709df259afbc9bd4` · after `[22bd268f8c]` `e0ebc92566c4fa377c42c8ccadc55f07748a5ae166e120a2914656d8edba6b97`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-P8jI4z/report.json).

![openrouter summary dark-400x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-P8jI4z/comparison.png)

**details, light-1280x900** · dimension-mismatch. Before `[41c5c0d32d]` `adee2b75e6e135666841584efee3479b68f5962768f66d14617fe944b9a4575f` · after `[22bd268f8c]` `73b4bc1327a254085c4cb20b4ca217623488f188335d1e4ccdeb105ce9a0a821`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-ouHWbD/report.json).

![openrouter details light-1280x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-ouHWbD/comparison.png)

**details, dark-400x900** · dimension-mismatch. Before `[41c5c0d32d]` `d3128aeedfc9d2d003716d33e31e9e1da396f1893dde5493f362dfbd40e380b5` · after `[22bd268f8c]` `a2a8d4af406c34d8a7fb1d60dc7fef759e312b5782618599d4a538c6d3c49469`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-eqIAOR/report.json).

![openrouter details dark-400x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-eqIAOR/comparison.png)

### Apione

**summary, light-1280x900** · dimension-mismatch. Before `[41c5c0d32d]` `8373bde60cb0443b9ef733aa43ceb2fa2cf8d1cf48f3f27a8cf6cd7e86591197` · after `[22bd268f8c]` `de5094dce1423e995cf2de9387da73c2c26771256d03ef77de78dbd35131dd83`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-8EfYGq/report.json).

![apione summary light-1280x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-8EfYGq/comparison.png)

**summary, dark-400x900** · dimension-mismatch. Before `[41c5c0d32d]` `6336242134374c3090971d031eaed1aef1511d1aca172ee5c84e0de4a0a3b4ba` · after `[22bd268f8c]` `c01823b19c23f53f13d228a57ba34ed93103e719e1b71e0514089d901fee0787`. [Source manifest](../visual-captures/run-kCLbY4/comparisons/run-WgteyH/report.json).

![apione summary dark-400x900, before and after](../visual-captures/run-kCLbY4/comparisons/run-WgteyH/comparison.png)

### Nofxone

**summary, light-1280x900** · dimension-mismatch. Before `[41c5c0d32d]` `4b29f844f5983735adf91078d714f26fd4c8ee4f588bc3caea4b425b9f97b708` · after `[22bd268f8c]` `55b67d84d18f579603bd663b5fdbbc4f8de596e376e2a235732e36551f181e36`. [Source manifest](../visual-captures/run-RzndkX/comparisons/run-g53kiu/report.json).

![nofxone summary light-1280x900, before and after](../visual-captures/run-RzndkX/comparisons/run-g53kiu/comparison.png)

**summary, dark-400x1200** · dimension-mismatch. Before `[41c5c0d32d]` `08e2d9ac7cfba26fe1665954299a37aa8d953a1e74681fe9e3b5a5318bb97996` · after `[22bd268f8c]` `1ea6f215f045121c9c89c53a339e28593014a8e113ad4025b1aada945fb1522a`. [Source manifest](../visual-captures/run-RzndkX/comparisons/run-h8Ivu5/report.json).

![nofxone summary dark-400x1200, before and after](../visual-captures/run-RzndkX/comparisons/run-h8Ivu5/comparison.png)

**details, light-1280x900** · dimension-mismatch. Before `[41c5c0d32d]` `4f0e6c768588e6d15a262ebc470b55275efb63e9bcddd6db35ad42c91df0bce4` · after `[22bd268f8c]` `b9755fb818096907fc87bb7f01c3b126a34019056278d4908e945ee1e82ada2b`. [Source manifest](../visual-captures/run-RzndkX/comparisons/run-tb5G1Y/report.json).

![nofxone details light-1280x900, before and after](../visual-captures/run-RzndkX/comparisons/run-tb5G1Y/comparison.png)

**details, dark-400x1200** · dimension-mismatch. Before `[41c5c0d32d]` `ae1c3b8f111eef04ef63eb20942ee77e92dcb57df0d1c7bb0162a35dc46b2ec7` · after `[22bd268f8c]` `eed4868e325b5ebd6317915b3619f151079dca6cb81099f361a4a18428b7ca97`. [Source manifest](../visual-captures/run-RzndkX/comparisons/run-OqjsiC/report.json).

![nofxone details dark-400x1200, before and after](../visual-captures/run-RzndkX/comparisons/run-OqjsiC/comparison.png)

## S1 cap-only summary repair

The original user-selected C direction was not present in the prior Chromium candidate. Before, the NanoGPT card displayed three repeated “每日消费上限（USD）” style labels and “剩余 N/A”. The repair renders each known periodic cap as its period and exact limit in the same summary row. Cap-only summaries have no progress bar. The expanded ledger still retains N/A for missing used and remaining facts. Other financial summaries use the existing progress and exact-amount behavior.

The same saved-account fixture and extension entry were used before and after. Chromium 156.0.8078.4, DPR 1, zh-CN, desktop light 1280×900 and narrow dark 400×900. Fixture key values are masked. The before source is the retained Chromium capture from commit `9767aeedc1` before this repair. The final after capture was built from committed repair `aecb0e8b1448eb17facf14995390bd0e3e72c9c3` at `2027-01-01T02:50:49.674Z`, input hash `56c682c9363a91d5feead5bab1e619682120f1953e5f88a3e92f83848a67bf87`.

- [Desktop before/after comparison](../visual-comparisons/key-card-consumption-aecb0e8/run-CmLsK9/comparison.png), reviewed at natural scale. It changes from three repeated cap blocks split across two lines to one compact row of daily USD 2.50, weekly USD 10.00 and monthly USD 25.00.
- [Desktop capture metadata](../visual-captures/key-card-consumption-aecb0e8-final/nano-summary-desktop-light.json) and [narrow capture metadata](../visual-captures/key-card-consumption-aecb0e8-final/nano-summary-narrow-dark.json). The [narrow image](../visual-captures/key-card-consumption-aecb0e8-final/nano-summary-narrow-dark.png) also keeps all three columns on one line.
- The test `pnpm exec playwright test e2e/keyCardConsumption.spec.ts --project=chromium --workers=1` passed all 3 tests, including the E2E build setup. It asserts period/value pairs, no remaining label or repeated prefix, no summary progress bar, and retained N/A in expanded details. It also reruns RelayFor and NofxOne cases. No consequential event-order dependency or live provider behavior was involved.
- The capture run used the existing Playwright extension test fixture with `isolatedProfile: true`, not a separately launched persistent browser. An earlier capture attempt left a confirmed Playwright Chromium group (`70160`, `67532`, `101112`, `92444`, `63060`, `97432`, `78152`) after the runner exited. A normal window close did not stop that group, so it was closed explicitly. The final committed run then ended without leftover Chromium processes or listening ports. No persistent browser configuration or standalone CDP port was created.
