# BananaRouter integration evidence

These observations cover an ordinary user on `bananarouter.com` from 2026-10-28 to 2026-12-04. The decisions below reflect the implementation at `2705fabafa3e`. The [model card layout guide](../../docs/development/model-card-layout.md) covers shared route selection, currency display and ranking.

## Account boundaries

- **Session.** On 2026-10-29, `GET /api/user/profile` returned 401 with only the console cookie and 200 with only the Bearer token. The console stores the token in `nbp_access_token`. The tested refresh and session endpoints returned 404. Recheck the [profile probe](../../scripts/suites/bananarouter/probe.mjs) with a signed-in session before changing authentication. Without a session it skips the account checks.
- **Balance and limits.** The dashboard displayed ¥ even when the API used the label `credits`. The payment configuration also expressed amounts in CNY cents. Keep the profile balance in CNY and `creditLimit` separate. An amount cap on a key constrains spending from the account. Counting it as another balance would double-count funds.
- **Day boundaries.** The overview accepts calendar dates and the request log returns `summary.todayRequestCount`. Neither established the server timezone or rollover. Keep these figures out of comparable daily totals until both periods can be verified across a day boundary.
- **Site capabilities.** The announcements feed worked even though the public page at `/announcements` returned 404. The console exposed no check-in or redemption flow in the December review. Admin requests returned 403 for this role, leaving managed-site support unverified.

## Evidence for account pricing

The 2026-12-04 read-only comparison found 84 public models with 146 routes and 156 account routes. Ten account routes had no corresponding public model. The [pricing adapter](../../src/services/apiAdapters/bananarouter/modelPricing.ts) starts with `/api/models` and joins `/api/tokens/group-options` by `modelCode`. A group alone did not establish a public listing.

- **Mixed units.** The plaza used the first supported shape with available groups before choosing its cheapest group. For example, `gpt-image-2` offered both per-call prices and separate text input, image input and image output rates per million tokens. A minimum across these values would compare different quantities.
- **Peak rates.** The public catalog included DeepSeek `officialTokenPrices.peak*`, while every captured account group returned null for `pricePeak*`. The public `deepseek-v4-pro` group `ddefault` even showed equal peak and off-peak prices. Applying a model-wide multiplier would invent a group price. The [pricing tests](../../tests/services/apiAdapters/bananarouter/modelPricing.test.ts) exercise explicit peak fields with fixtures. To confirm live coverage, match a populated account rate to the same model, group, meter and time window in the plaza.
- **Zero placeholders.** Most groups returned zero for all three image-token fields, including routes unrelated to images. Field presence alone would falsely advertise separate image billing. This observation applies to those provider fields only.
