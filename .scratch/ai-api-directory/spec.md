# AI API Directory consumer prototype

Status: ready-for-agent

Baseline: `2d5c89b49cf09be9c713b49bd8b0eb6046deffc5` (`origin/main` fetched and equal on 2026-12-01).
This integration and its device-local configuration are new and unreleased; no migration or personal-backup format change is needed.

## Scope and operator setup

The import/export page now browses the configured directory directly. A user can save a public site as a bookmark or open an ordinary account draft after review. Advanced paste/upload JSON remains available for previews. The panel also offers manual contribution of sanitized site observations after a separate opt-in and JSON review.

Configure an HTTPS directory base in Import/Export, save/check its state, then explicitly enable directory import on this device. The base is intentionally empty by default because no production deployment address was supplied. Server defaults remain closed. Device settings use `aiApiDirectorySettings_v1` outside the personal preferences/backup format, with a shared write lock.

## Contract decisions

- The delivered directory API, not the earlier UX draft's proposed flag shape, owns the wire contract: `GET <base>/api/directory/flags`, schema `"1"`, `updatedAt`, `ttlSeconds`, `minExtensionVersion`, `notice`, `directoryImportEnabled`, `directoryWebBridgeEnabled`, `observationContributionEnabled`.
- The server folds its emergency breaker into disabled capability booleans. The client ignores arbitrary remote notice text and displays local translations. Missing/invalid/expired/future/HTTP-error responses and unsupported versions close both import paths. The context-local cache lasts at most 60 seconds and never exceeds the server expiry; explicit actions refresh it. Requests omit credentials/referrers, reject redirects, and time out after five seconds. A newer check supersedes an older response.
- Effective import is remote import permission AND device-local opt-in. The bridge additionally requires remote bridge permission and the exact configured directory origin. No wildcard host or subframe is accepted. Local intent survives remote failures; revocation while a check is in flight closes that check.
- `/api/directory` returns the public v1 export envelope; advanced import also accepts a single public site DTO. Known public fields are allowlisted, unknown fields (including credentials) rejected. HTTPS addresses reject userinfo, queries and fragments and retain path prefixes verbatim. For the UX's bookmark-only case, a missing `apiBaseUrl` is accepted conservatively; no prefill is then allowed.
- Only `full_account` plus a locally known account site type and API URL can prefill. `bookmark_only`, `managed_site`, `unknown` and unknown adapter identifiers remain bookmark candidates. No managed-site support is inferred. The delivered eight-site initial catalog is bookmark-only; the full-account browser case is a controlled fixture, not a claim of Groq account support.
- Bookmark duplicates are detected by all listed endpoint origins against bookmarks and saved accounts. Default imports skip duplicates; an explicit update edits only bookmark name/URL and preserves tags/notes. Partial results retain saved/skipped/failed/blocked outcomes. No existing account is updated.
- Prefills use `source: "ai-api-directory"`, preserving site name, API URL and adapter/auth hints. The existing account form owns subsequent user editing and credential entry. Temporary requests use independent, short-lived `uiHandoff` channels, not sponsor or backup payloads.

## Website bridge

Send only to the page's own origin:

```ts
window.postMessage({
  type: "ALL_API_HUB_DIRECTORY_IMPORT_REQUEST",
  requestId: "unique-request-id",
  schemaVersion: "1",
  site: publicDirectorySiteDto,
}, window.location.origin)
```

The content script validates the window/origin and strict DTO, forwards the request through the existing typed background transport, and responds to that origin with:

```ts
{
  type: "ALL_API_HUB_DIRECTORY_IMPORT_ACK",
  requestId: "unique-request-id",
  schemaVersion: "1",
  extensionVersion: "4.12.0",
  status: "accepted" // or "rejected"
}
```

`accepted` means a temporary preview was staged and the extension confirmation tab opened, never that an account/bookmark was saved. The background independently validates the browser-provided sender URL/frame and gates. Pending previews cannot replace an unclaimed request in that browser window. Replayed page IDs are ignored. Invalid DTOs from an allowed origin receive `rejected` without forwarding their private fields.

ACK timing includes a fresh remote permission check and opening the confirmation page. The website's agreed 800 ms fallback may therefore appear on a slow connection before a later ACK; the extension never claims acceptance before confirmation navigation succeeds. No production website deployment or latency guarantee was tested.

## Manual observation contribution

- The current directory's `observationContributionEnabled` must be explicitly true and its minimum extension version satisfied. The directory folds the global kill switch into the capability. Both preview generation and submission fetch fresh flags. The local consent timestamp starts absent and is discarded on opt-out or when the directory address changes.
- The batch uses `2026-05-26` and `all_api_hub_extension` with explicit consent. It includes one site entry per eligible HTTP(S) origin from enabled accounts, a coarse classification for mapped adapters, and a positive `check_in` capability when a probe matched a method. `observedAt` is the batch creation time. The origin omits every URL path, query and fragment. IPs, hosts outside recognized public DNS suffixes, userinfo and sensitive-looking hosts are excluded. Public DNS syntax alone cannot establish how a particular hostname is used, so the full outgoing body and destination appear in the manual preview.
- `POST /api/observations` sends the exact reviewed JSON without credentials; transient errors preserve the same JSON and batch ID for a manual retry. Upload caps follow the directory contract of 500 observations and 256 KiB. Intake success means the batch was accepted for directory review.

## Acceptance and retained evidence

See the [import and bridge acceptance report](artifacts/acceptance.md) and the [observation contribution acceptance report](artifacts/observation-acceptance.md) for the behavior matrices, commands, screenshots and remaining browser/deployment limits. Maintained regressions live in `tests/services/integrations/aiApiDirectory`, `tests/features/ImportExport/directory`, the existing account-prefill/search tests, and `e2e/aiApiDirectory.spec.ts`.

New content/background wiring uses the existing runtime messaging and session-storage adapters and adds no permissions. Chrome is the exercised browser; Firefox/Safari execution remains unverified. All nine application locales and settings-search targets are synchronized. No additional product telemetry is added for this local prototype.

Review-only screenshots/logs and the one-time locale authoring script are retained under ignored `artifacts/`; this spec and maintained tests are the durable Git entry points. No new general agent guidance qualified for persistence.
