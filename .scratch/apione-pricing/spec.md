# APIONE public model prices

## Scope and baseline

A user comparing the same model on the [square](https://apione.ai/zh/models) and in Model List needs the same starting basis, native unit, available price groups and conditions. Reported build unspecified. GitHub latest v4.16.0 predates #2226 (8cc109790d). First adaptation on main, still unreleased at b6661ad789 (branch base and merge base, checked 2026-12-28). Treat a wrong monetary value or unit as a blocking correctness defect. No changes to charges, keys, permissions, personal data, inference, or site registration. Actions belong to the companion task.

Reuse the single APIONE adapter and anonymous GET /maxx-api/square/models on apione.ai. Browser Cookie sign-in remains for the personal console. Public rates need neither sign-in nor the separate api.apione.ai/v1 inference endpoint. See the [official pricing guide](https://apione.ai/docs/account/pricing-groups) and the [original integration](../apione-direct/spec.md).

## Acceptance inventory

- Compare the hydrated public listing, model detail billing table and API access dialog to the same USD per-million rates in Chromium. Apply eligible groups once, skip empty channels, retain raw group IDs, offer switching and show that actual key access is unverified. Check unavailable models, no groups, malformed rates, zero placeholders, missing prices and failure. Preserve source recovery and model identity.
- Claude Opus 5.6 lists $0.8 / $4 (2折), with $4 / $20 on its detail page. GLM 5.1 uses $0.825 / $3.301 through 32,000 input tokens including cache, then $1.4 / $4.4. The 4.5折 dialog quotes $0.37125 / $1.48545. Compare numeric values before the site's list truncation. Retain cache reads, five-minute and one-hour writes. Exercise explicit token billing, ordinary tiers and long-context premiums.
- Check per-image prices with and without redundant token fields, flat and resolution-based USD per second, and generated video token rates. Keep missing and complex fees distinct from free or unconditional rates. Keep mode-specific public amounts separate from API group discounts.
- Keep selected and excluded groups when a public quote disappears. Users can clear the filter themselves. Public prices do not establish personal access, so the account-access switch stays hidden for APIONE.
- Reuse the canonical pricing plan, candidate group evidence and price audit. Check the public API with an isolated account record and verify the signed-in Model List separately. No paid requests or changes to the provider account. The local review report (`artifacts/review.md`) and screenshots are kept outside version control.
