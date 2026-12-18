# Local developer data bridge

The developer bridge is included in production extension builds and defaults to off. It requires developer mode, the optional `nativeMessaging` permission, a registered local host, an enabled bridge switch, and explicit consent. By default, you select individual domains for the current browser session. Closing the browser resets that consent.

Supported desktop browser targets are Chrome, Edge, and Firefox. Safari uses the existing containing-app native messaging route and is not covered by this independent host registration flow.

## Register the host

Install Node.js, open **View setup steps** in the bridge settings, and run the prefilled command from the repository root. The Node.js script works without pnpm, installing dependencies or building the extension. Store builds use their published IDs by default. Unpacked or development builds need their current extension ID passed explicitly.

```powershell
node scripts/dev-bridge/register.mjs --browser chrome --extension-id "<extension-id>"
pnpm dev:bridge:register -- --browser chrome --extension-id "<extension-id>"
pnpm dev:bridge:register -- --browser edge --extension-id "<extension-id>"
pnpm dev:bridge:register -- --browser firefox --extension-id "<gecko-extension-id>"
```

Registration writes a user-level native messaging manifest and, on Windows, a per-user registry entry. If an extension ID changes, rerun registration for the new ID. The host executable path points into this checkout, so removing or moving the checkout requires registration again.

## Enable and read snapshots

Unlock developer mode, open the Basic Settings general tab, enable the bridge, and select only the data domains required by the external tool. The default snapshot removes credential-shaped fields and account identity. Masked mode additionally includes account origins. Account identifiers are replaced with per-snapshot ordinal references.

The host writes one JSON file per authorized domain under the user data directory. Reads use a Windows named pipe with a protected DACL for the current Windows user SID and a mode-0600 Unix socket on macOS and Linux. Multiple clients can read concurrently. Each client sends a self-reported name, requested domains, and receives a per-domain snapshot response. The host audits snapshot writes, deletions, and pipe reads in the extension's local diagnostic history.

Set a bridge access password in the extension before reading data. Only a salted PBKDF2 verifier is stored by the extension. Configure the same password in each agent or MCP server environment as `AAH_DEV_BRIDGE_TOKEN`. Every read request, including raw access, requires this value. See the [agent guide](../agents/dev-bridge.md) for environment injection, the owner handoff, scoped verification and exit codes. The [user guide](../docs/dev-bridge.md) walks through setup. The read CLI is a one-shot process and does not implement an MCP server.

The CLI reads `AAH_DEV_BRIDGE_TOKEN` from its environment and submits it with each request. Snapshot files contain encrypted data. The encryption key exists only in the browser session. Software without the password cannot read through the bridge, though this does not protect against malicious software that can read the agent's local environment or MCP configuration files.

### Choose the scope and duration

The bridge starts with no domains and no raw access. After setting a password, choose **This session**, **5 minutes**, **1 hour**, **24 hours**, or **Until revoked** separately for snapshots and raw account reads. Selecting a duration alone changes nothing.

- **Data domains** controls redacted or masked snapshots. Toggle individual domains or use **Select all domains**. Switches take effect immediately and share the current deadline, initially the end of this browser session. Use **Apply duration** to set a new deadline for the selected domains. Clearing the last domain resets the next selection to session access.
- **Raw account access** lets tools with the password read the complete saved record, including credentials. Search and check one or more accounts. **All current accounts** includes filtered and disabled rows. Review the selection and explicitly grant access. The default is five minutes for the entire fixed set. If the account list or an account identity changes between selection and confirmation, the bridge refreshes the choices and asks you to select again. Reusing a local ID does not transfer your selection to another account. Each request must still specify one reference. Raw values travel only in the authenticated response and are never written to snapshot files or audit events.
- **Revoke raw access** ends only raw reads. Revoke before choosing another account or duration. Clearing snapshot domains, including Accounts, leaves a separately granted raw permission in effect. For example, you can keep Runtime snapshots for a session and allow raw reads for one account until revoked, without sharing Accounts snapshots.

Closing the browser clears session grants and ends five-minute raw access early. Other timed grants survive a restart with their original deadlines. When one grant expires, the settings panel shows which access ended and which remains active. The bridge closes when the last grant expires. Use **Revoke access and delete snapshots** or turn the bridge off to end both immediately. The access password remains configured unless you reset the section.

Each raw grant gets a random ID that survives restoration and snapshot edits. The verifier sends `--grant-id` and the number together in `accountRef` as `{ ref, grantId }`. Older extensions reject that structured reference. Manual calls without `--grant-id` retain numeric lookup against the current grant and cannot detect a replaced grant. Always keep the ID when using a copied command.

The saved grant records the selected scopes, snapshot detail, the selected stable account IDs (legacy single and all-account targets retain their original binding), deadlines and an identity fingerprint. It contains no copy of the credentials. The fingerprint binds consent to this installation, password verifier, supported domains, account identities in bridge reference order and the saved account order. Adding, removing or reordering accounts, changing a site, user ID or organization, or changing the password invalidates bound consent. Changing the password with only session access revokes raw reads and preserves the session’s domain switches. Use the numbered bridge references for reads. Temporary sorting, moving bookmarks alone and refreshing usage statistics do not change the binding. Removing Native Messaging permission, locking developer mode or failing to reconnect to the host during restoration also clears consent.

### Read from the CLI

```powershell
pnpm dev:bridge:read -- --installation-id <installation-id> --scope accounts
pnpm dev:bridge:read -- --installation-id <installation-id> --scope accounts --scope preferences
```

In the bridge settings, copy the snapshot directory path. The directory name immediately before `live` is the installation ID (`…/<installation-id>/live`). Set `AAH_DEV_BRIDGE_CLIENT` to label a CLI caller in the local audit history.

If the pipe closes before a complete response arrives or stays idle for 15 seconds, `dev:bridge:read` reports `BRIDGE_UNAVAILABLE` and exits with code `2`.

Revoking the bridge immediately closes the read socket, clears session and persistent authorizations, and deletes snapshots. Other processes may already have copied data they read. Local files and socket ACLs isolate other users on supported systems, while processes running as the same user remain within the same OS trust boundary.

## Verify one saved account in disposable Chromium

Use [verify-account.mjs](../../scripts/dev-bridge/verify-account.mjs) to check a saved account offline by default. The optional [Run now mode](#run-now-for-one-authorized-account) can change the provider's state. Both modes consume the live bridge response in memory. Avoid piping or redirecting `dev:bridge:read --raw`, which prints the raw record.

1. In a trusted checkout, use the Node.js version in [`.nvmrc`](../../.nvmrc) with its default TypeScript support. Install Playwright Chromium with `pnpm exec playwright install chromium` if needed and run `pnpm build`. The runner loads this checkout's `.output/chrome-mv3`. Rebuild after extension changes.
2. The owner registers the host above for the **source** extension, unlocks developer mode, opens Basic Settings → General → Developer Data Bridge, enables it and grants `nativeMessaging`. Set the access password. The runner only needs raw access, so you can leave snapshot domains off. Keep the source browser open.
3. For the default session workflow, in the raw access selector, confirm the site and username and grant that account access for five minutes. Use **Copy agent summary** for the installation ID, account reference and grant ID. The bridge binds the reference order to the grant and rejects a copied command after reauthorization. If the list changes, confirm the selection and copy a fresh command. Never probe successive numbers.
4. Supply `AAH_DEV_BRIDGE_TOKEN` through the runner's process environment only. Keep passwords out of chat, command arguments, history and files. For an owner-operated PowerShell 7.1+ session, replace the three example values below.

```powershell
try {
  $env:AAH_DEV_BRIDGE_TOKEN = Read-Host "Bridge password" -MaskInput
  node scripts/dev-bridge/verify-account.mjs --installation-id <installation-id> --account-ref 3 --grant-id <grant-id>
} finally {
  Remove-Item Env:AAH_DEV_BRIDGE_TOKEN -ErrorAction SilentlyContinue
}
```

5. Revoke raw access in the source settings after the run. Disable the bridge when finished. Revocation or expiry stops new reads and cannot recall an in-flight copy.

The runner makes one authenticated raw request as `verify-account`. It requires one account with an HTTP(S) base URL free of embedded credentials, query and fragment. It carries over site URL, site type, disabled state, site user ID and the active saved access token **or** session cookie. It generates a temporary local ID and label. By default it drops the login configuration, including passwords. It always omits refresh tokens, inactive session credentials, notes, tags and usage history. Accounts relying on ambient browser login or missing saved credentials cannot be verified this way.

Add `--preserve-login` to either command only when authorized to copy the saved login into the disposable profile. The runner uses the extension's login resolver, including its legacy fallback, to import the method ID, optional username and password, and the saved `automaticRecovery` choice. It checks the stored configuration against the import and reports only an additional `configuredLogin` boolean after readback. This matches the New API check-in provider's initial branch decision. A true value does not guarantee usable credentials, recovery permission or a successful login. A missing login stays unconfigured. The flag alone keeps the browser offline.

The target uses a private CDP pipe and a new OS temporary profile outside the checkout. It ignores existing CDP sessions. Before importing, the runner disables global automatic check-in, UI pretrigger, automatic retries, scheduled account refresh and refresh on open. It reads back storage before and after opening the Options account card and matches its site, type and disabled state. The default mode drops check-in settings, opts the account out and keeps Chromium offline with a loopback discard proxy. This mode only verifies import and rendering. Neither mode tests onboarding, interactive login or credential acquisition.

The CLI emits one JSON result without account fields, screenshots, traces or raw errors. Exit `0` requires the card checks, account removal, browser closure and profile deletion. Exit `2` indicates an input, authorization, bridge transport or filtering problem. Exit `1` indicates a browser, scenario, check-in or cleanup failure. Inspect `stage`, any allowlisted `reason` and cleanup flags. If deletion fails, `remainingProfile` identifies the temporary directory by name. Forced termination or power loss can leave sensitive files. Close only the matching Chromium process and remove only its verified `aah-bridge-profile-*` directory. Ordinary deletion does not guarantee secure erasure.

### Run now for one authorized account

**Obtain permission for a live check-in separately from the raw read.** A claim can consume today's reward. With that authorization, substitute this command in the PowerShell block above and revoke access afterwards.

```powershell
node scripts/dev-bridge/verify-account.mjs --installation-id <installation-id> --account-ref 3 --grant-id <grant-id> --run-checkin
```

The runner retains the account's participation switch, selected matched method and relevant known status, including today's prior check-in. It omits custom URLs, route overrides and page assistance settings. With separate permission to use the saved login, append `--preserve-login` to `--run-checkin` to let the provider use that configuration during recovery. This may submit credentials to the saved site. Use this mode for the provider's standard route with a saved credential. Legacy AnyRouter uses a session cookie for its POST. An access token alone supplies no browser session. The extension determines whether the saved site and method are compatible, including the New API deployment at `anyrouter.top`. The runner never migrates the account or forces another method.

After verifying the card, the runner opens Options → Auto Check-in, confirms the sole account and disabled automation, takes Chromium online and clicks **Run now** once. By default only the saved HTTP(S) origin bypasses the discard proxy. Cross-origin challenges or logins may fail. The provider may perform status reads, its own recovery requests or a balance refresh after success. The script never retries the action. Changes in the temporary extension stay local to the run. Removing the profile cannot undo a provider claim.

By default the runner waits up to 60 seconds for a fresh `autoCheckin_status.perAccount` result matching the temporary ID and click time. It reports only `checkIn.status` and, when present and recognized, `methodId`, `reasonCode`, `retryable`, `reconciliation` and `requestFailure` (HTTP 404 or 405 and request stage). For example, a controlled endpoint failure produces this result.

```json
{
  "stage": "complete",
  "ok": false,
  "readback": true,
  "accountCard": true,
  "siteMatched": true,
  "checkIn": {
    "status": "failed",
    "methodId": "anyrouter:daily-checkin",
    "reasonCode": "endpoint_unavailable",
    "retryable": false,
    "requestFailure": { "httpStatus": 404, "stage": "claim" }
  },
  "accountRemoved": true,
  "browserClosed": true,
  "profileRemoved": true
}
```

| Result | Meaning |
| --- | --- |
| `success` or `already_checked` | Exit `0` when cleanup also succeeds. Only the first reports a new success. |
| `skipped` | Exit `1`. Inspect the reason, for example `already_checked_today` from saved status, a disabled account or no selected method. |
| `failed` | Exit `1`. For `manual_verification_required`, the owner must complete verification on the site. |
| `uncertain` | Exit `1`. Check the site's record before any new attempt, even with `retryable: true`. |
| No row at `checkin-trigger` or `checkin-result` | Exit `1`. The click or its outcome could not be confirmed. Do not replay automatically. |

### Allow normal networking for one run

Add `--allow-network` to `--run-checkin` when the login needs OAuth, redirects or other cross-origin resources. This omits the discard proxy for the entire disposable Chromium process. Chromium still starts offline. Once online, **all origins reachable under normal browser and system settings** are available to pages and the extension, including unrelated third-party resources. The switch does not import a login. Use `--preserve-login` separately when authorized.

```powershell
node scripts/dev-bridge/verify-account.mjs --installation-id $installationId --account-ref $accountRef --grant-id $grantId --preserve-login --run-checkin --allow-network --checkin-timeout-ms 420000 --checkin-diagnostics
```

For Linux DO, New API starts on the saved site, sends the browser to the [Linux DO Connect authorization endpoint](https://linux.do/t/topic/32752) at `https://connect.linux.do/oauth2/authorize` and expects completion on the saved origin. Further redirects depend on the provider. Normal networking cannot supply an existing OAuth session or complete a manual challenge in the fresh headless profile.

### Observe a slow check-in

Both options below require `--run-checkin`. Choose them **before** the authorized attempt. A missing result does not make another click safe.

```powershell
node scripts/dev-bridge/verify-account.mjs --installation-id <installation-id> --account-ref 3 --grant-id <grant-id> --preserve-login --run-checkin --checkin-timeout-ms 420000 --checkin-diagnostics
```

- `--checkin-timeout-ms` sets the result wait after the click to 1–900000 milliseconds. The example allows seven minutes for multiple steps. Login navigation can take 30 seconds, page protection and password observation can each add 45 seconds, and interactive OAuth can wait 120 seconds. These are individual budgets. The option changes neither provider deadlines nor the number of clicks.
- `--checkin-diagnostics` writes a JSON progress line to **stderr** after the click and every 15 seconds while waiting. Keep stderr separate from the single final JSON report on **stdout**. The final report includes `checkInDiagnostics` even when the result wait expires. It omits URLs, identities, credentials, headers, bodies, messages and exception text.

Timeouts and diagnostics alone leave the network policy unchanged. New API password login, identity checks and check-in use the saved origin. A Turnstile widget may also need `https://challenges.cloudflare.com`. GitHub and Linux DO authorization use `https://github.com` and `https://connect.linux.do` respectively. The default discard proxy blocks those other origins. See [normal networking](#allow-normal-networking-for-one-run) before choosing the settings for an authorized attempt.

| Field in `checkInDiagnostics` | Interpretation |
| --- | --- |
| `timeoutMs`, `elapsedMs`, `timedOut`, `polls`, `rowState` | Elapsed time includes the click. The latest row observation is `unread`, `missing`, `mismatch`, `stale`, `read-error` or `fresh`. Only a fresh matching row can supply `checkIn`. |
| `protectionHistory` | The temporary extension's local protection history, filtered by origin, click time and Options manual check-in command. For an `api_fallback_fetch`, `fallbackDiagnostic.code: ROBOT_CHALLENGE` means the extension classified the **primary request** as challenged. Check `method` and `fallbackDiagnostic.statusCode` even for HTTP 200. HTTP 403 or a content-type mismatch alone is inconclusive. |
| `protectionHistory[].status` | The browser task was `started`, `completed`, `failed`, `denied` or `unavailable`. A recorded `contextMode` indicates acquisition. Optional `httpStatus`, `errorCode` and `turnstileStatus` describe the browser task. Use the separate `checkIn.status` for the provider outcome. An empty history leaves the challenge and recovery unconfirmed. The history has no endpoint path and may include related reads. |
| `pagesOpened`, `loginPosts`, `checkInReads`, `checkInPosts`, `workerCheckInReads`, `workerCheckInPosts` | Playwright event counts. The worker subset requires the exact extension service worker on the saved site's standard check-in routes. Page or request counts alone establish neither a challenge nor a successful claim. |
| `siteRequests`, `siteFailures`, `turnstileRequests`, `turnstileFailures`, `otherOriginRequests`, `otherOriginFailures` | Observed HTTP(S) requests and transport failures by origin group. HTTP error responses do not count as transport failures. |

### Reproduce with controlled data

Run the synthetic result and challenge history tests without a bridge, browser or check-in.

```powershell
pnpm exec vitest run tests/scripts/bridgeCheckInWait.test.ts
```

To verify login import, redaction and cleanup without running check-in, use synthetic replies and offline Chromium after building.

```powershell
try {
  $env:AAH_TEST_BRIDGE_BROWSER = "1"
  pnpm exec vitest run tests/scripts/bridgeAccountCli.test.ts -t 'into Chromium|normalizes an unknown site type'
} finally {
  Remove-Item Env:AAH_TEST_BRIDGE_BROWSER -ErrorAction SilentlyContinue
}
```

After building, run the following from the repository root. The tests serve synthetic replies on a fresh private pipe and launch the actual extension. A loopback HTTP server verifies the saved Cookie or bearer header, one claim for executed scenarios and zero for skips. The tests cover success, already checked, 404, 500, manual verification, skips, redaction and cleanup. They require no installed source bridge, real account or password.

```powershell
try {
  $env:AAH_TEST_BRIDGE_BROWSER = "1"
  pnpm exec vitest run tests/scripts/bridgeAccount.test.ts tests/scripts/bridgeAccountCli.test.ts tests/services/devBridge
} finally {
  Remove-Item Env:AAH_TEST_BRIDGE_BROWSER -ErrorAction SilentlyContinue
}
```

## Validation boundary

The host protocol, authorization gates, masking, atomic snapshots, selective publication, and revoke cleanup have focused automated tests. The Windows host ACL and concurrent pipe reads were exercised with the native host test, and the extension settings, concurrent reads, denied scope, and revoke cleanup were exercised in an isolated Edge Chromium profile. Chrome and Firefox registration still require their installed browsers and registered hosts. The repository implementation does not claim Safari support through this host.
