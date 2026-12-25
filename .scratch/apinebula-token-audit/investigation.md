# APINebula access-token investigation

Date: 2026-12-25
Repository: `qixing-jk/all-api-hub` at `6cd47866dc`

## Finding

APINebula's public documentation describes its user-facing “API token” / “API Key” as an inference credential. It says to copy the plain key (usually `sk-`, without `Bearer`) and use it as `Authorization: Bearer <key>` against `https://api.apinebula.org/v1/chat/completions`; it also points to `/v1/models` for the key-visible model list. This is a different credential role from the New API-family account `access_token` in All API Hub. A user entering an inference API key where the extension expects account authentication may therefore be describing a real mismatch in terminology/credential use.

This evidence does not establish that APINebula uses a different account API protocol. The public console status response identifies an API-compatible console surface (`/api/status`, 200) and advertises the account console/API domains, but its version field is empty. No authenticated account session was available, and no account identity, account API-key inventory, account-token issuance, refresh, or credential-to-user binding flow was verified. Do not claim that APINebula account endpoints accept or reject its inference keys from this evidence.

## Repository contracts inspected

- No `apinebula` registration or provider adapter exists in `src`, `tests`, or the integration guide.
- New API-family account completion treats a returned `access_token` as the saved account PAT. A newly created PAT is rechecked by fetching user info with that PAT, while an existing PAT retrieved through a recognized dashboard session is returned after user info was fetched with the dashboard bearer; that session token itself is not persisted as `account_info.access_token` (`src/services/apiAdapters/newApi/account/accountCompletion.ts`, `src/services/accountSiteOnboarding/contentSession/newApiAuthBundle.ts`, `src/services/accountSiteOnboarding/contracts.ts`).
- The dashboard extractor refreshes through the same-origin `POST /api/user/auth/refresh`, validates origin and response shape, and requires a stable user ID before yielding transient auth. Those behaviors are conditional on the New API AuthBundle contract; they are not established for APINebula.
- Persisted access-token requests use the account's selected auth type and site API origin; compatible account operations use the New API-family request/auth machinery and user identity. Auth headers and endpoints vary by operation/variant, so the public inference API's Bearer example is not evidence that an inference key can authenticate account operations.
- The account-family token inventory and native key-resource flows are separate from `account_info.access_token`. Token-key normalization/resolution in `src/services/accountTokens/tokenKeyResolver.ts` resolves masked API-key inventory entries; it is not discovery or refresh of the saved account PAT.

## Public evidence and limits

- `https://docs.apinebula.com/docs/quickstart/create-api-key`: documents personal/team context selection, creating a token in “令牌管理”, copying a plain API key (usually `sk-`), and Bearer use for the inference API.
- `https://docs.apinebula.com/docs/model-groups/create-auto-token`: describes Auto-group inference keys and the same inference Bearer scheme.
- `GET https://apinebula.ai/`: public console shell and static frontend assets returned successfully.
- `GET https://apinebula.ai/api/status`: public status/config response returned successfully; `version` was empty and it advertised inference endpoints separately from the console, including `api.apinebula.org` and `api.apinebula.ai`.
- Read-only unauthenticated GETs to `/api/user/self` and `/api/user/token` returned 401 with no useful body. These do not establish route semantics, key compatibility, or authenticated behavior.
- No login, credential, browser profile, mutation, or real account state was used. No Chromium extension workflow was run because there was no authenticated session to validate and no code change was indicated by the public evidence.

## Recommendation

Do not add an APINebula-specific “access-token” extraction or persistence path based on the published inference-key instructions. Keep the product boundary as a New API-family account integration only if a future authorized investigation confirms its account identity, account endpoints, auth/session flow, and native key inventory against the existing contracts. If the original report is about pasting an `sk-` API key into the account credential field, clarify that it is currently documented for inference and cannot be treated as an account PAT without a verified account-endpoint contract. The smallest next evidence step is a user-provided sanitized trace or an explicitly authorized isolated authenticated session that records account-origin identity and credential behavior without writes.
