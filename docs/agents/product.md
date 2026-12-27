# Product Guidance

Read the section that matches the change.

## Integration defaults, validation and UI

Start from the user's task and the closest established project workflow. Within verified backend constraints, follow explicit user choices and use consistent project conventions for defaults, validation, language and interaction. Reuse suitable shared components and policies; depart from them when the task or provider contract warrants it, and explain the benefit. Preserve existing saved values when editing.

Use the official experience to discover capabilities, constraints and usability opportunities. Distinguish verified backend requirements from frontend choices, and choose the extension's behavior for consistent, effective task completion. Local validation should protect correctness and provide useful feedback; use backend validation for changing business rules when it reliably rejects invalid requests. Retain the project's identity, data integrity, secret-handling and write-recovery safeguards.

Judge the result by task completion, clarity, effort and recovery across the actual UI states. Keep useful capabilities discoverable and communicate uncertainty where it affects decisions. Record deliberate differences and verify the intended outcome against both the existing project experience and the upstream contract.

For model cards, follow the [shared layout and pricing contract](../development/model-card-layout.md) for single-account route comparisons, amount placement and per-offer channel statistics.

When optimizing busy views such as the model list, measure resource use during representative interactions. Trace repeated computation across data loading, filtering and rendering, then compare the same interactions after the change.

## Dependency selection

- For dependencies bundled with the extension, make size decisive only when measured output, startup, memory, or distribution impact is material; bundled code adds no per-use network request.

## UI primitives

- Use the configured shadcn CLI as the baseline for a new supported primitive (`pnpm shadcn add <component> --yes`), then adapt aliases, exports, design tokens, floating layers, i18n, and project lint requirements. Overwrite an existing baseline only when replacement is in scope.
- Preserve needed generated dependencies; lockfile noise alone is not a reason to reimplement the component.

- Use `InlineMessage` for short contextual guidance, local status and operation results. Keep ordinary text muted and express status tone in the icon; put an inline action in `NoticeActionButton`. Use `role="note"` for static guidance and `role="alert"` for errors that need immediate announcement.
- Keep `Alert`/`Notice` for substantial warnings, grouped details, multi-step recovery or multiple actions; do not select a container solely from its tone. Field-bound descriptions/errors belong to `FormField`, and floating page notices belong to `ContentNotice`.
- Below `sm`, including 340–400 px extension popups and narrow side panels, omit the footer Cancel button when the dialog header already has a close (×) button. Let the task actions use the full footer width.

## Options page motion

- Sidebar pages already share `src/features/OptionsMenu/OptionsPageTransition.tsx`. Reuse that boundary instead of adding entrance/exit animations to each page. Direction follows the sidebar order; timing, reduced motion, and loading transitions stay centralized.
- Direct page blocks are selected automatically. Shared `PageHeader` and `Card` containers remain whole visual units. For nested layouts, mark a wrapper with `data-page-motion-group` to expose its immediate blocks; mark a major block with `data-page-motion-item` to keep its contents together. Group traversal is bounded to avoid animating deep control trees.
- For independently animated list cards, use `data-page-motion-list` on the list and `data-page-motion-item` on each row. Only rows intersecting the viewport participate; a long list must not create animations for every record.
- During initial data/layout loading, expose `data-options-page-pending` and remove it when the content is ready. The shared transition waits before entering, shows the loader only after 700 ms, and fades it out before entry. Later data updates do not replay the page entrance.
- If loaded data precedes deferred row rendering, set `data-page-motion-wait-for` to a descendant selector (existing lists use `[data-page-motion-ready-item]`). Keep it absent for empty lists. This render wait is bounded and complements the data-loading marker.
- An arrival already carrying an `anchor` or `highlight` param (deep link, settings-search result, overview action) scrolls to that target while it mounts, so it fades in place instead of sliding: a vertical offset would be measured by the landing scroll and leave the target shifted once the page settles.
- Keep the native `framer-motion/mini` playback path: it preserves final styles before clearing keyframes. Avoid another animation or CSS transition controlling the same container's transform/opacity concurrently; animate a separate outer container when needed.
- When changing this contract, use the focused browser checks in `e2e/optionsPageMotion.spec.ts`, including fast navigation, refresh, data-heavy cards, scrolled exits, and reduced motion.

## Analytics

- For new or materially changed product behavior, decide whether adoption or outcome measurement needs existing telemetry, a new action/result, or a settings snapshot. No new event is needed when existing evidence is adequate; report only material decisions or gaps.
- Record controlled booleans, enums, counts, durations, and status categories. Exclude URLs, hosts, paths, raw IDs, names, credentials, prompts, responses, user-entered text, backend messages, and stack traces.
- Update typed payloads, privacy allow-lists/sanitizers, affected snapshot builders, and focused tests together when analytics fields change. For high-volume passive signals, prefer persisted daily summaries over individual captures.

## Settings search and deep links

- When settings controls are added, renamed, moved, or removed, update their search definitions and deep-link targets together. Relevant owners include `*.search.ts`, `searchTargets.ts`, DOM IDs, URL anchors, and `ANCHOR_TO_TAB`.
- Share target-ID constants between UI and search/navigation. Use focused unit/component coverage for search and anchor contracts; use E2E only for unresolved browser integration risk.

## Publishing product announcements

Maintain the feed in [`public/product-announcements.json`](../../public/product-announcements.json). Keep `schemaVersion: 1` and the `announcements` array so released clients can continue to refresh general announcements. Give each entry a unique `id` and provide `revision`, `severity`, `startsAt`, `expiresAt`, and localized `content`. The start time is inclusive and the expiry time is exclusive. Use UTC timestamps with the `Z` suffix.

Increase `revision` when an update needs renewed attention: a newer revision becomes unread and clears an older dismissal. Keep the revision unchanged for copy corrections that should not notify users again. Read state and dismissal are independent; reading clears the info dot, while visible warning/critical notices keep their risk count until dismissed or no longer applicable. Older timestamp-only read records inherit their cached revision; records absent from the cache remain read until their next known revision can be recorded.

The table shows the fields that control the audience. Use the [complete test fixture](../../tests/services/productAnnouncements/fixtures/browser-targeting-feed.json) to rehearse a release locally.

| Audience | Feed array | Example fields |
| --- | --- | --- |
| Firefox only | `targetedAnnouncements` | `{ "browsers": ["firefox"], "affectedVersions": ">=4.13.0 <4.14.0" }` |
| Chrome and Edge | `targetedAnnouncements` | `{ "browsers": ["chrome", "edge"], "affectedVersions": ">=4.13.0" }` |
| Entire Chromium family | `targetedAnnouncements` | `{ "browsers": ["chromium"], "affectedVersions": ">=4.13.0" }` |
| All browsers | `announcements` | `{ "affectedVersions": "*" }` (omit `browsers`) |

The planned minimum client version is **4.13.0**, provided that release includes browser targeting. If the feature ships later, use the actual first supported version as the lower bound. The browser, `affectedVersions`, and time window must all match. A targeted entry requires a non-empty `browsers` array containing case-sensitive values from `chrome`, `edge`, `chromium`, `firefox`, and `safari`. The client hides the entire targeted entry if any value is invalid or the browser is unrecognized.

The Firefox and Safari WXT build targets identify those browsers. Chrome and Edge share the Chromium build. The background matches the `Google Chrome` brand for Chrome and the `Microsoft Edge` brand or Edge UA token for Edge. The `chromium` target covers Chrome, Edge, and other Chromium browsers that report the `Chromium` brand, a `Chromium/` UA token, or a distinct Brave, Opera, or Vivaldi signal. A generic `Chrome/` compatibility token alone matches only general announcements. Chrome shows an entry once when its targets include both `chromium` and `chrome`.

Brand matching depends on the signals reported by the browser. Vivaldi can report only Chrome-compatible brands by default, which can match Chrome targeting. Avoid `chrome` or `edge` for announcements that must strictly exclude browsers masking their brands. Use `chromium` when the announcement applies to the whole family.

1. Confirm that the first client version with targeting has shipped on the intended browser channels. Put targeted entries exclusively in `targetedAnnouncements` and keep general entries in `announcements`.
2. Set the actual first supported version as the lower bound in `affectedVersions` and apply any additional version constraints, such as `>=4.13.0 <4.14.0`. Older clients read only `announcements`. When moving an already published general notice, older clients may continue to show the cached general text until they refresh successfully or the original entry expires.
3. Run `pnpm exec vitest run tests/services/productAnnouncements`. Verify the candidate feed on a matching and a non-matching browser. Run `pnpm check:product-announcements:legacy` to check it with the actual 4.12.0 parser from local Git history. Pass a JSON path as an argument to check a different candidate file. If a shallow clone lacks the old revision, run `git fetch origin tag v4.12.0` first. Publish the feed separately after review.

## User-facing errors

- Provide useful local feedback when backend messages are absent or unsuitable, while preserving safe upstream codes/messages that help the affected user recover.
- Private UI and local logs may retain useful diagnostics after redacting credentials, tokens, cookies, session/refresh secrets, authentication payloads, and authentication headers. Telemetry and external reports must not include raw backend messages or secrets.
