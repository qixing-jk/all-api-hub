# Add Accounts

> This guide explains how to add AI site accounts to All API Hub through auto-detection, manual entry, or bookmark import. After adding an account, see [Account Management](./account-management.md) for organization, sorting, and bulk operations.

## 1. Auto Detection (Recommended)

This is the simplest way to add an account. First sign in to the target site in your browser, then:

1. Click **"Add Account"**.
2. Enter the **Site URL**.
3. Click **"Auto Detect"**.
4. The extension will attempt to identify the site type and the account currently signed in, then fill in the required information.
5. Review the information and save the account.

If the site uses Cloudflare verification, the extension will open a helper window and continue detection after verification is complete. If auto-detection fails, see the [FAQ](./faq.md) to check your sign-in state, authentication method, and site compatibility, or use manual addition below.

::: tip Security verification during auto-detection
If auto detection asks for an access token, the extension keeps the detected account details.

- **New API**. Paste a complete token if you already have one. In the toolbar popup, **Create token in extension** and **Get from site** carry your form into the side panel. The extension opens the form in a full page if the side panel is unavailable or fails to open. See [Create a New API management token in the extension](#new-api-token-in-extension) for the next steps.
- **Other sites**. In the toolbar popup, choose **Continue in side panel**, or **Continue in full page** if the side panel is unavailable. Then open the site, copy the token, and return to the form to paste it.
:::

<a id="console-api-key-pair"></a>
### Console credentials and API keys

TeamoRouter and Novita account forms provide separate **Console credential** and **API Key** fields. You can supply either one or keep both. Acquiring a console credential preserves the API key already entered, and detecting the same account again does not require creating another key. When adding an account or changing credentials, the extension verifies each supplied credential and checks that both belong to the same account. Ordinary edits, such as changing the name, do not require revalidation while the site address, account identity and credentials remain unchanged.

- **TeamoRouter** prefers the API key. If an account read rejects it with 401, the extension checks the console credential's account identity before attempting to recover the read. A recovered refresh shows a credential warning while keeping the retrieved data available.
- **Novita** prefers the console credential for account reads and can try the saved API key after a 401 response. Creating, renaming and deleting keys still require a console credential; API keys support account reads and model/IP policy operations.

Read recovery does not make an invalid credential pass individual verification or automatically retry writes with another credential. If the console credential expires, sign in to the site and acquire it again. A valid API key can continue serving the operations it supports. See [Key Management](./key-management.md) for current-credential indicators and the rules for revealing and copying keys.

<a id="manual-addition"></a>
## 2. Manual Addition

Required information and where to find it vary by site type. The following sections explain manual addition for each supported type.

> **Site Type** is optional. You can save the account without selecting one; its site type will initially be recorded as `unknown`, and a later refresh or detection may fill it in automatically.

Quick links:

- [New API](#manual-new-api)
- [Sub2API](#manual-sub2api)
- [OpenRouter](#manual-openrouter)

<a id="manual-new-api"></a>
### 2.1 New API

> Page layouts, button labels, and feature locations may differ between customized New API sites. Follow the interface shown by the site you use.

1. Sign in to your New API site.
2. Click the **All API Hub** extension icon in the browser toolbar. Opening it in the side panel is recommended so you can compare both interfaces while filling in the form.
3. Click **"Add Account"**, then use the current site address or enter the address manually.
4. Click **"Manual Add"**.

   ![Click Add Account](../static/image/manual/new-api/add-account.png)

5. Fill in the following fields. Click a field name to jump to its instructions:

   - [**Site Name**](#manual-new-api-site-name)
   - [**Site Type**](#manual-new-api-site-type)
   - [**Username and User ID**](#manual-new-api-user-id)
   - [**Access Token**](#manual-new-api-access-token)

   <a id="manual-new-api-site-name"></a>

   **Site Name**: A custom name used to distinguish the account in the extension.

   <a id="manual-new-api-site-type"></a>

   **Site Type**: Select `new-api`.

   ![Manual account form](../static/image/manual/new-api/account-form.png)

   <a id="manual-new-api-user-id"></a>

   **5.1 Finding the username and User ID**

   After signing in to the New API site, open its Profile or Personal Information page. Your username and User ID are shown there.

   ![Username and User ID in the profile](../static/image/manual/new-api/profile-user-info.png)

   <a id="manual-new-api-access-token"></a>

   **5.2 Finding the Access Token**

   If you have already saved a valid, complete Access Token, you can enter it directly.

   If the form offers token creation, you can also [create a management token in the extension](#new-api-token-in-extension).

   Check the token page and buttons on your deployment before choosing a workflow below. The release version is only a guide: forks and backports may use a different workflow.

   Newer New API sites (from `v1.0.0-rc.41`) keep every token on the **Security → Access Tokens** page (usually `/security`): choose **Create access token**, pick the permissions and expiry the site asks for, and complete its security verification. The full token is shown only once. Copy it immediately and paste it into the extension's **Access Token** field. Grant all the permissions the dialog lists — a token with too few returns 403 later, when reading usage, balance or managing API keys. Each token is a separate entry that can be revoked on its own, and creating one does **not** invalidate the others.

   <details>
   <summary>Sites with only Generate / Regenerate buttons (usually rc.40 and earlier)</summary>

   Older versions keep a single token in the Security section near the bottom of the profile page: choose **Generate**, or **Regenerate** when a token already exists. **Regenerating invalidates the old Access Token**, so update any other tools that use it.

   ![Access Token in the Security section](../static/image/manual/new-api/access-token.png)

   </details>

   This token manages your account; API keys from Token Management are used for model calls.

6. Enter a **Recharge Amount Ratio** (`CNY/USD`, greater than 0), then save the account. Check the actual site for its recharge ratio and enter the value used by that site.

   ![Enter the recharge amount ratio](../static/image/manual/new-api/exchange-rate.png)

::: tip Recommended settings
Prefer **Access Token Authentication**. If the account cannot refresh after saving, first check the site type, User ID, and Access Token. Try Cookie authentication only when the target site specifically requires it.
:::

::: warning Protect your account information
Access Tokens and Cookies are sensitive information. Do not share their full contents or expose them in public screenshots or issue reports.
:::

<a id="new-api-token-in-extension"></a>
#### Create a New API management token in the extension

If auto detection identifies a New API account and asks for an access token, choose **Create token in extension**. This works on sites that can issue scoped management tokens even when their own token management page is unavailable. Creating a token and saving an account were verified on AI Facai with Linux DO.

![Choosing Create token in extension after auto detection](../static/image/en/new-api-token-creation-entry.png)

1. Choose the token permissions and expiration. Click **Verify and create token** and follow the verification steps offered by the site.
2. The extension verifies the token and fills it into the account form. Review the account details and click **Save Account**.

For third-party verification, leave the original site tab open and authorize in the new tab. In the extension, choose **Go to authorization** to return to that tab, or cancel. After you authorize, the extension confirms the authorization, creates the token and checks it.

Before authorization starts, the extension can try once to reconnect to the same account in the original tab. If it cannot confirm your sign-in, your entries are kept. Open the site, complete any security check or sign in to the indicated account as prompted, then reconnect. If the authorization tab closes, times out or returns no confirmation, start a new verification. If a token may already have been created, review the existing tokens first to avoid duplicates.

![Confirming the account after the extension verifies and fills in the token](../static/image/en/new-api-token-ready-to-save.png)

While the token is valid and has the required permissions, the extension can refresh the account after you sign out of the site. You can also paste a complete token you already have, or choose **Get from site** to copy or create one there and paste it back.

<a id="manual-sub2api"></a>
### 2.2 Sub2API

> Page layouts, button labels, and feature locations may differ between Sub2API sites. Follow the interface shown by the site you use.
> Sub2API stores its Access Token in browser local storage, and the sign-in token expires. Prefer **Auto Detection** (Section 1). If you need to add it manually, follow these steps.

1. Sign in to your Sub2API site.
2. Click the **All API Hub** extension icon in the browser toolbar. Opening it in the side panel is recommended so you can compare both interfaces while filling in the form.
3. Click **"Add Account"**, then use the current site address or enter the address manually.
4. Click **"Manual Add"**.

   ![Click Add Account](../static/image/manual/sub2api/add-account.png)

5. Fill in the following fields. Click a field name to jump to its instructions:

   - [**Site Name**](#manual-sub2api-site-name)
   - [**Site Type**](#manual-sub2api-site-type)
   - [**User ID**](#manual-sub2api-user-id)
   - [**Access Token**](#manual-sub2api-access-token)

   <a id="manual-sub2api-site-name"></a>

   **Site Name**: A custom name used to distinguish the account in the extension.

   <a id="manual-sub2api-site-type"></a>

   **Site Type**: Select `sub2api`.

   ![Manual account form](../static/image/manual/sub2api/account-form.png)

   <a id="manual-sub2api-user-id"></a>

   **5.1 Finding the User ID**

   The Sub2API profile page shows only the username and email address. To find the numeric User ID, use browser developer tools:

   1. After signing in to the Sub2API site, press `F12` to open developer tools.
   2. Switch to the **Network** tab and press `F5` to reload the page.
   3. Find the `auth/me` request, open it, and select **Response**.
   4. Find the `"id"` field inside `"data"`. That number is your User ID.

   > Alternative: In developer tools, open **Application** → **Local Storage** → the site domain, then find `auth_user`. Its `id` field is also your User ID.

   <a id="manual-sub2api-access-token"></a>

   **5.2 Finding the Access Token**

   Sub2API stores its Access Token in browser local storage instead of displaying it on the page. Use developer tools to retrieve it:

   1. After signing in to the Sub2API site, press `F12` to open developer tools.
   2. Open **Application** → **Local Storage** → the site domain.
   3. Find `auth_token` and copy its value, a long string that usually begins with `eyJ`. This is the Access Token.

   > This token is used to sign in to the site. It is not an API key from the API Keys page used to call models.

   ::: tip Choosing a session
   With the default **Browser session** mode, the extension uses your website sign-in. After you close the site, it can resync through a temporary window. If your sign-in expires, the website key is cleared, or you switch accounts, sign in to the matching account on the site again.

   To use multiple accounts on one site or renew an account independently of the website, select **Independent session** under **Session mode**.

   1. Enter the **User ID**. If you have not configured Account Login, choose **Set up login** and enter your login details.
   2. In Account Login, choose **Get session** and complete any verification. When **Independent session ready.** appears, save the account. If you need a new session, choose **Re-sign in** under **Session mode**. Turning on **Automatic login recovery** also lets the extension sign in again in the background if the session expires.
   3. If you already have a Refresh Token, expand **Manual import or paste Refresh Token**. Choose **Import from site** on sites that support it, or paste the token. Import uses the website session. Using that session in multiple browsers or tools can interrupt renewal. When the site keeps its renewal credential in the browser, the extension directs you to the login option above.

   With **Independent session** selected, you need a renewal credential before you can save. The credential is included in account backups and exports. Keep these files private.
   :::

6. Enter a **Recharge Amount Ratio** (`CNY/USD`, greater than 0), then save the account.

   Auto-detection first uses the recharge conversion setting returned by the site. It falls back to the default value **7.2** only when the site provides no valid value. You can also adjust it to match the actual recharge ratio. This value only affects balance conversion in the interface and does not affect account behavior.

   ![Enter the recharge amount ratio](../static/image/manual/sub2api/exchange-rate.png)

::: tip Recommended settings
Sub2API supports **Access Token Authentication only** and does not support Cookie mode. Prefer **Auto Detection**, which reads the token and fills in the User ID automatically. If the account cannot refresh after saving, first check the site type, User ID, and Access Token.
:::

::: warning Protect your account information
Access Tokens are sensitive information. Do not share their full contents or expose them in public screenshots or issue reports.
:::

<a id="manual-openrouter"></a>
### 2.3 OpenRouter

1. Sign in to OpenRouter.
2. Click the **All API Hub** extension icon in the browser toolbar. Opening it in the side panel is recommended so you can compare both interfaces while filling in the form.
3. Click **"Add Account"**, then use the current site address or enter the address manually.
4. Click **"Manual Add"**.

   ![Click Add Account](../static/image/manual/open-router/add-account.png)

5. Fill in the following fields. Click a field name to jump to its instructions:

   - [**Site Name**](#manual-openrouter-site-name)
   - [**Site Type**](#manual-openrouter-site-type)
   - [**Access Token**](#manual-openrouter-access-token)

   <a id="manual-openrouter-site-name"></a>

   **Site Name**: A custom name used to distinguish the account in the extension.

   <a id="manual-openrouter-site-type"></a>

   **Site Type**: Select `openrouter`.

   ![Manual account form](../static/image/manual/open-router/account-form.png)

   <a id="manual-openrouter-access-token"></a>

   **5.1 Finding the Access Token**

   In the OpenRouter console, open **"Management Keys"**, click **"+ New Key"** in the upper-right corner, complete the form, and click **"Create"**. Copy the new API key and enter it in All API Hub's **"OpenRouter Management Key"** field.

   > The full key is displayed only once. If you lose it, create a new one and enter it again.

   Quick link: [https://openrouter.ai/settings/management-keys](https://openrouter.ai/settings/management-keys)

   ![Management Key on the Management Keys page](../static/image/manual/open-router/management-key.png)

6. Enter a **Recharge Amount Ratio** (`CNY/USD`, greater than 0), then save the account. This value converts the USD balance to CNY for display. Enter the conversion ratio you want to use; it does not affect the OpenRouter account or billing.

   ![Enter the recharge amount ratio](../static/image/manual/open-router/exchange-rate.png)

::: tip Recommended settings
OpenRouter always uses a **Management Key (Access Token)**. You do not need to enter a User ID, and Cookie mode is not supported. If the account cannot refresh after saving, confirm that the key came from OpenRouter's Management Keys page. Existing keys cannot be displayed in full again, so create a new one and copy it immediately.
:::

::: warning Protect your account information
Management Keys are sensitive information. Do not share their full contents or expose them in public screenshots or issue reports.
:::

<a id="manual-vercel-ai-gateway"></a>
### 2.4 Vercel AI Gateway

1. Sign in to the [Vercel console](https://vercel.com/) and open the team that uses AI Gateway.
2. Choose **Add account → Manual addition** in the extension, enter `https://vercel.com`, and select the `vercel-ai-gateway` site type.
3. Create an access token with access to the target team on [Vercel Tokens](https://vercel.com/account/settings/tokens), complete any email verification, and immediately paste the complete token into the extension's **Access Token** field. This is a Vercel account access token, distinct from an AI Gateway inference API key.
4. Wait for the team list and select the team that owns the credits and keys. Saving verifies token membership again. Different teams can be saved as separate accounts.
5. Enter a website name and a positive `CNY/USD` conversion rate, then save. Balances are read in USD; the rate only affects display conversion. If the token expires, create a replacement in the console and update the saved credential.

::: warning Protect access tokens
Keep complete tokens out of public screenshots and feedback. Console cookies cannot replace this access token, and the extension cannot create or renew Vercel tokens in the background.
:::


## 3. Cookie Mode

For some sites with strict API protection or extensive customization, try **"Cookie Mode"** if Access Token mode does not work. In this mode, the extension uses your current signed-in session (Cookie) to request data.

Cookies can expire and are not supported by every site. Try auto-detection and Access Token authentication first, and switch to Cookie mode only when the target site specifically requires it.

## 4. Importing Accounts from Bookmarks

If you keep AI relay sites in browser bookmarks, use "Import from Bookmarks" to scan them and create multiple account candidates:

- The entry point is at the top of Account Management and inside the Add Account dialog as "Import Accounts from Bookmarks".
- Bookmark access is an **optional permission**. The extension can read bookmarks only after you grant permission.
- The flow is:

  > Grant permission → Read bookmark tree → Select scope → Scan and create candidates → Preview → Import → Results summary

- Existing accounts are skipped by default and are not imported again.
- The extension will do its best to add accounts automatically. Some sites may need you to sign in, complete verification, or fill in a few details.
- Results summarize added, incomplete, and skipped entries. Unselected candidate sites, including existing sites skipped by default, count as skipped.
- Added accounts are kept. After signing in or completing site verification, use "Retry incomplete items". Entries successfully added in this batch are not added again by retries.
- Use "Finish manually" to open the regular Add Account dialog with the URL and any detected site type and authentication method, then complete the site-specific setup.

## 5. Improving the Account Addition Experience

Under **Settings → Basic Settings → Account Management**, you can enable these options to make adding accounts faster:

- ⚡ **Auto-fill Current Page URL**: Automatically fills the current browser tab's URL when you click "Add Account".
- 🔑 **Automatically create keys after adding an account** is off by default. Turn it on and choose **Default key only** or **All available groups**. When you add an account on a supported site, you can close the popup as soon as the account is saved. The extension checks for missing keys and creates them in the background. It skips existing accounts. Saving and configuring a managed site still follows the usual steps.
  - In the account list, you can check progress, stop further key creation, or provide missing details. Requests already sent may still succeed. If the outcome is unclear, check again before creating another key to avoid duplicates.
  - The extension automatically saves keys shown only once to the API credential library when it creates them in the background. Full backups and any sync that includes the library also include these keys. Keys you can retrieve from the site stay on the site. If a key is marked as temporarily stored, retry saving it before you quit the browser.
- ⚠️ **Warn When Adding Duplicate Accounts**: When you add an existing site with the same URL, the extension asks for confirmation. You can continue, cancel, or disable future duplicate-account warnings and continue this addition.

::: tip Defaults for a new profile
For a new profile with no account settings configured, these options default to:

- Auto-fill URL: Off
- Automatically create keys after adding an account: Off
- Warn when adding duplicate accounts: On
- Sorting priorities: All 10 enabled

These are defaults for a new profile, not settings that remain fixed after you change them.
:::

## Related Documents

- [Account Management](./account-management.md)
- [Getting Started](./get-started.md)
- [Supported Sites and System Types](./supported-sites.md)
- [FAQ](./faq.md)
