# API Credential Library

> Suitable for scenarios where you only have `Base URL + API Key` without a site account. Save common API keys in one place for quick copying, API testing, model lookup, and balance/usage checks without first creating a full site account.

## Suitable Scenarios

- You only have the `Base URL` and `API Key` provided by a third-party platform, but no corresponding site console account.
- You want to centrally store frequently used interface configurations to avoid repeatedly copying them between multiple clients or CLI tools.
- You have several keys and want to group them by purpose, such as work, testing, or backup, so they are easier to find later.
- You need to verify if a key is valid and compatible with the CLI before deciding to import it into downstream tools.
- You want to use the same interface configuration directly for model viewing, interface verification, or export flows.

These credentials are independent local profiles stored by the extension. They are not site accounts or the provider's API key resources. Deleting a local profile does not revoke the real key at the provider; revoke it in the provider console when you need to disable it.

::: warning API keys are sensitive
The complete API key is stored in the extension's local storage. Masking in the list only protects its on-screen display; viewing, editing, copying, verification, backups, and some exports still use the complete key. Never post a key or exported content in public chats, issues, or repositories.
:::

## Feature Overview

- **Credential Library Management**: Store name, `Base URL`, API key, tags, and notes without relying on a site account.
- **Search and Filter** by name, `Base URL`, tags, notes, source page, API type, or any part of an API key. Key searches run locally.
- **Allowance and Usage Overview**: View balance, remaining quota windows, reset countdowns, today's usage, today's requests, available models, last refresh time, and health status when the endpoint provides that data.
- **API Testing**: Supports verifying API availability and separately testing CLI compatibility.
- **Model Integration**: Directly open the current credentials in the model list to view the model catalog and verification results.
- **Quick Export**: Prioritizes a direct action for the currently configured self-hosted site. Other targets are grouped as chat clients, coding agents, and gateways and routing tools: Cherry Studio, Kelivo, CC Switch, Kilo Code / Roo Code, AI Toolbox, Cursor++, and Claude Code Router.

![API Credential Library list](../static/image/en/api-credential-profile-list.png)

## Access Method

1. Open the plugin settings page.
2. Navigate to **`API Credential Library`** in the left-hand menu.
3. Click **`Add API Credential`** in the upper right corner.

The **`API Key`** entry in the extension popup also provides quick access to credentials. If you have already obtained a key for an upstream site in `Key Management`, you can verify or organize it there before saving it to the `API Credential Library` for easier later use.

::: tip Looking for High-Quality API Interfaces?
If you need stable and CLI-friendly API interfaces to fill your credential library, try our partners:

- [APINEBULA](https://apinebula.cc/ref/97b659cbbcbd035f): Use Claude, GPT, Gemini and more through one API. Prices start at 6% of the regular price, with 6.3 Astra at 4.7% for a limited time. Sign up through this link and enter `AIHUB` when you top up for 10% off.
- [PackyCode](https://www.packyapi.ai/register?aff=all-api-hub): Enter the `all-api-hub` promo code during recharge to get 10% off. [Setup guide](./sponsor-guides/packycode.md)
- [Sidrune AI](https://cn.sidrune.ai/register?source=allapihub&campaign=allapihub_2612_sponsor): GPT for enterprise customers starts at 0.0865× and CC Max at 0.865×. Get $3 when you sign up.
- [Modelflare](https://modelflare.dev/sign-up?utm_source=github&utm_campaign=apihub): Low-cost access to 80+ models, including GPT, Claude, Gemini, Grok, and image and video generation models. Sign up through this link for US$0.25 in free credits.
- [APIONE](https://apione.ai/?source=all-api-hub): APIONE pledges zero model substitution and zero prompt injection. Use Claude, GPT and Gemini with Claude Code or Codex. Special reseller rates and volume discounts are available.
- [Suixiang AI Relay](https://sui-xiang.com/): API relay services for Claude, Codex, Gemini, and more, with pay-as-you-go billing, daily check-in test credits, redundant routes, and automatic failover. [Setup guide](./service-guides/suixiang.md)
- [noonoo.ai](https://noonoo.ai/login?aff=Y3u6): A one-stop AI API platform for developers and businesses with Claude, GPT, Gemini, and other models, compatible with OpenAI and Anthropic APIs. Several Claude models cost as little as approximately 7.5% of official list prices; input or output rates for some GPT models are as low as approximately 7%.
- [KejiCode](https://kejicode.com/register?aff=ALLAPIHUB26) — GPT and Claude each start at 0.12x. The exclusive GPT “破甲” route costs 0.35x. Special rates for Kimi, DeepSeek and GLM start at 0.15x. Generate true 4K images for CNY 0.03 each. Alipay and WeChat Pay are accepted. Invoices are available.
- [Dola Seed on BytePlus ModelArk](https://www.byteplus.com/en/product/modelark?utm_campaign=hw&utm_content=all-api-hub&utm_medium=devrel_tool_web&utm_source=OWO&utm_term=all-api-hub): Register through BytePlus ModelArk to get 500,000 free inference tokens per model.
:::

## How to Add Credentials

### Basic Fields

| Field | Description |
|------|------|
| Name | For distinguishing different purposes, e.g., "Company Relay Station Read-only Key" |
| Base URL | The base address of the interface; it will be automatically normalized upon saving. |
| Key | The corresponding API Key. The input is masked by default and can be revealed temporarily. |
| Tags | Optional; shares the global tag system with accounts and bookmarks. |
| Notes | Can record information such as purpose, model limitations, etc. |
| Source page | Optional. Record the web page where you obtained these credentials. After saving, reopen it directly from the list to check whether the person who shared the key has updated it. |
| Expiration date | Optional. This is only a reminder date you enter; it does not mean the provider has confirmed that the key expires then. |

### API Type

Currently supports classification and verification by API type. Common types include:

- `OpenAI Compatible`
- `OpenAI`
- `Anthropic`
- `Google`

![Add an API credential](../static/image/api-credential-profile-create.png)

When you add a credential, a full URL ending in `/responses` (for example, `https://example.com/v1/responses`) preselects `OpenAI`, whether you enter it or it comes prefilled. A gateway URL, `/v1` or `/models` alone keeps `OpenAI-compatible` selected. Adding from a group uses its address only to fill in the `Base URL`. Once you choose an API type, editing the URL keeps your choice. Existing credentials keep their saved type.

If you are unsure which type to choose, follow the provider's documentation. When it gives no specific guidance, try `OpenAI Compatible` first. If you temporarily use another API type for verification, the interface will clearly indicate that this is only a temporary override and will not change the saved credential type.

### Request header overrides

If a channel requires a specific `User-Agent` or another custom header, expand **`Request header overrides`** at the bottom of the add/edit credential form, enter the header name and value, and save. For example, enter `User-Agent` and the UA required by the channel. Use × at the end of a row to remove it.

- Headers apply to this credential's model discovery, API/CLI verification, and same-origin balance/usage queries inside the extension. Cross-origin custom query URLs do not inherit them.
- Custom values replace defaults with the same header name. Browser-controlled headers such as `Host`, `Cookie`, `Origin`, and `Sec-*` cannot be overridden.
- Chrome/Edge require network request modification permission for `User-Agent` overrides. Saving requests permission; if denied, enable it in permission management and retry.
- Requests with custom headers do not follow redirects. Enter the final API address.
- Header values are masked by default and are stored in local credentials and backups. Configure headers separately in external clients after exporting.

## Balance and Usage Queries

### Allowance Overview

The credential library treats "how much is left" as a first-class concern: coding-plan quota windows and per-endpoint balances are both presented as **allowance**, so you do not have to tell them apart.

- **Overview at the top of the list**: Shows how many credentials returned allowance data and how many of those are low or critical. Clicking the most urgent one locates and highlights that credential; if a filter is active, the filter is cleared first.
- **Allowance badge on card titles**: The most urgent item is visible without expanding the panel (for example, `5-hour window: 15% left`), colored by urgency.
- **Quota windows**: Remaining percentage is shown as a progress bar, together with remaining / limit and a reset countdown (for example, "resets in 2 hours 14 minutes"). Hover the countdown to see the exact reset time.
- **Balances**: Besides the amount itself, if the provider also reports today's spend, the library estimates how many days the balance lasts at today's usage.

The extension uses the same allowance levels for the display and alerts to help you decide which keys need attention. **A low or critical level does not mean the provider will disable or throttle your key.**

- Quota windows: below 20% remaining is critical, below 50% is low.
- Balances: fewer than 3 days at today's spend is critical, fewer than 7 days is low; without today's spend no estimate is shown, only the balance.
- For New API keys with a total quota limit, the same thresholds apply to the percentage remaining. Unlimited keys skip this check. If the provider also reports the account wallet balance, you get a separate alert when it reaches zero or falls below it.

### Usage Forecasts and Key Expiry

When a quota window includes enough timing and usage data, expand the credential to compare the percentage of quota used with the percentage of time elapsed. A marker on the progress bar shows how much quota would remain at a steady pace. If you’re on track to run out before the reset, you’ll also see an estimate of how long the remaining quota will last. The estimate changes with usage. Your pace alone never triggers an alert.

A warning appears below the key field when the provider confirms that the key expires in less than 7 days or has already expired. Before expiry, the warning shows the time remaining and the exact expiry date together, for example, “Expires in 3d (12/30/2026, 3:30 PM)”. For the first 7 days after expiry, it shows how long ago the key expired. Hover over the time with the dotted underline, focus it with Tab or tap it to see the exact expiry date and time. The date appears directly if the key expired more than 7 days ago, a replacement key is still expired or a custom source cannot be matched to the key.

If you pause advance warnings, you’ll still get an alert when the key expires. Warnings resume automatically when you replace the key or the provider changes the expiry date. A date you enter locally serves only as a reminder. If a query uses a separate token or a custom endpoint on another site, the date it returns cannot confirm whether the current key has expired.

If a check fails or a retry is pending, reminders show the last confirmed key expiry. They do not reuse old quota or balance readings. After a failed check, the row shows the last confirmed date for expiring or expired keys and lets you pause or resume that reminder. Replacing the key, changing or disabling the query, or a successful check that no longer confirms that date stops reminders based on it. An overridden Authorization header also prevents confirmation of the current key’s expiry. Editing profiles in an older version can clear pauses. Check them again after upgrading.

Select **Replace key → Save and check** to save the new key before checking it. If the check fails or the provider returns no date, select **Check again** without saving the key again.

The extension normally checks models and usage in the background every 30 minutes, including for older credentials with no query method set. It waits longer after repeated failures or when the provider asks it to retry later. Checks continue even if you turn off [credential allowance alerts](./task-notifications.md). To stop background checks for a credential, set its query method to **Disabled**.

If the browser’s extension background process cannot use Web Locks, scheduled checks skip network requests and writes to the credential library to protect your edits. Previously confirmed expiry dates can still trigger reminders. You can refresh models and usage manually. After you update or switch to a browser that supports Web Locks, automatic queries resume at the next eligible scheduled check.

### Displayable Metrics

Each credential card can display a balance and usage overview, with common metrics including:

- Balance
- Today's Usage
- Today's Requests
- Today's Tokens
- Available Models
- Last Refresh Time
- Health Status and Last Error

This data comes from query endpoints supplied by the provider. Whether anything can be displayed, and which fields are available, depends on the provider. Missing data does not necessarily mean the key is invalid; try another query method.

### Query Method

You can choose the balance/usage query method for each credential:

- **Auto-detect**: Attempts compatible methods in a built-in order.
- **NewAPI Token**: Suitable for querying token usage compatible with New API.
- **OpenAI Billing**: Suitable for standard OpenAI Billing queries.
- **Sub2API**: Suitable for Sub2API-style interfaces.
- **TeamoRouter balance and usage**: Reads the available account balance and this API key's cost, requests, and tokens for today in your local time zone. Official TeamoRouter domains are detected automatically; no console login is needed.
- **Custom Read-only Endpoint**: Suitable for sites with custom read-only query endpoints.
- `Disabled`: Does not query balance and usage, only retains the credential itself.

Auto-detect tries several query methods in order and uses the first one that works. It is not failover or load balancing for API requests, and it does not switch keys or model requests for you.

### Custom Read-only Query

If none of the built-in methods return data and you know the site's own query endpoint, select **`Custom Read-only Endpoint`**:

1. Select **`Custom Read-only Endpoint`**.
2. Enter the query address, such as the usage endpoint from the provider documentation.
3. Follow the form prompts to specify where balance, usage, and other values appear in the response. The extension parses and displays them for you.

## Stability and Rate Limiting

To protect your account from being judged as abnormal by upstream sites, All API Hub has a built-in **Smart Request Limiter**:

- **Concurrency Control**: Defaults to limiting the number of concurrent requests to a single site to 2.
- **Rate Control**: Limits the request rate to a single site to approximately 18 times per minute (supports small bursts).
- **Auto-Queueing**: When refreshing multiple accounts or performing batch verification, requests exceeding the limit will automatically enter a queue to avoid triggering 429 Too Many Requests errors.

::: tip Note
This limit primarily applies to refresh and verification actions in the extension background. It does not affect direct API calls made through other tools such as Cherry Studio.
:::

## Common Operations

### 1. Test API

Click **`Test API`** on the card to confirm:

- If the current key can still be used.
- If the model list can be fetched.
- If the response conforms to the expected API type.

This is useful when changing keys, switching networks, or troubleshooting "client cannot connect, but the site seems alive."

Under **`Test mode`**, choose **`Streaming`** (the default) or **`Non-streaming`**. Generation tests use the selected mode, and their results and newly saved history show that mode. Fetching the model list is unaffected. If the endpoint rejects a request, you can switch modes and test again; tests do not switch automatically.

A verification result describes only that probe. It does not mean the key is permanently valid or invalid; verify again after changing networks or keys, or whenever you notice a problem.

### 2. CLI compatibility test

Click **`CLI compatibility test`** to open the same **`API Testing`** dialog with a client simulation preset selected. Use it to check:

- If the current interface is suitable for CLI tools.
- If the model ID can be used in CLI scenarios.
- If there are compatibility differences such as "web can call, but CLI cannot."

This check does not launch Claude Code, Codex, Gemini CLI, or another program. It simulates the protocols and tool-calling patterns commonly used by those CLIs to help you assess compatibility in advance.

Selecting a client sets its default API type; you can then change the protocol manually and choose a test. Under **`Test mode`**, choose **`Streaming`** (the default) or **`Non-streaming`**. Results show the selected mode, and failures do not trigger an automatic mode switch. Opening the shortcut does not start a test.

Switching API types or simulated clients keeps the current model ID. If it’s missing from the list, test the ID directly, try a related model or choose another from the list. Retry if the list is empty or fails to load. When you return to an API type, click the last model shown below the field to restore it. This shortcut lasts until the dialog closes.

### 3. Open in Model List

After clicking **`Open in Model List`**, the model list page uses the current API credential as its data source. This lets you view the model catalog and verify model availability without first creating a site account.

This only uses the credential as a data source for the model catalog. It is not full provider model management and does not guarantee that every listed model supports every capability.

### 4. Quick Export

To export credentials in bulk, select them on the settings page or in the extension popup. Use the checkbox next to an endpoint URL to select all credentials for that endpoint. To select every credential across all endpoints, click **Select all endpoints** above the endpoint list or dropdown. Click it again to clear the selection.

Your selection is preserved when you switch endpoints or search. When a filter is active, the checkbox above the list affects only matching credentials. Click the selection count in the floating toolbar at the bottom to review your selection by endpoint or remove credentials from it.

- Click the current gateway's icon to preview the channels to import. To switch gateways, use the dropdown next to the icon. The extension writes to the gateway only after you review the destination URL and confirm the import. If some imports fail, you can retry just those items.
- Click the Kilo Code icon and choose the Kilo Code 7.x format or the legacy Kilo Code / Roo Code format. If no models were found for a credential, retry under that credential or enter model IDs manually. Then copy the configuration or download the settings file.

Supports direct export from a single credential to:

- **Self-hosted site**: The actions area shows the currently configured self-hosted site icon. Selecting it opens a prefilled new-channel flow; nothing is written until you review and submit it. Even when a matching channel is detected, the extension only warns about the duplicate risk and does not update or overwrite the existing channel. Fields and failure results vary by managed site, and a failed write is not rolled back automatically.
- **Chat clients**: Cherry Studio, Kelivo
- **Coding agents**: CC Switch, Kilo Code / Roo Code, AI Toolbox, Cursor++
- **Gateways and routing tools**: Claude Code Router

Except for the direct self-hosted-site action, all targets are grouped under the **`Export`** menu. Different tools receive credentials in different ways: some use deep links, some use the clipboard or generated configuration, and Claude Code Router calls remote management APIs. These are not one uniform “secure configuration export.”

Exports may contain the complete API key. Some deep links or import codes use Base64, but Base64 is encoding rather than encryption, so protect that content.

Each tool expects different fields and import steps. Follow the export dialog and see [Supported Export Tools and Integration Targets](./supported-export-tools.md) and [Quick Export Site Configuration](./quick-export.md) for Kilo Code, Cursor++, Kelivo, and other targets.

If you simply want to store several keys in one place, verify them, and then export them, the `API Credential Library` is more direct and does not require a full site account.

![Export menu](../static/image/api-credential-profile-export-menu.png)

## Usage Recommendations

- **Name with Purpose**: For example, "OpenAI Read-only Test Key" or "Company Relay Station Claude Specific Key" for clearer filtering later.
- **Use Tags as Groups**: For example, `Work`, `Personal`, `Production`, `Test`, `Temporary`.
- **Verify Before Export**: This prevents batch importing invalid keys into multiple clients.
- **Record Limitations in Notes**: For example, "Only supports Anthropic," "Balance display is inaccurate," "Internal network only."
- **Remember what deletion means**: Deleting a local profile does not revoke the real key at the provider.

## Backup and Security Notes

The API Credential Library is included in normal backup, restore, and selective WebDAV synchronization. A full backup may contain complete API keys and Bearer tokens used by custom queries. Protect backup files like passwords.

WebDAV encryption must be explicitly enabled, configured, and protected with a password. It does not mean the extension's local storage, ordinary JSON backups, clipboard, or exports to external tools are encrypted by default.

Copying an API key places the complete secret on the system clipboard. When exporting to another tool, the key may appear in a deep link, clipboard content, generated configuration, or a remote management API. Never post this content in public chats, issues, or repositories.

## Frequently Asked Questions

| Question | Description |
|------|------|
| I only saved the credential, why is there no balance data? | The current query method may not be compatible with the site, or the site does not provide a corresponding read-only interface. Missing balance data does not necessarily mean the key is invalid; try switching the query method or using a custom read-only query. |
| Why does the model-related verification require a model ID? | Some CLI compatibility checks and model call verifications require a specific model. The interface will try to automatically suggest a model, or you can manually enter one. |
| Can it replace account management? | Not entirely. The `API Credential Library` is better for saving and using standalone API keys for API testing, model lookup, and export; account management is still responsible for site identification, balance refresh, check-ins, usage synchronization, and other account-level capabilities. |
| Will the API Credential Library be included in backups? | Yes. It is part of the shared data and can be migrated along with data import/export and selective synchronization via WebDAV. Importing profile data may show Merge, Replace, or Skip options. |
| Does successful verification guarantee that every tool will work? | No. Verification represents one API probe. A target tool may use a different protocol, model, or configuration, so test again in that tool. |
| Does deleting a profile revoke the remote API key? | No. Deletion only removes the local record; revoke the remote key separately in the provider console. |

## Related Documents

- [Quick Export Site Configuration](./quick-export.md)
- [Supported Export Tools and Integration Targets](./supported-export-tools.md)
- [CLIProxyAPI Management](./cliproxyapi-integration.md)
- [Data Import and Export](./data-management.md)
- [WebDAV Backup and Automatic Synchronization](./webdav-sync.md)
