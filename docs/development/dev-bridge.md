# Local developer data bridge

The developer bridge is included in production extension builds and defaults to off. It requires developer mode, the optional `nativeMessaging` permission, a registered local host, an enabled bridge switch, and explicit consent for each data domain. Session consent resets when the browser closes.

Supported desktop browser targets are Chrome, Edge, and Firefox. Safari uses the existing containing-app native messaging route and is not covered by this independent host registration flow.

## Register the host

Install Node.js on the development machine, then register the extension ID used by the browser. Store builds use their published IDs by default. Unpacked or development builds need their current extension ID passed explicitly.

```powershell
pnpm dev:bridge:register -- --browser chrome --extension-id <extension-id>
pnpm dev:bridge:register -- --browser edge --extension-id <extension-id>
pnpm dev:bridge:register -- --browser firefox --extension-id <gecko-extension-id>
```

Registration writes a user-level native messaging manifest and, on Windows, a per-user registry entry. If an extension ID changes, rerun registration for the new ID. The host executable path points into this checkout, so removing or moving the checkout requires registration again.

## Enable and read snapshots

Unlock developer mode, open the Basic Settings general tab, enable the bridge, and select only the data domains required by the external tool. The default snapshot removes credential-shaped fields and account identity. Masked mode additionally includes account origins. Account identifiers are replaced with per-snapshot ordinal references.

The host writes one JSON file per authorized domain under the user data directory. Reads use a Windows named pipe with a protected DACL for the current Windows user SID and a mode-0600 Unix socket on macOS and Linux. Multiple clients can read concurrently. Each client sends a self-reported name, requested domains, and receives a per-domain snapshot response. The host audits snapshot writes, deletions, and pipe reads in the extension's local diagnostic history.

Set a bridge access password in the extension before reading data. Only a salted PBKDF2 verifier is stored by the extension. Configure the same password in each agent or MCP server environment as `AAH_DEV_BRIDGE_TOKEN`. Every read request, including raw access, requires this value. For example, a local MCP server entry can pass it through its own environment configuration:

```json
{
  "mcpServers": {
    "all-api-hub": {
      "command": "pnpm",
      "args": ["dev:bridge:read", "--", "--installation-id", "<installation-id>", "--scope", "accounts"],
      "env": {
        "AAH_DEV_BRIDGE_TOKEN": "<the-password-set-in-the-extension>"
      }
    }
  }
}
```

The CLI reads `AAH_DEV_BRIDGE_TOKEN` from its environment and submits it with each request. Snapshot files contain encrypted data. The encryption key exists only in the browser session. Software without the password cannot read through the bridge, though this does not protect against malicious software that can read the agent's local environment or MCP configuration files.

Raw access is limited to one selected account for five minutes after the user explicitly grants it in the extension. The grant stores the account's stable local ID, and the host resolves any CLI snapshot reference against the current account list before returning that same ID, so deleting or reordering accounts cannot redirect a grant to a different account. Raw values travel only in the live authenticated request response. The host never writes them to snapshot files or audit events. The grant resets with the browser session, expires, and can be revoked from settings.

```powershell
pnpm dev:bridge:read -- --installation-id <installation-id> --scope accounts
pnpm dev:bridge:read -- --installation-id <installation-id> --scope accounts --scope preferences
```

The installation ID and current snapshot directory appear in the bridge settings. Set `AAH_DEV_BRIDGE_CLIENT` to label a CLI caller in the local audit history.

If the pipe closes before a complete response arrives or stays idle for 15 seconds, `dev:bridge:read` reports `BRIDGE_UNAVAILABLE` and exits with code `2`.

Revoking the bridge immediately closes the read socket, clears session authorizations, and deletes snapshots. Other processes may already have copied data they read. Local files and socket ACLs isolate other users on supported systems, while processes running as the same user remain within the same OS trust boundary.

## Verify one saved account in disposable Chromium

Use [verify-account.mjs](../../scripts/dev-bridge/verify-account.mjs) to check a saved account offline by default. The optional [Run now mode](#run-now-for-one-authorized-account) can change the provider's state. Both modes consume the live bridge response in memory. Avoid piping or redirecting `dev:bridge:read --raw`, which prints the raw record.

1. In a trusted checkout, use the Node.js version in [`.nvmrc`](../../.nvmrc) with its default TypeScript support. Install Playwright Chromium with `pnpm exec playwright install chromium` if needed and run `pnpm build`. The runner loads this checkout's `.output/chrome-mv3`. Rebuild after extension changes.
2. The owner registers the host above for the **source** extension, unlocks developer mode, opens Basic Settings → General → Developer Data Bridge, enables it and grants `nativeMessaging`. Set the access password and authorize only **Accounts**. Keep the source browser open.
3. In the raw access selector, confirm the site, note the number before its name and grant that one account access for five minutes. Give the agent the installation ID and this number. The bridge resolves the number against the current list and checks the stable ID. If the list changes, check the selection again. Never probe successive numbers.
4. Supply `AAH_DEV_BRIDGE_TOKEN` through the runner's process environment only. Keep passwords out of chat, command arguments, history and files. For an owner-operated PowerShell 7.1+ session, replace the two example arguments below.

```powershell
try {
  $env:AAH_DEV_BRIDGE_TOKEN = Read-Host "Bridge password" -MaskInput
  node scripts/dev-bridge/verify-account.mjs --installation-id <installation-id> --account-ref 3
} finally {
  Remove-Item Env:AAH_DEV_BRIDGE_TOKEN -ErrorAction SilentlyContinue
}
```

5. Revoke raw access in the source settings after the run. Disable the bridge when finished. Revocation or expiry stops new reads and cannot recall an in-flight copy.

The runner makes one authenticated raw request as `verify-account`. It requires one account with an HTTP(S) base URL free of embedded credentials, query and fragment. It carries over site URL, site type, disabled state, site user ID and the active saved access token **or** session cookie. It generates a temporary local ID and label. It drops login passwords, refresh tokens, secondary credentials, notes, tags and usage history. Accounts relying on ambient browser login or missing saved credentials cannot be verified this way.

The target uses a private CDP pipe and a new OS temporary profile outside the checkout. It ignores existing CDP sessions. Before importing, the runner disables global automatic check-in, UI pretrigger, automatic retries, scheduled account refresh and refresh on open. It reads back storage before and after opening the Options account card and matches its site, type and disabled state. The default mode drops check-in settings, opts the account out and keeps Chromium offline with a loopback discard proxy. This mode only verifies import and rendering. Neither mode tests onboarding, interactive login or credential acquisition.

The CLI emits one JSON result without account fields, screenshots, traces or raw errors. Exit `0` requires the card checks, account removal, browser closure and profile deletion. Exit `2` indicates an input, authorization, bridge transport or filtering problem. Exit `1` indicates a browser, scenario, check-in or cleanup failure. Inspect `stage`, any allowlisted `reason` and cleanup flags. If deletion fails, `remainingProfile` identifies the temporary directory by name. Forced termination or power loss can leave sensitive files. Close only the matching Chromium process and remove only its verified `aah-bridge-profile-*` directory. Ordinary deletion does not guarantee secure erasure.

### Run now for one authorized account

**Obtain permission for a live check-in separately from the raw read.** A claim can consume today's reward. With that authorization, substitute this command in the PowerShell block above and revoke access afterwards.

```powershell
node scripts/dev-bridge/verify-account.mjs --installation-id <installation-id> --account-ref 3 --run-checkin
```

The runner retains the account's participation switch, selected matched method and relevant known status, including today's prior check-in. It omits custom URLs, route overrides, login recovery and page assistance settings. Use this mode for the provider's standard route with a saved credential. Legacy AnyRouter uses a session cookie for its POST. An access token alone supplies no browser session. The extension determines whether the saved site and method are compatible, including the New API deployment at `anyrouter.top`. The runner never migrates the account or forces another method.

After verifying the card, the runner opens Options → Auto Check-in, confirms the sole account and disabled automation, takes Chromium online and clicks **Run now** once. Only the saved HTTP(S) origin bypasses the discard proxy. Cross-origin challenges or logins may fail. The provider may perform status reads, its own recovery requests or a balance refresh after success. The script never retries the action. Changes in the temporary extension stay local to the run. Removing the profile cannot undo a provider claim.

The runner waits up to 60 seconds for a fresh `autoCheckin_status.perAccount` result matching the temporary ID and click time. It reports only `checkIn.status` and, when present and recognized, `methodId`, `reasonCode`, `retryable`, `reconciliation` and `requestFailure` (HTTP 404 or 405 and request stage). For example, a controlled endpoint failure produces this result.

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

### Reproduce with controlled data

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
