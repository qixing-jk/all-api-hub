# Getting Started

In just a few minutes, you can start your journey of intelligent AI asset management. All API Hub can help you automatically sync quotas, perform daily check-ins, and integrate with your favorite AI tools with one click.

## 1. Installation

For the best experience (including automatic updates), we **strongly recommend installing from each browser's official store**.

| Channel | Download Link | Current Version | Users |
|---|---|---|---|
| Chrome Store | [Chrome Store](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo) | [![Chrome version](https://img.shields.io/chrome-web-store/v/lapnciffpekdengooeolaienkeoilfeo?label=Chrome&logo=googlechrome&style=flat)](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo) | [![Chrome Web Store Users](https://img.shields.io/chrome-web-store/users/lapnciffpekdengooeolaienkeoilfeo?label=Chrome%20Users)](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo) |
| Edge Store | [Edge Store](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) | [![Edge version](https://img.shields.io/badge/dynamic/json?label=Edge&prefix=v&query=%24.version&url=https%3A%2F%2Fmicrosoftedge.microsoft.com%2Faddons%2Fgetproductdetailsbycrxid%2Fpcokpjaffghgipcgjhapgdpeddlhblaa&logo=microsoftedge&style=flat)](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) | [![Edge Add-ons Users](https://img.shields.io/badge/dynamic/json?label=Edge%20Users&query=$.activeInstallCount&url=https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/pcokpjaffghgipcgjhapgdpeddlhblaa)](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) |
| Firefox Store | [Firefox Store](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24}) | [![Firefox version](https://img.shields.io/amo/v/%7Bbc73541a-133d-4b50-b261-36ea20df0d24%7D?label=Firefox&logo=firefoxbrowser&style=flat)](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24}) | [![Mozilla Add-on Users](https://img.shields.io/amo/users/%7Bbc73541a-133d-4b50-b261-36ea20df0d24%7D?label=Firefox%20Users)](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24}) |

<details>
<summary>📦 Manual Installation, Safari, or Mobile? (Click to expand)</summary>

- **GitHub Stable**: Use [GitHub Releases](https://github.com/qixing-jk/all-api-hub/releases) when you cannot install a store build or Chrome Web Store compatible build, or need to temporarily install a published fix. Chromium users should install the self-updating `.crx`, which updates just like the store build; the unpacked `.zip` does not auto-update. See [Installation Channels and Updates](./extension-update-install.md).
- **Nightly pre-release**: For early access and testing. It may be less stable than the store build. Nightly is also a manual installation channel; Chromium users can get automatic updates through the [self-updating `.crx`](./chromium-crx-self-update.md).
- **Safari (Mac)**: Requires installation via Xcode. See the [Safari Installation Guide](./safari-install.md).
- **QQ / 360 / Brave / Vivaldi / Opera, etc.**: Installation paths differ across Chromium browsers. Brave, Vivaldi, and Opera can usually try Chrome Web Store first; if a store path is unavailable, use manual loading. See the [Other Browser Installation Guide](./other-browser-install.md).
- **Mobile**: Supports Edge mobile, Firefox Android, Kiwi, etc. See [Mobile FAQ](./faq.md#mobile-browser-support).

</details>

<a id="add-site"></a>
## 2. Add Your First Account

This is the most crucial step for using the plugin. We **highly recommend using the "Auto-Recognize" feature**, which is as simple as scanning a QR code to log in.

### 2.1 Auto-Recognize (Recommended)

::: tip First Step
Open and log in to your AI proxy station website in your browser first.
:::

1. Click the plugin icon in the top-right corner of your browser to open the main page.
2. Click **`Add Account`**.
3. Enter the URL of the site in the dialog that appears.
4. Click **`Auto-Recognize`**.
5. After confirming the information is correct, click **`Confirm Addition`**.

::: tip Don't have an account yet?
If you are looking for stable, efficient, and highly compatible AI relay services, try our partners:

- [APINEBULA](https://apinebula.cc/ref/97b659cbbcbd035f): Use Claude, GPT, Gemini and more through one API. Prices start at 6% of the regular price, with 6.3 Astra at 4.7% for a limited time. Sign up through this link and enter `AIHUB` when you top up for 10% off.
- [PackyCode](https://www.packyapi.ai/register?aff=all-api-hub): Enter the `all-api-hub` promo code during recharge to get 10% off. [Setup guide](./sponsor-guides/packycode.md)
- [Modelflare](https://modelflare.dev/sign-up?utm_source=github&utm_campaign=apihub): Low-cost access to 80+ models, including GPT, Claude, Gemini, Grok, and image and video generation models. Sign up through this link for US$0.25 in free credits.
- [APIONE](https://apione.ai/?source=all-api-hub): APIONE pledges zero model substitution and zero prompt injection. Use Claude, GPT and Gemini with Claude Code or Codex. Special reseller rates and volume discounts are available.
- [Suixiang AI Relay](https://sui-xiang.com/): API relay services for Claude, Codex, Gemini, and more, with pay-as-you-go billing, daily check-in test credits, redundant routes, and automatic failover. [Setup guide](./service-guides/suixiang.md)
- [88API Token Aggregation Platform](https://88api.net/sign-up?aff=XcTj): A one-stop multi-model API platform operated by a Hong Kong company, with a unified API for text, image, speech, and video models. Supports adding and switching providers in CC Switch, major international payment methods, and invoicing. Register through the dedicated link for bonus credits.
- [noonoo.ai](https://noonoo.ai/login?aff=Y3u6): A one-stop AI API platform for developers and businesses with Claude, GPT, Gemini, and other models, compatible with OpenAI and Anthropic APIs. Several Claude models cost as little as approximately 7.5% of official list prices; input or output rates for some GPT models are as low as approximately 7%.
- [KejiCode](https://kejicode.com/register?aff=ALLAPIHUB26) — GPT and Claude each start at 0.12x. The exclusive GPT “破甲” route costs 0.35x. Special rates for Kimi, DeepSeek and GLM start at 0.15x. Generate true 4K images for CNY 0.03 each. Alipay and WeChat Pay are accepted. Invoices are available.
- [Dola Seed on BytePlus ModelArk](https://www.byteplus.com/en/product/modelark?utm_campaign=hw&utm_content=all-api-hub&utm_medium=devrel_tool_web&utm_source=OWO&utm_term=all-api-hub): Register through BytePlus ModelArk to get 500,000 free inference tokens per model.
:::

> **Shield Bypass Tip**: If the site has Cloudflare verification (5-second shield), the plugin will automatically pop up a window to assist with bypassing it. Once verified, it will continue the recognition process automatically.

<a id="manual-addition"></a>
### 2.2 Manual Addition (Alternative)

If auto-detection fails, click **"Manual Add"**, select the site type, and enter the account information yourself. See the [manual account addition guide](./add-account.md#manual-addition) for the required fields, where to find the Access Token, and important precautions.

---

## 3. Supported Site Types

No matter which architecture you use, there is a good chance we support it:
- **Account-site compatible architectures**: New API, Sub2API, One API, one-hub, Veloera, DoneHub, and more.
- **Specialized account platforms and compatible implementations**: [OpenRouter](https://openrouter.ai/), [AnyRouter](https://anyrouter.top/register?aff=tDKX), [AgentRouter](https://agentrouter.org/register?aff=TUX6), [AIHubMix](https://aihubmix.com/?aff=W3DN), Super-API, v-api, Neo-API, and more.
- **Self-hosted admin backends**: OmniRoute, CLIProxyAPI, New API, Magpie, Sub2API, gpt-load, AxonHub, Claude Code Hub, [Octopus](https://github.com/bestruirui/octopus), Veloera, DoneHub, and more. The options for channel migration and model sync depend on the gateway.

::: tip Compatibility Tip
Relay sites built on account-site compatible architectures can usually be added as accounts. AxonHub, Octopus, Claude Code Hub, and similar systems are mainly used as self-hosted admin backends. For a complete compatibility list, please check [Supported Sites and System Types](./supported-sites.md).
:::

<a id="quick-export-sites"></a>
## 4. Quick Export and Integration

After adding an account, you can "push" these configurations to other AI tools with one click, eliminating the need for manual copy-pasting.

1. Go to the **`Key Management`** page.
2. Find the key you want to export. To import it into your configured self-hosted site, select that site's icon directly in the actions area. For other tools, select **`Export`** and choose a target from **Chat clients**, **Coding agents**, or **Gateways and routing tools**.
3. Follow the dialog instructions to launch the application, copy or download the configuration, or import it through the target management API.

> For a complete list, please see [Supported Export Tools and Integration Targets](./supported-export-tools.md).

---

## 5. In-depth Guide to Core Features

### 📊 Asset Dashboard & Statistics
- **[Settings Page Overview (Main Dashboard)](./options-overview.md)**: View account status, API Credential Library, today's usage, and to-do items all in one screen.
- **[Overview & Real-time Refresh](./auto-refresh.md)**: Centrally view balances, usage, and health status across multiple sites.
- **[Balance History](./balance-history.md)**: Visualize asset change trends with historical data.
- **[Usage Analytics](./usage-analytics.md)**: Multi-dimensional analysis of consumption, model distribution, and latency.

### 🔑 Key Management & Quick Integration
- **[Token Management](./key-management.md)**: Centrally manage site tokens, with support for one-click completion.
- **[API Credential Library](./api-credential-profiles.md)**: Save `Base URL + API Key` without needing an account, then copy, verify, and view models from it.
- **[Web API Sniffing](./web-ai-api-check.md)**: Quickly identify and test API configurations within a webpage.

### ⚡ Automation & Information Tracking
- **[Auto Check-in Flow](./auto-checkin.md)**: Schedule daily check-ins for detected, supported accounts, run them immediately, and review the latest results.
- **[Site Announcements](./site-announcements.md)**: Fetch announcements from saved sites in the background and centrally review maintenance, model changes, pricing updates, and other messages.
- **[Redemption Assistant](./redemption-assist.md)**: Automatically recognize redemption codes on webpages and claim them with one click.
- **[Bookmark Management](./bookmark-management.md)**: Centrally collect console links, documentation, recharge portals, and more.

### 🛡️ Stability & Security Protection
- **[Cloudflare Bypass Assistant](./cloudflare-helper.md)**: Helps a flow continue when webpage verification is required.
- **[WebDAV Sync & Encryption](./webdav-sync.md)**: Supports cross-device encrypted backups, ensuring data is never lost.

### 🔔 Notification Channels
- **[Task notifications](./task-notifications.md)**: Enable them in **`Settings → General → Notifications`** to receive background task result reminders through browser system notifications, Telegram Bot, Feishu Bot, DingTalk Bot, WeCom Bot, ntfy, or generic webhook delivery.

### 🛠️ Self-hosted Site Operation Tools
- **[Self-hosted Site Management](./self-hosted-site-management.md)**: Directly add, delete, modify, and query channels within the plugin.
- **[Model Sync & Redirection](./managed-site-model-sync.md)**: Batch sync upstream models and configure mapping logic.

---

## 6. Other Information

- [Frequently Asked Questions FAQ](./faq.md)
- [Changelog](./changelog.md)
- [Permissions Explanation](./permissions.md)
- [Data Import and Export](./data-management.md)
