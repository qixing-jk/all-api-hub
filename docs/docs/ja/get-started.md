# はじめに

わずか数分で、AIアセットのインテリジェント管理の旅を始めましょう。All API Hub は、残高の自動同期、毎日のチェックイン、および一般的なAIツールへのワンクリック統合を支援します。

## 1. プラグインのインストール

最適な体験（自動更新を含む）を得るために、**各ブラウザの公式ストアからのインストールを強くお勧めします**。

| チャネル | ダウンロードリンク | 現在のバージョン | ユーザー数 |
|---|---|---|---|
| Chrome ウェブストア | [Chrome ウェブストア](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo) | [![Chrome version](https://img.shields.io/chrome-web-store/v/lapnciffpekdengooeolaienkeoilfeo?label=Chrome&logo=googlechrome&style=flat)](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo) | [![Chrome Web Store Users](https://img.shields.io/chrome-web-store/users/lapnciffpekdengooeolaienkeoilfeo?label=Chrome%20Users)](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo) |
| Edge ウェブストア | [Edge ウェブストア](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) | [![Edge version](https://img.shields.io/badge/dynamic/json?label=Edge&prefix=v&query=%24.version&url=https%3A%2F%2Fmicrosoftedge.microsoft.com%2Faddons%2Fgetproductdetailsbycrxid%2Fpcokpjaffghgipcgjhapgdpeddlhblaa&logo=microsoftedge&style=flat)](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) | [![Edge Add-ons Users](https://img.shields.io/badge/dynamic/json?label=Edge%20Users&query=$.activeInstallCount&url=https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/pcokpjaffghgipcgjhapgdpeddlhblaa)](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) |
| Firefox ウェブストア | [Firefox ウェブストア](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24}) | [![Firefox version](https://img.shields.io/amo/v/%7Bbc73541a-133d-4b50-b261-36ea20df0d24%7D?label=Firefox&logo=firefoxbrowser&style=flat)](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24}) | [![Mozilla Add-on Users](https://img.shields.io/amo/users/%7Bbc73541a-133d-4b50-b261-36ea20df0d24%7D?label=Firefox%20Users)](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24}) |

<details>
<summary>📦 手動インストール、Safari、またはモバイルデバイスが必要ですか？（クリックして展開）</summary>

- **GitHub Stable**：ストア版または Chrome ウェブストア互換版をインストールできない場合、または公開済みの修正を一時的にインストールしたい場合は、[GitHub Releases](https://github.com/qixing-jk/all-api-hub/releases) から正式版をダウンロードできます。Chromium ユーザーは自己更新 `.crx` をインストールしてください。ストア版と同じように自動更新されます。解凍読み込みの `.zip` は自動更新されません。詳細は [インストール方法と更新について](./extension-update-install.md) を参照してください。
- **Nightly プレリリース**：新機能を早く試してテストに協力したいユーザー向けです。ストアの安定版より不安定な場合があります。Nightly も手動インストール経路です。Chromium ユーザーは[自己更新 `.crx`](./chromium-crx-self-update.md)で自動更新できます。
- **Safari (Mac)**：Xcode を介してインストールする必要があります。詳細は [Safari インストールガイド](./safari-install.md) を参照してください。
- **QQ / 360 / Brave / Vivaldi / Opera など**：Chromium 系ブラウザでもインストール経路は異なります。Brave、Vivaldi、Opera は通常まず Chrome ウェブストアを試せます。ストア経路を使えない場合は手動読み込みを使ってください。詳細は [その他のブラウザへのインストールガイド](./other-browser-install.md) を参照してください。
- **モバイルデバイス**：Edge モバイル版、Firefox Android、Kiwi などに対応しています。詳細は [モバイル FAQ](./faq.md#mobile-browser-support) を参照してください。

</details>

<a id="add-site"></a>
## 2. 最初のアカウントを追加する

これは、プラグインを使用する上で最も重要なステップです。**「自動認識」機能の使用を強くお勧めします**。これは、QR コードでログインするのと同じくらい簡単です。

### 2.1 自動認識（推奨）

::: tip ステップ 1
まず、ブラウザで AI 中継ステーションのウェブサイトを開き、ログインしてください。
:::

1. ブラウザの右上にあるプラグインアイコンをクリックして、メインページを開きます。
2. **`アカウントを追加`** をクリックします。
3. 表示されるダイアログボックスに、サイトの URL を入力します。
4. **`自動認識`** をクリックします。
5. 情報に誤りがないことを確認したら、**`追加を確定`** をクリックします。

::: tip アカウントをまだ持っていませんか？
安定していて効率的かつ互換性の高い AI プロキシサービスをお探しなら、次のパートナーをお試しください。

- [APINEBULA](https://apinebula.cc/ref/97b659cbbcbd035f)：1 つの API で Claude、GPT、Gemini などを利用できます。料金は通常価格の 6% からで、6.3 Astra は期間限定で通常価格の 4.7% です。このリンクから登録し、チャージ時に `AIHUB` を入力すると 10% オフになります。
- [PackyCode](https://www.packyapi.ai/register?aff=all-api-hub)：チャージ時に `all-api-hub` クーポンコードを入力すると 10% オフになります。[設定ガイド](./sponsor-guides/packycode.md)
- [Modelflare](https://modelflare.dev/sign-up?utm_source=github&utm_campaign=apihub)：GPT、Claude、Gemini、Grok、画像・動画生成など 80 種類以上のモデルを低コストで利用できます。専用リンクからの登録で US$0.25 分のクレジットがもらえます。
- [APIONE](https://apione.ai/?source=all-api-hub)：モデルのすり替えゼロ、プロンプト注入ゼロを掲げ、Claude、GPT、Gemini に対応。Claude Code や Codex でも利用できます。代理店向けの特別料金や大口割引があります。
- [Suixiang AI Relay](https://sui-xiang.com/)：Claude、Codex、Gemini などの API 中継サービスを提供し、従量課金、毎日のチェックインによるテストクレジット、複数回線冗長、自動フェイルオーバーに対応します。[設定ガイド](./service-guides/suixiang.md)
- [88API Token集約プラットフォーム](https://88api.net/sign-up?aff=XcTj)：香港企業が運営するマルチモデル API プラットフォーム。統一 API でテキスト・画像・音声・動画モデルに接続し、CC Switch での Provider 追加・切り替え、主要な国際決済、請求書発行に対応します。専用リンクから登録すると特典クレジットを受け取れます。
- [noonoo.ai](https://noonoo.ai/login?aff=Y3u6)：開発者と企業向けのワンストップ AI API プラットフォーム。Claude、GPT、Gemini などを提供し、OpenAI と Anthropic の API に対応。複数の Claude モデルは公式定価の約 7.5% から、一部の GPT モデルの入力または出力単価は公式定価の約 7% から利用できます。
- [KejiCode](https://kejicode.com/register?aff=ALLAPIHUB26)：GPT と Claude はそれぞれ 0.12 倍から、独自の GPT「破甲」専用回線は 0.35 倍。Kimi・DeepSeek・GLM の特別料金は最安 0.15 倍で、ネイティブ 4K 画像生成は 1 枚 0.03 元です。Alipay・WeChat Pay に対応し、請求書も発行できます。
- [Dola Seed on BytePlus ModelArk](https://www.byteplus.com/en/product/modelark?utm_campaign=hw&utm_content=all-api-hub&utm_medium=devrel_tool_web&utm_source=OWO&utm_term=all-api-hub)：BytePlus ModelArk から登録すると、各モデルにつき 500,000 トークン分の無料推論枠を受け取れます。
:::

> **Cloudflare 認証ヘルパーのヒント**：サイトに Cloudflare 認証（5 秒ルール）がある場合、プラグインは自動的にヘルパーウィンドウを表示します。認証が完了すると、自動的に認識を続行します。

<a id="manual-addition"></a>
### 2.2 手動追加（代替）

自動認識に失敗した場合は、**「手動追加」**をクリックし、サイト種別を選択してアカウント情報を入力します。必要な項目、Access Token の確認場所、注意事項については、[アカウントの手動追加ガイド](./add-account.md#manual-addition)を参照してください。

---

## 3. サポートされているサイトタイプ

どのアーキテクチャを使っていても、高い確率で対応しています：
- **アカウントサイト互換アーキテクチャ**：New API, Sub2API, One API, one-hub, Veloera, DoneHub など。
- **特色あるアカウントプラットフォームと互換実装**：[OpenRouter](https://openrouter.ai/)、[AnyRouter](https://anyrouter.top/register?aff=tDKX)、[AgentRouter](https://agentrouter.org/register?aff=TUX6)、[AIHubMix](https://aihubmix.com/?aff=W3DN)、Super-API、v-api、Neo-API など。
- **セルフホスト型管理バックエンド**：OmniRoute, CLIProxyAPI, New API, Magpie, Sub2API, gpt-load, AxonHub, Claude Code Hub, [Octopus](https://github.com/bestruirui/octopus), Veloera, DoneHub など。チャネルの移行やモデル同期に対応しているかどうかは、ゲートウェイによって異なります。

::: tip 互換性に関するヒント
アカウントサイト互換アーキテクチャで構築された中継サイトは、通常アカウントとして追加できます。AxonHub、Octopus、Claude Code Hub などは主にセルフホスト型管理バックエンドとして利用します。完全な互換性リストについては、[サポートされているサイトとシステムタイプ](./supported-sites.md) を参照してください。
:::

<a id="quick-export-sites"></a>
## 4. クイックエクスポートと統合

アカウントを追加した後、これらの設定をワンクリックで他の AI ツールに「プッシュ」でき、手動でのコピー＆ペーストは不要になります。

1. **`キー管理`** ページに移動します。
2. エクスポートしたいキーを見つけます。設定済みのセルフホスト型サイトへインポートする場合は、操作エリアにあるそのサイトのアイコンを直接クリックします。その他のツールへは **`エクスポート`** をクリックし、**チャットクライアント**、**コーディングエージェント**、**ゲートウェイとルーティングツール**のいずれかから対象を選択します。
3. ダイアログの案内に従って、アプリの起動、設定のコピーまたはダウンロード、管理 API 経由のインポートを完了します。

> 完全なリストについては、[サポートされているエクスポートツールと統合ターゲット](./supported-export-tools.md) を参照してください。

---

## 5. コア機能の詳細ガイド

### 📊 アセットダッシュボードと統計
- **[設定ページ概要（メインダッシュボード）](./options-overview.md)**：アカウントステータス、認証情報庫、本日の使用量、およびタスクを一画面で確認。
- **[アセット概要とリアルタイム更新](./auto-refresh.md)**：複数サイトの残高、使用量、健全状態を一元管理。
- **[残高履歴](./balance-history.md)**：資産の変動トレンドを直感的に表示。
- **[使用量統計分析](./usage-analytics.md)**：消費量、モデル分布、遅延を多角的に分析。

### 🔑 キー管理とクイック統合
- **[トークン管理](./key-management.md)**：サイトのトークンを一元管理し、ワンクリックで補完可能。
- **[API 認証情報庫](./api-credential-profiles.md)**：アカウントなしで `Base URL + API Key` を保存し、コピー、検証、モデル確認に使えます。
- **[Web API スニッフィング](./web-ai-api-check.md)**：Web ページ内で API 設定を迅速に識別・テスト。

### ⚡ 自動化と情報追跡
- **[自動チェックインフロー](./auto-checkin.md)**：認識済みで対応しているアカウントに毎日のチェックインを設定し、すぐに実行したり最新結果を確認したりできます。
- **[サイト公告](./site-announcements.md)**：保存済みサイトの公告をバックグラウンドで取得し、メンテナンス、モデル変更、価格調整などの情報をまとめて確認。
- **[引き換えアシスタント](./redemption-assist.md)**：Web ページ上の引き換えコードを自動認識し、ワンクリックで取得。
- **[ブックマーク整理](./bookmark-management.md)**：コンソール、ドキュメント、チャージ入口を一元管理。

### 🛡️ 安定性とセキュリティ保護
- **[Cloudflare 認証ヘルパー](./cloudflare-helper.md)**：Web ページでの認証が必要な場合に、処理の続行を支援します。
- **[WebDAV 同期と暗号化](./webdav-sync.md)**：クロスデバイスでの暗号化バックアップをサポートし、データを失わないようにします。

### 🔔 通知チャネル
- **[タスク通知](./task-notifications.md)**：**`設定 → 一般 → 通知`** で有効化し、ブラウザシステム通知、Telegram Bot、Feishu Bot、DingTalk Bot、WeCom Bot、ntfy、汎用 Webhook でバックグラウンドタスクの結果通知を受け取れます。

### 🛠️ セルフホスト型サイト運用ツール
- **[セルフホスト型サイト管理](./self-hosted-site-management.md)**：プラグイン内で直接チャネルの追加、削除、変更、クエリを実行。
- **[モデル同期とリダイレクト](./managed-site-model-sync.md)**：アップストリームモデルを一括同期し、マッピングロジックを設定。

---

## 6. その他の説明

- [よくある質問 FAQ](./faq.md)
- [更新ログ](./changelog.md)
- [権限説明](./permissions.md)
- [データ管理](./data-management.md)
