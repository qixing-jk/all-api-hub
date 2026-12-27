# APIONE model list actions

[Acceptance report and Chromium comparisons](artifacts/review.md)

A person who has saved an APIONE personal account wants to copy a model ID, find a usable key, check API and client compatibility, and verify filtered models together. The separate pricing task owns monetary and group display.

## Baseline and risk

The report did not specify a build. Stable v4.16.0 has no APIONE account adapter. The integration in 8cc109790d and main b6661ad789 suppress all four actions through the public square's action policy. Restoring them requires the saved account, independently of pricing scope. PM-API provides comparable account actions. Krill distinguishes nongrouped models from access grants.

- Blocker risk includes using a console credential for inference, sending masked secrets, ignoring model restrictions or dispatching the wrong paid probe. Do not issue paid requests in live checks.
- Should-Fix includes missing actions, stale cached policy, misleading action eligibility and blocked recovery after missing local credentials. Reuse the existing model key and verification dialogs. No changes to login, permission, automatic key creation defaults or saved data.
- No reported pricing changes in this task. Other account workflows remain covered by the original [account integration](../apione-direct/spec.md).

## Verified boundaries

The December 2026 personal-account checks found that the public square, the OpenAI-compatible model list and the Claude Code preset's model list can differ. The two list requests returned 72 and 17 models respectively. The selected DeepSeek model was absent from the latter despite a successful response. These counts describe that account and session only. Keep list results separate from model history, including when a delayed history operation finishes after the selected key changes.

APIONE supplies a display ellipsis in some masked prefixes. Keep the prefix visible and let the existing key adapter normalize it for comparison. The prefix and suffix alone do not establish resource identity. A saved full key must belong to the selected resource.

Text and image generation requests were checked with controlled responses. Confirming live inference or external client compatibility would require a separate authorized run that may incur charges. Audio and video rows support inventory checks only.

## Acceptance inventory

| Task | Evidence and expected outcome |
| --- | --- |
| Scope and navigation | [Square](https://apione.ai/zh/models) remains public. Compare selected and aggregated account rows, available, unavailable, no search matches, filter recovery and refresh. Preserve ID copy and per-account action ownership. |
| Key access | [Native keys](https://apione.ai/docs/getting-started/api-keys) are masked after issuance. Check missing, unlinked, linked, wrong identity, disabled, expired, allowlisted and multiple keys. Exercise failure, retry, cancel, creation, save, reopen, copy and cleanup using disposable data. |
| Verification | [Endpoints](https://apione.ai/docs/api/endpoints) distinguish text, image, video and [key inventory](https://apione.ai/docs/models/catalog). Exercise single API, CLI preset and filtered batch actions. Assert correct host, protocol, model, scope and secret selection. Distinguish list results from successful inference. Avoid unsupported generation and CLI probes for media. |
| Recovery and validation | Verify existing account and cached catalog behavior after upgrade. Retain red and green consumer assertions and matched production Chromium captures. Test real inventory reads, use controlled fixtures for generation, errors, pending and partial results. Record limits in artifacts/review.md. |
