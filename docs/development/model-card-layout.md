# Model card layout contract

[projectModelCard](../../src/features/ModelList/presentation/modelCardProjection.ts) projects each evaluated row into its current scope, summary, action arguments and nonempty sections. [ModelItem](../../src/features/ModelList/presentation/ModelItem/index.tsx) renders this projection in the account list and the Dev Panel. Its layout depends on the content and the available width. Site adapters supply data only. Keep quote selection, units, precision, conversion and access rules in their existing owners.

## Shared layout

- Keep the capability pill beside the model name in [ModelItemHeader](../../src/features/ModelList/presentation/ModelItem/ModelItemHeader.tsx). Show a count only for known capabilities. When metadata is missing, use a dashed outline and explain the missing data in the popover.
- Place the verification status above pricing, followed by the site menu and group or route selector. When paired, these two controls share a segmented outline and wrap together. Keep their keyboard actions independent. Numeric site names still identify the source and retain their URL actions.
- Mount one [ModelItemDisclosure](../../src/features/ModelList/presentation/ModelItem/ModelItemDisclosure.tsx) after the summary and source. Keep the summary and panel at 16px horizontal and density-4 vertical padding. The full-width button has 16px horizontal and density-2 vertical padding, medium XS text, a leading summary and a trailing action. Keep its position stable when toggling. Its `aria-controls` names the immediately following group. Enter reveals and focuses the group. Collapse hides it. Omit the control for cards without additional content. Independent reference prices retain their own scope.
- Render summary rates with [PriceRateView](../../src/features/ModelList/presentation/ModelItem/ModelItemPicingView.tsx). Use small labels, an 8px gap and medium small tabular amounts. Separate rates by 24px horizontally and density-2 vertically. Keep any secondary amount below the amount in muted XS. Route metadata and switching controls can sit alongside the shared summary.
- Use [modelQuoteRow, ModelRateGrid and ModelRate](../../src/features/ModelList/presentation/ModelItem/ModelQuoteLayout.tsx) for expanded offers and schedule rows. Starting at **34rem of container width**, reserve 11rem for the group, route with description, or condition, followed by a 16px gap. On smaller cards place this label above the rates. Use density-2 vertical padding and row gaps.
- Use 12px column gaps and density-2 row gaps between rates. Fit tracks from 6.5rem in the remaining rate area. For six meters, use two columns from 13.75rem, three from 21rem and six from 42.75rem. This avoids a lone sixth cell and keeps the column count stable across 719–720px. Keep equal meter sequences aligned across group and base rows, including wrapped rows. A single rate can share a line with its label. Multiple rates place amounts under their labels. Use XS, muted labels and tabular numbers. Keep absent values distinct from zero.
- [Conditional price summaries](../../src/features/ModelList/presentation/priceSchedule.ts) compare two or three compatible tiers with up to six shared meters. Keep explicit zero, missing rates and free allowances distinct. A timed override for short input leaves independent long-input rates visible. The selected scope's disclosure retains the unshown rules, source and calculation. Alternative scopes keep their full conditions.
- [Preview time](../../src/features/ModelList/presentation/PricePreview.tsx) belongs to the rendered list. Each card reads the same instant in its schedule's time zone. A shared zone sets the toolbar clock, and a mixed list uses the device zone. Previewing may update a route's displayed rate comparison. It never selects an offer, changes account actions, applies a comparison scenario or updates ranking. Preserve the actual quote when displaying a separate preview in comparison mode.
- Legacy token details reuse the meter grid without a group gutter. A scalar comparison result has no meter columns. The compact tier comparison retains its table semantics and shared column headers.

## Expanded sections

Use [ModelDetailBand](../../src/features/ModelList/presentation/ModelItem/ModelDetailBand.tsx) for route comparison, conditional pricing, calculations, published prices and model facts. Give each visible section a named region and a semibold XS heading. The decorative numbers follow reading order within one disclosure. Leave density-2 below each heading and density-3 on each side of the fine divider between bands. Keep the pricing source link at the trailing edge of its own section.

When the main details and reference offers share a pricing URL, show that link once in the main details while both are open. The reference disclosure keeps its own link when the main details are closed or the URLs differ.

Use the same meter colors as the summary. Model facts reuse the grid gaps and XS text with auto-fitting 8rem tracks. Tables, overrides and long parameter lists span their section. At 720px of disclosure content width, two non-table sections can sit side by side.

## Price currency and cross-account ranking

Start with the balance display preference, including the legacy currency setting. The list can temporarily show original prices, USD or CNY. Keep the conversion reference on by default. Switching it affects only the secondary amount. Use the catalog rate before the account rate. Without a valid rate, retain the published amount and exclude comparisons that require conversion.

[Price display](../../src/features/ModelList/presentation/priceDisplay.ts) retains each rate’s currency in original mode. Compare in USD in that mode and in the selected currency otherwise. Account rates can differ, so changing the comparison currency can change the winner. Keep the same route layout across currencies and account filters.

[Cross-account ranking](../../src/features/ModelList/pricing/priceEvaluation.ts) uses complete monetary quotes for the current scenario in both browse and price order. Compare like models, assets and billing units. With at least two comparable quotes, mark every visible winner, including ties and zero prices. An eligible alternate route in another billing unit still participates when the selected quote is partial. Its result cannot earn a badge for the selected route or change that row’s sort key. Keep the local route marker separate.

## Local group and route selection

The filtered offer list determines the disclosure count. Switchable groups use compact chips with their multiplier and relative price. Show up to four, reserving the fourth position for a later selection. With more groups, expanding the chips focuses search and shows every match. Keep the selected original ID and copy action below the chips when a display alias differs. The full comparison and restore action remain in the card disclosure.

Up to four routes keep their ledger. Larger route sets use [ModelQuoteDirectory](../../src/features/ModelList/presentation/ModelItem/ModelQuoteDirectory.tsx). It keeps four choices visible, including the selection, and reads one additional offer for an inert, fading preview. Expand in place or focus search directly. Open the full panel from the expanded route footer. Hide lowest markers, the matrix and its legend when the route list is truncated or a timed route has no price at the selected time. When browsing a single account, show omissions established by the loaded comparable routes even while the rest are collapsed. Withhold rankings for incomplete rates. In other browsing modes, label a minimum based on complete rates accordingly. Search and channel filters narrow the displayed results while rankings still cover all eligible routes. When browsing one account, both short lists and directories omit a zero request placeholder on the same rule as token rates. Keep independently published request prices, including zero, even when a different rule lists token rates. Place the legend after the directory filters so the full panel opens with search focused. Keep valid meter deltas visible. Retain the searchable selector and any account filter actions.

Both use a numbered comparison section with the current selection and reset action. Candidate groups retain an explicit availability warning when selected. Bound rates and reference offers are read-only. A provider preference keeps its separate save workflow. Keep one divider between sections and align base rates with the offers. Published conditions for an alternative can be inspected without changing selection. The current calculation retains its own adjusted rates.

### Searching groups and routes

- Keep the current price beside the directory at 720px of card width and above it on smaller cards. The fixed-height list scrolls independently. Use compact rates and relative changes for comparison. Keep the full pricing schedule and restore action in the existing disclosure.
- Search the eligible list by display name or original ID, with exact matches before prefixes and literal fragments. New API group names come from `group_names`. The descriptions in `usable_group` cannot establish names. Use the original ID for selection and copying. Locating a hidden current route temporarily resets filters. Going back restores the query, filter and scroll position. Escape clears the query first, then closes the active surface.
- Channel statistics belong to the individual offer. Preserve a published 0% and use a dash for missing data. Only show a cache hit window and calculation time when supplied with a valid hit rate. Keep these separate from median time to first token, price meters and local verification. Coverage counts reflect the eligible offers before local search. Account exclusions still apply across models.
- At 800px of directory width, align the comparison columns using all eligible offers. Preserve the header for empty search results. Below that width, wrap the labelled rates under each name and keep cache read visible. Reserve space for the largest rate count among loaded choices.
- Show the current route’s metrics below its rates and billing link. The coverage popover summarizes both metrics, latency alone, hit rate alone and neither. Opening it leaves search, filters and scroll position intact. Escape dismisses the popover before clearing search. Editing the route search or filter ends a locate-and-return action.
- [Native pricing Chromium tests](../../e2e/modelListNativePrices.spec.ts) cover in-place expansion, the focus and scroll paths, scoped group exclusions, copied IDs, and zero and missing route facts at 1440px and 390px. They also check long names and percentage ranges at 1280px and 1024px.

## Collapsed route comparison

[ModelRouteQuoteSummary](../../src/features/ModelList/presentation/ModelItem/ModelRouteQuoteSummary.tsx) shows the current route’s base rates or complete quote with the optional conversion reference. [ModelRouteLedger](../../src/features/ModelList/presentation/ModelItem/ModelRouteLedger.tsx) keeps routes in source order. Each row shows the name, description, benefits, applicable lowest marker and one relative change or status. Keep amounts in the summary and the preview for short lists. Large directories also show representative rates in the rows. Selecting another row pins it. Pressing the current row leaves automatic selection unchanged. When only route previews exist, use a matching current ID for the summary if available. Never choose a route on the user’s behalf.

When browsing a single account, compare published rates within matching meter, asset and unit domains. A route that is no more expensive on every meter and strictly cheaper on at least one meter than each alternative earns an all-meter label with a downward arrow beside its first word. A single meter uses its own label. Zero is a price. Ties alone earn no marker.

For tradeoffs, align two to four distinct meter icons across rows. Highlight only unique minima. Gray icons indicate higher or tied rates. Use a noninteractive dot with a meter-specific accessible name for prices outside the comparison, including other currencies and assets. The help button explains all three states and each icon opens its own rate preview without selecting a route. Give each icon a target of at least 24 × 24px. Stack icons beneath the route name when the ledger is narrower than 282px for two meters or 360px for three or four meters. When icons collide, are unavailable or exceed four, show the first winning meter and a count of additional minima with the full list in the popover.

Keep the neutral pin beside the current label in the selected row. In price order, show Auto or Pinned in the price summary even when the selected route has no quote. The selector offers Restore auto for a pinned route. The automatic choice count uses the filtered route list, which can be smaller than the manual menu and may include incomplete quotes.

The selection and comparison buttons are separate. The current row has a static label. Hovering over an alternative’s badge for 150ms or focusing it opens a [HoverPopover](../../src/components/ui/HoverPopover.tsx). Click, tap, Enter or Space pins it. Escape or an outside click dismisses it. Previewing a route never changes selection. Show each candidate amount and signed change together, explain opposing changes and the scope of the lowest marker, and list meters only present on the current route. Distinguish an unmatched rate, a zero baseline, conditional pricing and an unavailable quote.

In browse mode, compare matching meters with the same currency, unit and denominator. Show a range when their relative changes differ. Outside single-account route browsing, the first displayed meter determines the browse-mode lowest marker. In comparison mode, use complete quotes in the same currency and unit. Starting prices must also share the same [pricing tier](../../src/features/ModelList/pricing/priceMinima.ts). For different starting resolutions such as 720p and 1080p, show the candidate amount with a dash and explain the tier difference in the preview. Require a unique minimum among at least two comparable prices. Zero can win. A zero baseline produces no percentage. When browsing a single account, check all shared amounts before declaring a tie. If only a zero-baseline rate differs, show a dash and retain the individual comparisons in the preview.

Below 720px of card width, put the switches above variable-length rates or conditional guidance so the active price can change height beneath them. Compact single-amount rows can share a reserved price slot with the missing-price message. Keep the starting-rate badge in that measurement. Below 410px of list width, stack and right-align the comparison labels.

In the expanded comparison, put each comparable change inside its alternative route’s rate cell or beside its complete quote. Keep the current row free of relative changes. Retain incompatible-unit labels, group chip behavior and the existing meter grid breakpoints. [RightCode](../../e2e/modelListRightCodePricing.spec.ts) covers mixed changes and zero prices. [BananaRouter](../../e2e/bananaRouterModelPricing.spec.ts) covers keyboard access and missing meters. [Mixed routes](../../e2e/bananaRouterMultiRouteQuotes.spec.ts) covers touch and billing units.

## Selected route details

BananaRouter opts into `routeDetails: "selected"` on its account model-list profile. Within the existing disclosure, list comparable routes by billing unit and place the automatic or locked selection in the heading. Selecting any row pins the route on BananaRouter. On other sites pressing the current row leaves automatic selection unchanged. Restoring automatic selection keeps the card expanded.

Pair the automatic label with a green background. In a single-account route comparison use the same neutral pin in the expanded heading, next to Restore auto. Keep the existing amber treatment for other locked selections. Mark the selected row with a filled radio indicator and a tinted background. For a single comparison amount at 34rem and above, align the amount to the end and give the remaining width to the route description. Keep the 11rem gutter when aligning multiple meters. Tint the matrix base row and keep the total, weights and contributions together on a subtle background.

Show the current route's conditional rates once, with shared units and a base row only when published. Group equivalent time windows and pivot two independent selection axes into rows and columns. Preserve zero and missing prices separately. When the selected quote has weights, show the existing evaluator's contributions below the matrix. Skip empty sections, including the comparison list for an unlocked single route. [BananaRouter pricing E2E](../../e2e/bananaRouterModelPricing.spec.ts) covers the display and selection workflow.

## Access and price evidence

- Keep account eligibility, group membership, published prices and the current quote separate. An explicit plan restriction stays visible alongside published prices. When a price uses independent channel minima, label it as an estimate and explain whether the eligible channels or the whole catalog supplied those minima.
- A failed membership lookup with published ratios can still support switching candidate quotes. Label the candidates and show unconfirmed availability. A missing match in that list also leaves access unknown. The source capability policy continues to control which actions exist.
- API verification, CLI verification and the compatible-key list filter existing keys by the active confirmed groups. Preserve an explicitly empty scope. When membership is unknown, use all groups the model explicitly supports, independent of the candidate quote. Leave the filter unset if support is unknown too or groups do not apply. Verification preselects the first compatible key and leaves the selection empty if none match. Only confirmed account groups constrain key creation.
- Show a group access explanation once and retain any pricing link. A confirmed group can have no published price. Distinguish unsupported rules, a missing fixed unit price and missing source data. None of these supplies a zero price. When a tariff applies only to per-request groups, keep it as a labelled fact outside the token calculation.
- Preserve each native denominator and currency. Label the original amount or approximate conversion when shown as a reference, label estimates and preserve native quota rounding and adjustment notes. A specification-only model can expand without rates. An ID-only model with no further details has no disclosure.

## Audit raw pricing fields

Run `pnpm lint:pricing` offline after changing an adapter, a pricing source or a Dev Panel packet. Both `pnpm lint` and Vitest include this check. The [matrix](../../tests/pricingAudit/matrix.test.ts) compares account routes and [wire sources](../../src/services/modelPricing/audit/wire.ts) with the [raw packets](../../src/features/DevPanel/auditPackets.ts). It also checks public, personalized and fallback paths and records unsupported and management-only types. RouterPark has pricing disabled. ID-only catalogs have no amounts. Dahl assigns its fixed 1:1 quota in the adapter.

The [replay registry](../../tests/pricingAudit/registry.ts) runs the real parser or catalog builder for each packet. [Single-field probes](../../tests/pricingAudit/replay.ts) compare rates, rules, unit prices, group evidence and selected display fields. A copied native property cannot by itself prove consumption. Test competing sources separately with the higher-priority value absent. Examples include Sub2API channels, group rates, available groups and the shared LiteLLM table. For AIHubMix check the embedded billing and image JSON. For Kimi check the pricing columns in each deployment's Markdown table.

Missing sources, unknown pricing keys, unconsumed active fields, invalid values and failed scans fail the gate. Add a failing packet and its intended output test before updating the [declarations](../../src/services/modelPricing/audit/contracts.ts). Keep exceptions local to the relevant shape or fixture and identify the reason, such as an inactive billing mode or a higher-priority channel. A passing probe confirms an output changed in that scenario. It cannot establish the correct amount or cover unobserved provider variants.

The following PowerShell commands write sorted UTF-8 JSONL and demonstrate the expected failure on controlled mutations. The second command injects zero-priced 24h cache writes and known unmapped charges into audit copies only.

```powershell
$env:PRICING_AUDIT_JSONL = "pricing.jsonl"
pnpm lint:pricing
$env:PRICING_AUDIT_JSONL = "pricing-drift.jsonl"
$env:PRICING_AUDIT_SIMULATE = "1"
pnpm lint:pricing
Remove-Item Env:PRICING_AUDIT_SIMULATE, Env:PRICING_AUDIT_JSONL
```

In **Models → Dev panel → Current page → All sites**, expand **Pricing fields** and select **Simulate drift**. Copy JSONL exports all audit rows in the selected sample scope. The regular Models page in development builds shows counts across requests in that tab, independent of quote filters. Reloading clears this in-memory history. Cached catalogs have no raw-field evidence. Network drift emits a warning prefixed with `[pricing-audit]` and never gates a quote.

Version 1 counts field occurrences by site, source, fixture, normalized path, classification and value kind. Arbitrary keys collapse to `<unknown>` and dictionary keys to `*`. The development panel checks declarations synchronously. A `declared` field still needs offline replay. Shape-specific checks can also report known mappings or unsupported combinations. Offline `mapped` and `display-only` rows describe observed effects. See `reason` for ignored fields and source exclusions. A `cache-only` entry records a snapshot read. Production builds omit the audit UI, observer, contracts and translations. The [build guard](../../plugins/pricing-audit.ts) rejects rendered audit modules and diagnostic markers.

## Dev Panel workbench

Open **Models → Dev panel → Current page** in a development session. **Groups & routes** starts with a six-group New API packet. Expand the two hidden choices, lock express, inspect the selected comparison row and restore auto to return to vip. Other samples cover mixed billing units, endpoint changes, missing multipliers, candidate groups, bound keys, routing preferences and read-only references. **Edge cases** groups unavailable prices, ID-only and empty catalogs with explanations for sites without a source.

**All sites** groups every packet by shape. Filter the directory by source, open a shape, then select the whole shape or one site. Below 860px of canvas width, the toolbar scrolls with the cards. Open **Site directory** above the results. Search spans all sites, model IDs, display names and check terms such as `read-only`, `候选` and `缺价`. Clear it to return to your last scope. **Route cards**, **Detail cards** and **Token pricing** remain in the toolbar.

Each heading names the scenario. **Check mode** adds expected and forbidden outcomes to the interaction hint. It is a manual checklist. Price currency, width and check mode preserve selections. Canvas widths are maxima within the available space. Use a real resized browser to check viewport media queries. **Reset cards** restores local choices and disclosures. Changing scope or exiting discards card state. Sample saves never update an account. The drawer marks local previews with **MOCK**, fixture storage tools with **SEED** and diagnostics or cleanup with **DIAG**.

## Browser matrix

Run the complete controlled Chromium matrix from the repository root.

```sh
pnpm e2e e2e/bananaRouterBillingItems.spec.ts e2e/bananaRouterModelPricing.spec.ts e2e/bananaRouterMultiRouteQuotes.spec.ts e2e/bananaRouterSvgOnlyPricing.spec.ts e2e/bananaRouterToolbarZh.spec.ts e2e/modelCardAccountPricing.spec.ts e2e/modelCardPreview.spec.ts e2e/modelListCatalogFallback.spec.ts e2e/modelListCommonFlows.spec.ts e2e/modelListNativePrices.spec.ts e2e/modelListPartialPricing.spec.ts e2e/modelListPricingDiagnostics.spec.ts e2e/modelListQuotaBilling.spec.ts e2e/modelListRightCodePricing.spec.ts e2e/relayForAccountParity.spec.ts e2e/sub2apiModelPricingCard.spec.ts --project=chromium --workers=2 --retries=0
```

The default build skips [pricing diagnostics](../../e2e/modelListPricingDiagnostics.spec.ts). Run that spec separately with `--no-deps`, `AAH_E2E_DIAGNOSTICS=1` and `AAH_EXTENSION_DIR` pointing to a development-mode build with current E2E metadata.

For a focused check, run `pnpm e2e e2e/modelCardPreview.spec.ts e2e/modelCardAccountPricing.spec.ts --project=chromium --retries=0`. [Account pricing](../../e2e/modelCardAccountPricing.spec.ts) uses intercepted native responses in the ordinary Models page. This includes a narrow German plan card in dark mode with comfortable density. The [preview workflow](../../e2e/modelCardPreview.spec.ts) covers the drawer presets, focused shortcuts, all ten shape filters and the six-group price and lock transitions. It checks the mixed grid at 1536px and stack at 390px and verifies mock action isolation. Its independent model inventory includes the expected empty catalog. These checks cover rendering and interaction with controlled inputs. Live availability, billing and writes require separate evidence.

### Coverage by primary site

The [registry check](../../tests/features/DevPanel/modelCardScenarios.test.ts) compares the union of account and management identifiers with the primary assignments and checks every applicable account source against the actual replay results. The 58 identifiers include 49 with a model source (40 direct, seven provider catalogs and two runtime-key catalogs), two without a source (VoAPI v2 and NofxOne) and seven management-only types. The 65 packets produce 79 cards. A packet can return several models, or none. Shapes organize the samples. They never select a layout.

| Shape | Sites | Packets | Cards | Distinguishing cases |
| --- | ---: | ---: | ---: | --- |
| 01 Common ratios | 10 | 13 | 13 | Six-group overflow, equal and unequal ratios, direct, call and cache prices, time windows, unresolved expressions |
| 02 Protocol variants | 7 | 7 | 7 | Group mapping, context boundaries, cache uncertainty, multimodal and dual per-call rates |
| 03 Group access | 2 | 5 | 7 | PM-API candidates, unknown, empty and unpriced groups. Cubence flat, scheduled and tiered prices |
| 04 Mixed routes | 3 | 4 | 7 | Automatic, pinned and restored offers, missing multipliers, endpoint overrides and conditional units |
| 05 Bindings and preferences | 3 | 7 | 9 | Key-bound rates, image sizes, missing groups, runtime IDs, routing context and simulated saves |
| 06 Catalog details | 7 | 10 | 13 | GPT-GOD group credits, public, personalized and fallback catalogs, specifications, cache lifetimes, regional currency and incomplete rates |
| 07 Unit and mixed pricing | 6 | 6 | 10 | Daya discounted text and image placeholder, Refable conditional call price, PM-Plan eligibility and channel minima, Grsai credits and variable cost |
| 08 Meters and references | 5 | 6 | 6 | Promotion windows, missing inputs, unpriced extras and independent official, VIP and text references |
| 09 Native quota | 3 | 3 | 4 | Token consumption, real zero output, adjustments, label-only and unpriced rows |
| 10 IDs and unavailable sources | 12 | 4 | 3 | Runtime IDs, disabled pricing, empty discovery, VoAPI v2 and NofxOne without model sources, and seven management-only types |

Cross-cutting cases stay with their site. Sub2API belongs to Direct because its primary source is the [account model plaza](../../e2e/sub2ApiModelPlaza.spec.ts). Its shape 05 packets exercise the key fallback, including ID-only discovery. New API covers time windows under 01 and PM-Plan combines eligibility and estimates under 07. Filtering by site keeps all its packets, even when several use the same model ID. Mixed mode counts each packet once. The [RelayFor workflow](../../e2e/relayForAccountParity.spec.ts) checks the account request and catalog refresh. [Common flows](../../e2e/modelListCommonFlows.spec.ts) cover API credentials, source switching and comparison.

### Geometry and keyboard checks

[Layout assertions](../../e2e/utils/modelCardLayout.ts) measure styles and rendered edges at default density and text size. The single OpenRouter fixture constrains the surrounding host to test disclosure content at 543, 544, 545, 719, 720 and 721px. The fixture keeps the card’s production CSS. Each row below checks keyboard focus, stable disclosure position, spacing, wrapping, summary and expanded meter counts independently.

| Packet | Site | Summary rates | Offer meters per row | Base meters | Alignment |
| --- | --- | ---: | --- | ---: | --- |
| route | BananaRouter | 1 | 1, 1, 3 | 0 | Single and multi-meter route grid |
| detail | OpenRouter | 3 | None | 3 | Base grid and long facts |
| new-api | New API | 4 | 5, 5 | 5 | Both groups against base |
| sub2api | Sub2API | 3 | 4 | 0 | Final key-bound rates and their source |
| pm-candidates | PM-API | 2 | 3, 3 | 3 | Both candidate groups against base |
| refable | Refable | 2 | None | 2 | Token base excludes conditional request fact |

The `new-api` packet uses equal multipliers to expose both group rows without changing the base quote. The separate `six-groups` packet uses six unequal multipliers for overflow, locking and restoring auto. Production group selection also checks unequal multipliers at 1536, 1100 and 390px. OpenRouter fallback adds four base rates with a prompt-length override. It checks a single line at 1280px and wrapped lines at 390px. Measure the space between rendered rate edges. A wrapper with `display: contents` can report the expected CSS gap even when another element lays out its children.

## Adding a card type

Register each site once in [modelCardScenarios.ts](../../src/features/DevPanel/modelCardScenarios.ts). Give each protocol variant a stable packet ID, source scope and description. Add its interaction hint, expected result, forbidden outcome and optional search terms to [modelCardChecks.ts](../../src/features/DevPanel/modelCardChecks.ts). Supply native inputs and replay them through the production parser and adapter in [modelCardLoaders.ts](../../src/features/DevPanel/modelCardLoaders.ts). Use [fixed scenario inputs](../../src/features/DevPanel/modelCardUsage.ts) for conditional quotes. Add independent model IDs, visible and forbidden values, action arguments and disclosure assertions. Extend `modelCardCases` for new geometry. Update the matrix above when counts change.
