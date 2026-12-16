# Model authenticity research

**Decision (Item 173, 2026-12-16).** Keep the three-request Dubias and ModelTrace check. Meow offers a way to investigate a specific ambiguity between GPT-6 Astra and GPT-6.1 Sol, but it needs many more requests, covers few models and lacks independent validation on our routes. We are leaving the [result presentation](verification-results.md) unchanged and adopting no new probes, scores or remote updates.

## What the extension can tell us

The [identity probe](../../src/services/verification/modelQuality/identityProbe.ts) skips generation when neither bank has a usable reference. Otherwise, it runs [three randomized number-sequence challenges](../../vendor/model-fingerprints/challenge-browser.js) in parallel. Both engines score the same streamed replies locally, so their observations are correlated.

The [comparison rules](../../src/services/verification/modelQuality/fingerprintBanks.ts) allow one engine to decide when the other lacks coverage or is unavailable. Incomplete samples, close Dubias candidates, ModelTrace rejection or disagreement leave the result unknown. A returned model ID cannot break a tie. Dubias groups Astra and Sol together. When both the requested model and the candidate belong to that group, the result stays unknown even if only ModelTrace is available.

The [December 14 Dubias snapshot](https://github.com/Ikaleio/dubias/blob/289cb52859c35b25c05f058445fcd9d55e27c9de/data/shared_detector.bin) contained 83 entries and the [November 25 ModelTrace snapshot](https://github.com/xqy2006/ModelTrace/blob/09a0ae5009d943aa6cb5dd3c914b83b7e70826ac/data/unified_bank.json) contained 22. After alias normalization and grouping Astra with Sol, only 21 of 83 groups had both references. Halving a score for single-bank coverage would penalize 62 groups for a gap in the catalog.

## What the alternatives add

- **[Meow v4.1.1](https://github.com/chen-006/meow-llm-detector/blob/v4.1.1/TECHNICAL_REPORT_CN.md)** asked GPT-5.6 variants to report their reasoning budget (`juice`). It checked for rewritten answers with explicit numbers and compared repeated short answers across request profiles and context lengths. A self-report can change with reasoning settings or routing and cannot establish identity.
- **[Meow v4.5.4](https://github.com/chen-006/meow-llm-detector/blob/dc608d5c097abf96575d5b34f49952ddbd27c281/docs/GPT_61_BASELINE_EN.md)** compares answer distributions. The recommended GPT run asks for punctuation 64 times, an English country name 16 times and an integer from 17 to 83 another 48 times. Its [scoring rules](https://github.com/chen-006/meow-llm-detector/blob/dc608d5c097abf96575d5b34f49952ddbd27c281/TECHNICAL_REPORT_EN.md) require at least 60% valid samples overall and per prompt, plus a unique leader strictly above its own threshold. The score measures relative fit. Cached replies or a change in routing can distort the distribution.
- **[BazaarLink Probe](https://bazaarlink.ai/zh-CN/probe)** separates the identity verdict, confidence and behavioral warnings. For example, a token accounting anomaly deserves attention even when the identity evidence agrees. Combining them into one authenticity percentage would obscure that distinction.

## Request budgets and estimated cost

The scoring report lists request counts for older 4.5.3 baselines. The table below sums the per-prompt counts in the native 4.5.4 packages from the [Meow package index](https://github.com/chen-006/meow-llm-detector/blob/dc608d5c097abf96575d5b34f49952ddbd27c281/benchmarks/index.json). Each names four candidates. The `other` group supplies comparisons without identifying an additional model. The [default retry budget](https://github.com/chen-006/meow-llm-detector/blob/dc608d5c097abf96575d5b34f49952ddbd27c281/docs/USAGE_EN.md) adds up to half the planned requests per run.

| Baseline | Named candidates | Planned attempts (low / medium / high) | Maximum with default retries |
| --- | --- | --- | --- |
| [GPT (2026-10-03)](https://github.com/chen-006/meow-llm-detector/blob/dc608d5c097abf96575d5b34f49952ddbd27c281/benchmarks/official/meow-gpt-other-cap98-efficient--4.5.4-predictive.20261003.1.meow.json) | 6.1 Sol, 6 Astra, 5.6 Terra, 6 Luna | 32 / 64 / 128 | 48 / 96 / 192 |
| [Claude (2026-09-24)](https://github.com/chen-006/meow-llm-detector/blob/dc608d5c097abf96575d5b34f49952ddbd27c281/benchmarks/official/meow-claude-other-cap98-efficient--4.5.4-predictive.20260924.1.meow.json) | Fable 5.1, Opus 5.5, Sonnet 5, Haiku 4.5 | 48 / 72 / 120 | 72 / 108 / 180 |

**Illustrative 128-request GPT run, without retries.** No live model calls were made for this review.

- At eight concurrent requests and 1–3 seconds per batch, 16 batches take **16–48 seconds** before throttling or other overhead.
- Assume USD 2 per million input tokens and USD 10 per million output tokens. With 32 input tokens and either 4 or 32 billable output tokens per request (including reasoning), `128 × (32 × 2 + output × 10) / 1,000,000` gives **USD 0.013–0.049**. On a flat per-request tariff, 128 attempts cost about 42.7 times as much as three.

## Limits on reuse

Meow's [update process](https://github.com/chen-006/meow-llm-detector/blob/dc608d5c097abf96575d5b34f49952ddbd27c281/README_CN.md) checks for program and baseline updates at startup and every 24 hours. The user initiates the verified download. Existing reports keep their original baseline. A new package can change the candidates and thresholds, so any comparison needs a recorded version.

The upstream GPT evaluation resampled existing observations, and Chat inherited native calibration. Before reconsidering a separate Astra/Sol check, test fresh, blinded samples on the intended protocols and routes, including out-of-set models. Measure wrong matches and abstentions alongside latency and spend.

Meow's [license](https://github.com/chen-006/meow-llm-detector/blob/dc608d5c097abf96575d5b34f49952ddbd27c281/LICENSE) and both reviewed packages specify PolyForm Noncommercial 1.0.0. Redistributing those materials as part of the extension risks imposing a noncommercial restriction that conflicts with [AGPLv3 section 10](../../LICENSE). Obtain compatible permission before incorporating them, or independently implement and calibrate the probes with separately collected data.
