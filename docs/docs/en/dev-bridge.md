# Developer data bridge

The developer data bridge (DevBridge) lets a local command-line tool or a trusted agent read the extension data you authorize. It is off by default. A redacted account snapshot is enough to check usage. Verifying saved credentials requires a separate grant for raw account access.

## First-time setup

1. On the extension’s **About** page, click the version number seven times and wait for the page to reload. Development builds already have developer features unlocked. Go to **Settings → General → Developer data bridge**.
2. In desktop Chrome, Edge or Firefox, select **View setup steps** or **Guide**. Install Node.js and get a trusted copy of the [All API Hub repository](https://github.com/qixing-jk/all-api-hub). Expand the Git commands or download and extract the repository from GitHub. Copy the registration command with your browser and extension ID already filled in. Run it once in a terminal at the repository root. **Node.js only** needs no pnpm, dependency installation or build. The extension cannot change your system settings for you.
3. Select **I ran the command, enable and connect** or turn on the main switch. Allow local communication (Native Messaging) when prompted. Viewing the guide does not request permission. A granted permission only confirms browser consent. Registration is checked when you connect.
4. Click **Set password**, then click **Generate** on the right inside the password field. Narrow fields show only the wand icon. The default is a 32-character random string. Use the arrow beside the wand to select five groups of easy-to-type characters. You can enter your own password of 12–512 characters. Click **Copy and save** and immediately store the password in a password manager. If copying fails, the extension skips the save. You can copy manually and click **Save only**. If the save is unconfirmed, check the current status before retrying. Previous grants may already have been revoked.
5. Set the `AAH_DEV_BRIDGE_TOKEN` environment variable for the trusted tool’s process to the password. Choose the snapshot domains you need or grant raw access as described below. Keep the source browser open.

Run either command below with your actual browser and ID. Register again after moving the repository, changing the Node.js path or switching between store and development builds.

```sh
node scripts/dev-bridge/register.mjs --browser chrome --extension-id "<extension-id>"
pnpm dev:bridge:register -- --browser chrome --extension-id "<extension-id>"
```

- If you denied browser permission, select **Request permission**. If the browser granted permission but access was denied, check the current extension ID, run the registration command again and select **I ran it, reconnect**.
- If startup times out or the bridge disconnects before it is ready, run `node -v`, check the extension ID, expand the registration command and run it again before retrying.
- If an established connection drops, reopen Settings to check its status. If the switch is still on, leave it on. Close the guide and select **Retry connection** below the switch. Turning off the bridge clears existing grants.

The extension persists only a salted PBKDF2 verifier. You can copy the password again from the handoff dialog after saving. Clicking **Done**, closing the dialog or leaving the page makes the password unrecoverable. Select a format at the top of the terminal and use **Copy command** to copy the displayed example. The PowerShell 7.1+ and Bash examples prompt for hidden input. The MCP snippet contains only a placeholder. Keep the password out of chats, command-line arguments and shared files. Clear the system clipboard after use. If you forget the password, change it and update the tool’s configuration. Store it separately from your [backup encryption password](./webdav-sync.md#backup-encryption).

## Choose what a tool can read

- **Data domains** are all off by default. Open **Configure snapshot** to choose domains and redaction. Switches take effect immediately and apply to the current browser session by default. The default redacted account snapshot includes reference numbers, account types, disabled status and request counts. **Masked identifiers** also includes site origins. After changing the duration, click **Apply duration**. Cancel discards only the pending duration. Domain and redaction changes remain in effect. Use the copy icon beside **Snapshot directory** to copy the full path. The name of the parent directory of `live` in the snapshot path is your installation ID.
- **Raw account access** lets a tool with the password read full account records, including credentials. You can leave account snapshots off. Click **Choose accounts** and search by site name, username, domain, site user ID, site type, authentication method, tag or note. For a known reference, enter `#3` or `ref:3`. Use the arrow keys to navigate and Enter to toggle a selection. Filtering or closing the picker preserves your selections.
- **All current accounts** includes disabled accounts and those hidden by the search. Review the selected list and remove any unnecessary accounts. On narrow screens, scroll down in the bottom sheet to review the list. If the screen is short, keep scrolling to reach the duration and authorization button. Selecting accounts alone grants no access. Check the count and duration, then click the button to allow raw access. The default duration is five minutes.
- Once access is granted, open **Handoff commands** and choose **Account for this read**. Each request takes one `--account-ref`. Switching accounts leaves the grant and deadline unchanged. You can copy the account reference and installation ID separately. Copied commands and agent summaries include the current grant ID (`--grant-id`). After granting access again, verify the account and copy a fresh command. The old command will fail. The summary also includes the installation ID, one reference, the deadline and the site type when known. A tool with the password can still read other accounts in the grant, so select only those it needs.
- Revoke raw access when verification ends. Turning off snapshot domains leaves raw access in place. Disabling the bridge or revoking all access deletes the snapshot. It cannot recall data other programs have already copied.

## Expiry and troubleshooting

Session grants and five-minute raw grants end when the browser closes. Other timed grants keep their original deadlines. The bridge closes when the last grant expires. Changing the password revokes raw access and can preserve session domains. If a persistent grant exists, the extension revokes access and closes the bridge.

| Message | What to do |
| --- | --- |
| `HOST_NOT_FOUND` | Register the native host locally for the current browser and extension ID, then retry. |
| `INVALID_ACCESS_TOKEN` | Check that the tool’s process has loaded the latest password. Restart the tool if necessary. |
| `RAW_SELECTION_CHANGED` | The password or account list may have changed. Wait for the list to refresh and review your selections again. |
| `RAW_ACCESS_NOT_AUTHORIZED` | Check the grant, deadline and reference for this read. Do not try other numbers. |
| `grantEndReason: invalidated` | A change to the installation, account list, identity or saved order invalidated the whole grant. Enable the bridge and grant access again. New accounts never join automatically. |

The [agent guide](https://github.com/qixing-jk/all-api-hub/blob/main/docs/agents/dev-bridge.md) covers offline verification commands and error handling. Decide separately whether to run a live check-in, as it changes the site’s state.
