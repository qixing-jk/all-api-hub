# DevBridge for local agents

Use the [owner guide](../docs/dev-bridge.md) for settings and the [implementation guide](../development/dev-bridge.md) for registration, protocol and runner details.

## Choose the least access needed

| Goal | Route |
| --- | --- |
| Check counts, settings or diagnostics | Ask for only the relevant redacted snapshot domain. Masked accounts additionally expose origins. |
| Verify that a saved account imports and renders | Ask for five minutes of raw access and one confirmed reference. Use the offline verifier below. No snapshot switches are needed. |
| Inspect a specific raw field | Require explicit consent for that account and field. Filter the authenticated response in memory. Never print, redirect or trace the raw response. |
| Observe onboarding, interactive login or an existing browser session | Follow the [live extension workflow](../../.agents/skills/live-extension-ui-automation/SKILL.md) under the [test account defaults](task-acceptance.md#live-verification-on-test-accounts). Access to existing personal sessions still requires authorization. |
| Claim a reward | A normal eligible check-in is covered by the same live test scope. An offline verification request or raw grant alone does not authorize it. Never replay an uncertain claim. |

Never ask for a token, cookie, password or raw JSON in chat. Do not put secrets in arguments, command history, logs, project files or screenshots. Do not probe consecutive references. A grant covering several accounts still requires one owner-confirmed reference per read.

## Copyable owner request

> 1. Unlock developer mode by clicking the version in About seven times. Register the host for this extension and enable Developer data bridge in Settings → General. Allow Native Messaging.
> 2. Generate a bridge password, save it in a password manager and supply it privately to the trusted runner process as `AAH_DEV_BRIDGE_TOKEN`. Never paste it into chat.
> 3. Check the site and username, select only the required accounts and grant five minutes of raw access. Select the account for this read. Leave the browser open.
> 4. Use **Copy agent summary** to share the installation ID, this one reference and the grant ID. The summary also includes the deadline and site type when available. Revoke raw access when the run ends.

The optional agent summary has only `installationId`, `accountRef`, `grantId`, `expiresAt` (epoch milliseconds or null) and `siteType` when known. A null deadline can mean session or until revoked. Confirm duration in Settings.

## Run from a trusted checkout

Use the Node version in `.nvmrc`, installed dependencies and a fresh `pnpm build`. The verifier requires Playwright Chromium. Set `AAH_DEV_BRIDGE_CLIENT` only for an optional CLI audit label. Substitute the confirmed values, using only the command appropriate for the task.

```sh
pnpm dev:bridge:read -- --installation-id <id> --scope accounts
node scripts/dev-bridge/verify-account.mjs --installation-id <id> --account-ref <ref> --grant-id <grantId>
```

Use the `grantId` from the same summary as the reference. The verifier sends them together. If the grant changes, ask for a fresh summary. Never drop `--grant-id` to retry a denied handoff.

A trusted MCP adapter may inherit the variable from its launcher or resolve this placeholder from its secret store. The CLI itself is a one-shot reader. Do not commit a populated configuration.

```json
{ "env": { "AAH_DEV_BRIDGE_TOKEN": "<injected-by-local-secret-manager>" } }
```

The verifier consumes one response, imports a filtered account into a temporary offline Chromium profile and cleans up. Its single stdout JSON object includes `stage`, `ok` and cleanup flags. A successful offline result includes `accountRemoved`, `browserClosed` and `profileRemoved` set to true.

- `--preserve-login` requires permission to copy saved login settings, including any password. Alone it keeps Chromium offline. `configuredLogin` does not prove successful authentication.
- `--run-checkin` can spend today's reward. By default only the saved origin bypasses the discard proxy. With separate authorization, `--allow-network` permits normal networking for the entire disposable browser, including third parties.
- Only with `--run-checkin`, set `--checkin-timeout-ms` (1–900000) and optionally `--checkin-diagnostics` before the attempt. Keep stderr progress separate from stdout. A timeout is not proof that no claim occurred.

## Interpret results and stop safely

| Verifier exit or error | Next action |
| --- | --- |
| 0 | Report the checked behavior and cleanup. Distinguish a new success from already checked. |
| 1 | Inspect the browser stage, check-in status and cleanup flags. If cleanup failed, follow the verified profile cleanup instructions in the implementation guide. |
| 2 | Inspect arguments, password environment, bridge or filter stage. Fix the input or ask the owner to check authorization. |
| `HOST_NOT_FOUND`, `BRIDGE_UNAVAILABLE`, `BRIDGE_DISABLED` | Check browser registration, extension ID, installation ID, switch and connection. |
| `INVALID_ACCESS_TOKEN`, `ACCESS_PASSWORD_NOT_CONFIGURED` | Have the owner refresh the process environment privately. |
| `RAW_SELECTION_CHANGED`, `RAW_ACCESS_NOT_AUTHORIZED`, `SCOPE_NOT_AUTHORIZED` | Stop. Reconfirm the selection, scope and deadline in Settings. Never broaden scope automatically. |

## Consent lifetime

| Change | Effect |
| --- | --- |
| Add or remove an account, change site, user ID, organization, installation or saved account order | Invalidates the whole bound grant. New accounts never inherit access. |
| Replace the bridge password | Revokes raw access. Persistent grants close the bridge. Session-only domain switches survive. |
| Filter the UI, refresh usage or move only bookmarks | Binding remains unchanged. |
| Close the browser | Clears session access and five-minute raw grants. Other timed grants retain their original deadlines. |
| Revoke or expire raw access | Stops new reads for the entire selection. It cannot recall copies already read. |
