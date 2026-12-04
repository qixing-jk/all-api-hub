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

Revoking the bridge immediately closes the read socket, clears session authorizations, and deletes snapshots. Other processes may already have copied data they read. Local files and socket ACLs isolate other users on supported systems, while processes running as the same user remain within the same OS trust boundary.

## Validation boundary

The host protocol, authorization gates, masking, atomic snapshots, selective publication, and revoke cleanup have focused automated tests. The Windows host ACL and concurrent pipe reads were exercised with the native host test, and the extension settings, concurrent reads, denied scope, and revoke cleanup were exercised in an isolated Edge Chromium profile. Chrome and Firefox registration still require their installed browsers and registered hosts. The repository implementation does not claim Safari support through this host.
