# Review guide

Use this guide for local cold-start reviews, automated PR reviews and human review. The linked domain guides own implementation policy.

## Review scope and severity

- Review the diff against the agreed base and spec, following affected callers only to establish a concrete consequence. Keep unrelated cleanup outside the review.
- Distinguish original user requirements from agent-authored specifications and implementation assumptions. Agent-generated artifacts do not independently authorize behavior changes or establish new requirements. Verify disputed constraints against the original request and existing behavior before enforcing them.
- **Blocker:** a demonstrated correctness, data-loss, security/privacy or contract regression, including missing behavior coverage where a material regression cannot otherwise be ruled out. Resolve before delivery.
- **Should-Fix:** a concrete maintainability, ownership or recovery defect with a reachable impact that tooling does not cover. Resolve within scope or escalate the decision.
- **Nit:** an optional improvement with no material impact. Omit low-value style and preference comments.
- Verify each suspected finding against current code, callers, tests and the applicable policy before reporting. Account for existing guards and deliberate exclusions; an unfamiliar pattern alone is not a defect.
- Give each finding a changed location, trigger, consequence, supporting evidence and required outcome. Separate confirmed defects from missing evidence; avoid speculative findings and duplicates.
- **Functionality and automation:** Prioritize effective task completion, functional coverage, and reliable automation. Treat unnecessary manual intervention, reduced automation, narrower compatibility, and additional prerequisites as potential regressions.
- **Proportionate safeguards:** Require concrete evidence of a reachable risk before recommending stricter behavior. Prefer solutions that preserve functionality and automation while addressing the demonstrated risk. Do not treat greater restrictiveness as inherently more correct.
- Follow [integration validation policy](docs/agents/product.md#integration-defaults-validation-and-ui): do not flag missing client-side duplicates of volatile third-party website validators when the backend safely rejects invalid input with actionable feedback; retain checks for identity, credentials, units, request semantics and uncertain writes.

## Tooling-enforced — do not flag

Use the actual results and trigger rules in [Git hooks](.husky/README.md), [package scripts](package.json) and [ESLint configuration](eslint.config.js). Do not repeat deterministic diagnostics as review comments when the applicable check already owns them. Skipped checks are not passing evidence; a bypass or an uncovered behavioral defect still warrants review.

- **Husky / lint-staged:** staged-file formatting/lint fixes, staged test-file execution and conditional i18n, color, typography and permission checks; pre-push range selection for compile/knip. Hooks do not replace affected-behavior tests.
- **Prettier:** whitespace, quotes, semicolons, import ordering, Tailwind class ordering and Markdown layout under [.prettierrc.mjs](.prettierrc.mjs), including unwrapped prose. YAML needs an explicit format check because lint-staged does not select it.
- **`compile` / tsgo:** TypeScript assignability, signatures and other compiler diagnostics.
- **ESLint fundamentals:** recommended JS/TS rules, inline type imports, unused variables, React Hooks rules/dependencies and configured JSDoc presence/description checks.
- **ESLint runtime boundaries:** direct console use outside the logger, direct WebExtension globals outside browser adapters, and dynamic imports outside the registered caller/target allowlist.
- **ESLint domain imports:** options-page internals, backend-specific API imports, the legacy account-mainline API facade, New API family boundaries, detection-to-active-onboarding dependencies, AI API-to-account-service dependencies and runtime `SITE_TYPES` owner restrictions.
- **ESLint UI imports:** retired Heroicons and Lucide aliases, feature edit/refresh icons, shared workflow/sidebar/help icons, named Lucide imports, shared Tooltip and notification facade ownership.
- **`knip`:** configured unused files, exports, types and dependencies.
- **`lint:colors` / `lint:typography`:** configured color-token baseline and typography restrictions; review rendered hierarchy and usability separately.
- **`i18n:extract:ci` / `i18n:status` / `i18n:integrity`:** extractable-resource integrity, completeness and settings-search translation-key coverage. These do not establish translation meaning or intentional key removal.
- **`commitlint`:** Conventional Commits for commits and PR titles, including the configured 120-character header limit and inherited body rules.
- **Permission warnings:** the manifest-input hook and [permission-warnings workflow](.github/workflows/permission-warnings.yml) compare native Chromium warning output with its baseline; review permission necessity and cross-browser behavior separately.
- **`docs:check`:** docs tests, internal links and the VuePress build (`pnpm --dir docs run docs:check`) for docs-site changes. Root and agent Markdown still need their own reference/consistency review.

## Non-negotiable invariants

Check the relevant contracts below; use their owners for details rather than creating parallel policy in review comments.

- [ ] **Storage transactions:** cross-context read-modify-write takes the registered storage write lock and reads inside it; locks are non-reentrant, mutation APIs own updates and outside writers join the same lock. A failed read must preserve the unknown stored value. See [storage guidance](docs/agents/storage.md).
- [ ] **Credential and identity isolation:** keep console/session credentials, inference keys, deployment origins, account identities and browser profiles scoped to their verified roles. Validate rotating replacements against the expected identity; never replay uncertain writes or silently switch account/region. See [site integrations](docs/agents/site-integrations.md) and [domain context](CONTEXT.md).
- [ ] **Browser security:** cookie/DNR/header overrides and temporary browsing contexts must preserve scope and cleanup. Web-accessible resources (WAR) fail closed on canonical origin/path even under Firefox MV2's broader exposure. Check [manifest configuration](wxt.config.ts) and the affected browser adapter/entrypoint.
- [ ] **Request budgets:** every registered site type has an explicit policy; shared adapters do not imply shared limits. Preserve origin-keyed scheduling and 429 cooldowns without automatic transport replay. See [request limits](docs/agents/request-limits.md).
- [ ] **Architecture and domain:** preserve thin entrypoints and service ownership from [repository boundaries](AGENTS.md#project-boundaries); keep account/managed-site types, adapter capabilities, canonical models, native resources and check-in intent/readiness/admission/outcome distinct as defined in [CONTEXT.md](CONTEXT.md).
- [ ] **Async ownership:** reset, source changes and replacement runs invalidate stale work; old completions cannot overwrite current UI, clear a newer run or start writes for the wrong target. Use the session contracts in [CONTEXT.md](CONTEXT.md).
- [ ] **Compatibility:** inspect affected Chromium, Firefox MV2 and Safari API/permission behavior, including worker lifetime, WAR and native-cookie isolation. Follow [browser validation](e2e/README.md) and [wxt.config.ts](wxt.config.ts); justify permission-baseline changes with intended behavior.
- [ ] **Analytics privacy:** payloads stay within the controlled boolean/enum/count/duration/status allowlist, with typed contracts and sanitizers updated together. Exclude URLs, hosts, raw IDs, user text, secrets, backend messages and stack traces. See [product guidance](docs/agents/product.md#analytics).
- [ ] **Settings and recovery:** keep search definitions, target IDs, anchors and navigation mappings synchronized; review empty, failed and partial outcomes for useful recovery and safe error disclosure. See [product guidance](docs/agents/product.md).
- [ ] **Locales and catalogs:** inspect removed keys, interpolation, plurals and meaning even after extraction passes. Check affected catalog/README locales and docs navigation together under [i18n guidance](docs/agents/i18n.md) and [documentation rules](AGENTS.md#documentation).
- [ ] **Regression evidence:** changed behavior has focused assertions for its failure, boundary and stale-run risks, using browser tests when lower-level tests cannot establish the contract. Apply risk-proportional [task acceptance](docs/agents/task-acceptance.md).

## Keeping this guide sharp

- Update `REVIEW.md` or `.coderabbit.yaml` only when concrete evidence from a revert, escaped regression, multi-round review failure or recurring reviewer false positive shows a durable gap not covered by existing docs or tooling.
- Graduate deterministic checks into ESLint, Husky hooks or CI where practical, then move the rules into [Tooling-enforced — do not flag](#tooling-enforced--do-not-flag).
- Prune stale rules when the underlying code or check changes to keep review instructions compact and useful.
