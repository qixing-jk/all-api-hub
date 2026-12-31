# Key Management

> Key Management provides one place to view the runtime keys available from your accounts. Capabilities vary by site: ordinary Tokens, native OpenRouter keys, and SharedChat service keys can have different actions and interfaces. Buttons appear only when the selected account supports them.

## Use Cases

- Search keys by name, view them together, or export them in bulk without signing in to each site's console.
- Save a full key immediately when a site displays it only once during creation.
- Verify whether a key still works or is compatible with CLI tools.
- Save account keys to the [API Credential Library](./api-credential-profiles.md) or export them to common AI tools.

## Features at a Glance

![API Key List & Management](../static/image/en/api-key-list.png)

- **Centralized list**: Group keys by account or view keys from all accounts. Keys are masked by default.
- **Search** by name, full key, or any part of a key.
- **Create, edit, and delete**: Ordinary Tokens can configure a name, quota, expiration, group, model restrictions, and IP/subnet restrictions. Available fields depend on site capabilities.
- **Reveal and copy**: A full value is available only when the server returns it or the item matches a locally saved API credential exactly. Save one-time keys immediately because they may be unrecoverable later.
- **Key check (repair)**: Checks saved accounts for a usable key, creates one when supported and missing, and lists remaining problems.
- **Testing and export**: When a full key is available and the account supports the action, verify API and CLI compatibility, save it to the API Credential Library, export it to an AI tool, or submit it to a self-hosted site.

## How to Access

1. Click the key-shaped **`Key Management`** button in the extension popup.
2. In the full-page view, open **`Key Management`** under **Interfaces** in the sidebar.
3. In Account Management, open an account's action menu and click **`Key Management`** to focus that account.

::: tip
`Key Management` and the `API Credential Library` are separate pages. Key Management works with added site accounts; the API Credential Library is for a `Base URL + API Key` without a site account.
:::

## Data Sources and Capability Differences

Capabilities vary by account type, site, and permissions. The main sources are:

| Source | Description |
|------|------|
| Traditional Tokens (New API family, etc.) | View, search, create, edit, and delete keys. Keys are masked by default. |
| Native OpenRouter keys | Uses the Management API; supports workspace, quota, expiration, disabled state, and other fields. A full key may be shown only at creation. Historical entries without a linked local credential can manage metadata only. |
| SharedChat service key | An account-level service key, usually a singleton. It can be reset when supported and is not managed like an ordinary Token. |

> Use the buttons currently displayed for the account as the source of truth. These are general capabilities; not every site supports every action.

## Core Operations

### 1. Select an Account and Refresh

- Select **`All Accounts`** or one account at the top of the page.
- Click **`Refresh Key List`** to reload the account’s keys and status. Quota, expiry, and similar details come from the site. Managed-site status shows whether a key has been imported; expand it to review matching channels or recheck. It does not indicate whether the key itself is valid.

### 2. Search

In Key Management or an account’s Key List, enter a name, a full key, or any consecutive characters from a key. Search ignores case. The extension checks keys already in the list, linked API credentials, and keys recently retrieved for managed-site checks locally. The API Credential Library also supports partial matches. The extension never sends your query to the site.

After you pause typing, the extension checks masked keys whose visible ends match the query. It also checks fully masked keys when there are only a few. If you remember only the middle of a key and see no results, select **Search all keys**. The extension retrieves the remaining keys the site can reveal within your current filters. Matches appear as they are found. Changing the query or filters stops the current search.

If reads fail or the site limits requests, results may be incomplete or include candidates that match only the visible ends. You can retry from the warning later. For keys shown only at creation, link an API credential to search the hidden portion.

The cards stay masked. The search box displays your query, so clear it before sharing your screen or taking a screenshot.

### 3. View, Reveal, and Copy

- Keys are masked by default, for example `sk-***...`.
- When the full key can be recovered, **`Show Key`** / **`Hide Key`** temporarily reveals it, and **`Copy`** writes the full value to the clipboard.
- Masking protects only the display and does not mean the key is stored encrypted. Copy, verification, export, backup, and remote submission are available only when a full value exists, and those actions use that full value.
- For keys shown only once at creation, such as some AIHubMix and OpenRouter keys, save them immediately. Historical OpenRouter entries that do not exactly match a local API credential contain only a mask or hash and cannot reveal, copy, verify, or export the full key.

Some keys display whether they are used for account authentication. “Possibly used for account authentication” indicates matching evidence such as a mask, which cannot recover the full key; “Used by this account” indicates confirmed evidence. Linking a local API credential can provide full-key comparison evidence, but does not change the key's permissions on the site.

TeamoRouter and Novita accounts can store both a console credential and an API Key. Key comparison, reveal, and copy use the API Key. TeamoRouter provides only a prefix for existing keys, which cannot identify a particular row even when the account stores the full API Key. Use “Save to API Credential Library” at creation to retain the full value. Reveal and copy from the inventory row require the extension to read the newly created record and link it to the saved credential. If the read fails, you can still save the full value in the library. Deleting or revoking a confirmed current account credential requires acknowledging the impact on account features.

### 4. Create a Key

1. Click **`Add API Key`** in the upper-right corner.
2. Complete the fields supported by the site:
   - **Key Name**: Required for identification.
   - **Quota**: Choose **`Unlimited Quota`** or enter a limited USD amount.
   - **Expiration**: Leave empty for no expiration.
   - **Group**: Select a key group when supported.
   - **Model Restrictions**: Use **`Select Models`** to limit available models.
   - **IP / Subnet Restrictions**: Optionally restrict allowed source addresses.
3. Click **`Create Key`**.

> When a site shows the key only once, an **`Save the Full Key Now`** dialog appears after creation. Copy or save the key before closing it.

Native key fields and defaults depend on the site. Check the form guidance before creating a key:

- **Routing groups**: When multiple groups have routing priority, drag them or use the up/down buttons to reorder. Descriptions and multipliers help you choose.
- **Spending limits**: Configure total and time-window caps separately. Follow each field's guidance for units and unlimited values.
- **Advanced settings**: Supported options may include IP allowlists/blocklists, custom keys or request modes. Collapsing a section preserves its draft values. Custom keys are generally available only at creation; follow the form's format requirements.

### 5. Edit a Key

Click **`Edit Key`** to modify the name, quota, expiration, group, model restrictions, and other supported settings. **Editing does not change the key value itself.** If the site cannot update a key, the interface shows the reason.

### 6. Delete a Key

1. Click **`Delete key`** and review the confirmation. For Dahl, click **`Revoke key`**. Revocation disables the key and keeps its record on the Dahl website.
2. Select linked-channel cleanup if you also want to clean up the currently managed site. Multi-key channels retain their other keys; a channel is deleted only when no keys remain.
3. Confirm and read the message. If you're unsure whether the source key was deleted or revoked, refresh the list and check the key in the source account first.

If you selected linked-channel cleanup, check the status of the source key.

- **If the extension couldn't check linked channels or save the cleanup task, the source key stays in place.** Resolve the issue shown, leave the box checked and confirm again in the same dialog to retry the check. To skip automatic cleanup, clear the checkbox and confirm again. This deletes or revokes only the source key. Clean up the linked channels manually on the current managed site.
- **If the source key was deleted or revoked but cleanup is incomplete or its status is unknown, you don't need to delete or revoke the key again.** Restore connectivity or read access to the managed site as prompted, then click **Retry cleanup** at the top of Key Management. When several tasks are pending, the extension cleans up linked channels only for source keys it has confirmed are no longer active.

For GPT Load pools with many credentials, site rate limits can make cleanup take several minutes. When the operation may delete the whole channel, wait for it to finish before adding credentials to that channel from another window or tool, so a newly added credential is not removed with the channel.

> Bulk deletion and bulk enable/disable are not available.

### 7. Key Check (Repair)

1. Open **`Key tools`** → **`Check and repair`**. In the **Check account keys** dialog, review the selected accounts and the option to sync key names with groups, then click **`Start check and fill gaps`**.
2. The extension checks each group for a usable key and may create missing keys where automatic creation is supported. If any accounts are skipped, the **Processed** count includes them and the results list explains why. You can also see how many sites are being checked at once.
3. Closing the dialog lets the check continue in the background. Reopen it on the same Key Management page to see progress or retry from the results. Once you close the completed results, you can open them again from the check setup. To stop a running check, click **`Cancel check`**. Completed results remain available.

The extension checks up to 32 sites at once, one account per site at a time. After each account, other waiting sites get a turn first. After a timeout, the extension can move to the next account while the site is still processing the earlier request. If a site returns HTTP 429 (too many requests), try again later.

If a site responds slowly, you can wait or cancel and resume later. The extension stops waiting for an individual step after 10 minutes. The batch has no overall time limit.

After the check, accounts needing attention appear first. Expand **Accounts and options** to change the selection or name syncing.

- **Retry failed** runs another check for selected failed, partial or blocked accounts that can be retried automatically. It excludes accounts requiring input, accounts with unconfirmed changes and accounts with no result when the check stopped. Your selection stays intact. The new results replace the previous ones, so review and import any newly created keys first.
- **Resume unfinished and failed** is available after you cancel or the background check is interrupted. After reloading the page, open **View previous result** to resume. It includes retryable failures and any selected unfinished accounts for which the extension can confirm that no write was attempted. Resuming displays a new set of results. If you retry failures or resume only part of the selection, you can still select and resume the other unfinished accounts later. Key names sync only for accounts that had name syncing enabled both previously and in the current check.
- **Check selected** checks every selected account, including those that passed. After cancellation, interruption or a write timeout, changes already sent may still take effect. If a write times out, click **Refresh Key List** under the affected account in the current results to see key names, groups and other details in its default scope. Refreshing only reads the list. It never creates or renames keys. If the button is unavailable, sign in to the original account on the original site and verify the outcome there before retrying.
- Before downgrading, verify any unconfirmed key changes on the original site. Starting a new check in the older version replaces the previous results. Upgrading again cannot restore those verification reminders.

> Key Check fills gaps only when the source, permissions, and recoverability allow it. It cannot recover every key. Actions that may create a remote key explicitly warn that a new key may be created on the corresponding site.

### 8. Test API and CLI Compatibility

The key action area provides **`Test API`** and **`CLI compatibility test`**:

- Verification is a single probe that checks whether the current key and endpoint work and whether the response matches expectations.
- CLI compatibility testing evaluates suitability for CLI tools. It **does not launch or fully run an external CLI**.
- A result reflects that probe only. It does not guarantee long-term availability or permanent failure.

### 9. Bulk Operations

When you select a key, an action bar appears at the bottom of the page. You can select all keys that match the current filters or select keys by account group. Changing filters keeps your earlier selections, so check the selected count before exporting.

- Click **`Save to API credential library`** to save the selected keys to the [API Credential Library](./api-credential-profiles.md).
- To **import keys into a self-hosted AI gateway**, click the current gateway icon to preview the import, or click the arrow next to it to choose another gateway. The new gateway becomes the default even if you cancel the preview. The extension writes to the gateway only after you review the channels and confirm the import.
- Click the **Kilo Code** icon to export the selected keys together. The default format is Kilo Code 7.x. You can switch to Roo Code / Kilo Code 5.x. If no models are found, retry or enter model IDs manually. Keep both copied configurations and downloaded settings files secure because they contain plaintext keys.

> Only keys that support bulk operations participate. Bulk delete, bulk enable/disable, plain-text bulk copy, and CSV export are not currently available.

### 10. Export to Other Tools

The token action area provides different entry points by target:

- **Chat clients**: Cherry Studio, Kelivo
- **Coding agents**: CC Switch, Kilo Code / Roo Code, AI Toolbox, Cursor++
- **Gateways and routing tools**: Claude Code Router
- **Self-hosted managed sites**: The current managed-site icon is displayed directly. Clicking it opens a prefilled create-channel flow. An existing match only triggers a duplicate-risk warning; it does not update or overwrite the existing channel.

#### Export to Kilo Code / Roo Code

See [Supported Export Tools and Integration Targets](./supported-export-tools.md) for export and integration details.

## Management Links

- The account bar highlights **Keys**. Choose **Models** to see the selected account’s models and pricing when supported. For a single account, you can also copy the site URL or open the site next to the account name.
- With **All accounts** selected, filtering the key summary to one account still leaves **Models** set to all accounts.
- To add notes and tags to a frequently used key, click **`Save and Link to API Credential Library`** to save its `URL + Key` pair to the [API Credential Library](./api-credential-profiles.md).

## Security

- **Masking is not encryption**: A mask protects only what is displayed. When a full key exists, copy, verification, export, backup, and remote submission use the full value. Items containing only a mask or hash do not offer these actions.
- Saving to the API Credential Library stores the full `Base URL + key` locally in the extension, masked by default in the UI. Deleting the local profile does not revoke or modify the remote key.
- Encryption at rest depends on the source; no default application-layer encryption was identified. Protect keys in your local environment.
- Save one-time keys immediately after creation.

## FAQ

| Question | Answer |
|----------|--------|
| Why can't I see the full key? | The site may disable key reveal, or the key may be shown only once at creation. Historical OpenRouter entries without a linked local API credential cannot recover the full value, and Key Check cannot guarantee recovery. |
| How secure are my keys? | Keys are masked by default, but masking protects only the display. When a full key exists, copy, verification, export, and remote submission use it. Encryption at rest varies by source; do not assume default encryption. |
| Why can’t search find a key? | Check the selected account and filters. Try a name or visible fragment if the key cannot be revealed again, lacks a linked credential, or is temporarily unavailable. |
| Why do different accounts show different buttons? | Key Management displays actions by account capability. Sites differ in support for Tokens, native keys, and service keys. |

## Related Documentation

- [API Credential Library](./api-credential-profiles.md)
- [Model List](./model-list.md)
- [Supported Sites](./supported-sites.md)
- [Supported Export Tools and Integration Targets](./supported-export-tools.md)
- [Data Management](./data-management.md)
