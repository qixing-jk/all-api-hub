<h4 align="center">
<a href="./README_CN.md">简体中文</a> | <a href="./README.md">English</a> | 日本語
</h4>

<div align="center">

# All API Hub - あなたの万能 AI 資産マネージャー

**New API 互換の中継サイトアカウントを一元管理：残高、使用量、モデル価格、自動チェックイン、API 認証情報、ページ内テスト、チャネル/モデル同期とリダイレクトに対応**

<a href="https://trendshift.io/repositories/15744">
  <img src="https://trendshift.io/api/badge/repositories/15744" alt="qixing-jk/all-api-hub | Trendshift" width="250" height="55">
</a>

<p align="center">
<a href="https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo">
  <img alt="Chrome Web Store" src="https://img.shields.io/chrome-web-store/v/lapnciffpekdengooeolaienkeoilfeo?label=Chrome&logo=googlechrome&style=flat">
</a>
<a href="https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa">
  <img alt="Microsoft Edge" src="https://img.shields.io/badge/dynamic/json?label=Edge&prefix=v&query=%24.version&url=https%3A%2F%2Fmicrosoftedge.microsoft.com%2Faddons%2Fgetproductdetailsbycrxid%2Fpcokpjaffghgipcgjhapgdpeddlhblaa&logo=microsoftedge&style=flat">
</a>
<a href="https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24}">
  <img alt="Firefox Add-on" src="https://img.shields.io/amo/v/{bc73541a-133d-4b50-b261-36ea20df0d24}?label=Firefox&logo=firefoxbrowser&style=flat">
</a>
</p>

**[⚡ クイックスタート](https://all-api-hub.qixing1217.top/ja/get-started.html) | [🌐 対応サイト](https://all-api-hub.qixing1217.top/ja/supported-sites.html) | [🔌 連携ツール](https://all-api-hub.qixing1217.top/ja/supported-export-tools.html) | [📜 更新履歴](https://all-api-hub.qixing1217.top/ja/changelog.html)**

<p align="center">
  <a href="https://linux.do/t/topic/2395800">
    <img alt="Linux.do discussion thread" src="https://img.shields.io/badge/Discussion-Linux.do-faa511?logo=linux&logoColor=white" />
  </a>
  <a href="./resources/wechat_group.png">
    <img alt="WeChat Chinese group" src="https://img.shields.io/badge/WeChat-Chinese%20Group-green?logo=wechat&logoColor=white" />
  </a>
  <a href="https://qm.qq.com/q/ebSCy31Phe">
    <img alt="QQ Chinese group" src="https://img.shields.io/badge/QQ-Chinese%20Group-12B7F5?logo=qq&logoColor=white" />
  </a>
  <a href="https://discord.gg/RmFXZ577ZQ">
    <img alt="Discord multilingual community" src="https://img.shields.io/badge/Discord-Multilingual%20Community-5865F2?logo=discord&logoColor=white">
  </a>
  <a href="https://t.me/qixing_chat">
    <img alt="Telegram multilingual group" src="https://img.shields.io/badge/Telegram-Multilingual%20Group-blue?logo=telegram&logoColor=white">
  </a>
</p>

</div>

<a id="introduction"></a>

## ❓ All API Hub が必要な理由

**簡単に言うと**、AI 中継サイトは AI クレジットのマーケットのようなもので、ChatGPT、Claude、GPT Image などのモデルを低コスト、場合によっては無料で使えるようにします。

ただし、複数のアカウントを持つと管理はすぐに面倒になります。

- 📂 **資産が分散する**：残高と使用量をサイトごとに確認する必要があります。
- 💲 **価格が分かりにくい**：課金倍率がサイトごとに異なり、どこが得か判断しづらくなります。
- ✅ **毎日の特典を逃しやすい**：手動チェックインは忘れがちです。
- 🔌 **設定が手間**：API 情報を cc-switch や Cherry Studio などのツールへ何度もコピーする必要があります。

**All API Hub は、あなたの AI 資産マネージャーです**。サイト URL を追加すれば、残りの管理は拡張機能が引き受けます。

<a id="features"></a>

## ✨ All API Hub でできること

### 📊 AI 資産をまとめて把握

- **中継サイトアカウントの統合管理**：サイトごとにログインしなくても、残高、使用量、アカウントの状態を一覧で確認できます。
- **API 認証情報ライブラリ**：サイトのアカウントがなくても、ベース URL と API キーだけで残高やモデルの確認、接続テスト、設定のエクスポートができます。Coding Plan の残り利用枠とリセット時刻も確認できます。
- **利用量と傾向の統計**：残高の推移を確認し、アカウント、モデル、キー別に料金とトークン使用量を分析できます。費用がかさむモデルや応答の遅いリクエストが多いモデルもわかります。

### 💰 料金比較と自動チェックイン

- **サイト間モデル価格比較**：同じモデルの料金を共通の通貨でサイトごとに比較し、用途に合わせて費用を見積もり、お得な利用先を探せます。
- **複数サイトの自動チェックイン**：ワンクリックまたは定期実行で複数サイトのデイリー報酬を受け取り、結果や対応が必要なアカウントをまとめて確認できます。

### 🚀 Web からのクイック取り込みとクライアント連携

- **API キーの一元管理**：複数サイトの API キーを一か所で検索、作成、編集できます。複数のアカウントを一括でチェックし、利用可能なキーがないグループを見つけて、対応サイトではキーを自動作成できます。
- **Web ページからのクイック取り込み**：Web ページから Base URL と API Key を検出し、その場でテストして認証情報ライブラリへ保存できます。
- **クライアントへのワンクリックエクスポート**：CC Switch、Cherry Studio、Claude Code Router などの[対応ツール](https://all-api-hub.qixing1217.top/ja/supported-export-tools.html)に API 設定をエクスポートでき、URL やキーを入力し直す手間が省けます。

### 🧪 API 検証とトラブルシューティング

- **API の利用可否チェック**：API への接続とキーの有効性をワンクリックで確認できます。複数のモデルを一括でテストし、利用できるモデルに絞り込めます。
- **モデルの能力評価**：ツール呼び出し、ウェブ検索、構造化出力、画像・動画生成を実際に試せます。コンテキスト容量の測定、長文からの情報検索テスト、モデルの真正性チェックにも対応しています。
- **CLI 互換性テスト**：Claude Code、Codex CLI、Gemini CLI のリクエストをシミュレートし、クライアントの設定前に API の互換性を確認できます。

### 🔔 お知らせとタスク結果通知

- **お知らせを一か所で確認**：各サイトのメンテナンス予定、モデルの変更、料金改定をまとめて確認できます。新しいお知らせが届いたときに通知を受け取れます。
- **タスク結果通知**：自動チェックインや WebDAV 同期、モデル同期などの実行結果を通知で受け取り、失敗にすぐ対応できます。

### 🛠️ セルフホスト AI ゲートウェイ管理

- **主要 AI ゲートウェイを一元管理**：個別の管理画面を開かずに、OmniRoute、CLIProxyAPI、New API、Magpie などのチャネルやプロバイダーを拡張機能から直接管理できます。
- **チャネルの作成と移行**：API キーや認証情報を一括で取り込み、1 つの API エンドポイントから複数サイトのモデルを呼び出せます。移行に対応したゲートウェイ間で既存のチャネルを移せます。
- **[モデル同期とリダイレクト](https://all-api-hub.qixing1217.top/ja/managed-site-model-sync.html)**：対応するゲートウェイでは、上流のモデル一覧を手動または定期的に同期できます。チャネルごとにモデル名の対応を設定すれば、切り替え後もクライアントでは同じモデル名を使えます。

### 🔐 データ保護とクラウド同期

- **ローカル優先**：API キー、アカウント、設定は既定でブラウザー内に保存されます。
- **クラウドバックアップと自動同期**：WebDAV または GitHub Secret Gist を使ってアカウントと設定を暗号化してバックアップし、複数の端末間で定期的に同期できます。新しい端末でもバックアップから復元できます。

<a id="installation"></a>

## 🚀 クイックインストール

> [!IMPORTANT]
> **ほとんどのユーザーにはストア版を推奨します。** インストールが簡単で、自動更新にも対応しています。

| チャネル            | インストールリンク                                                                                  | 現在のバージョン                                                                                                                                                                                                                                                                                                                          | ユーザー数                                                                                                                                                                                                                                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chrome ウェブストア | [Chrome ウェブストア](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo)    | [![Chrome version](https://img.shields.io/chrome-web-store/v/lapnciffpekdengooeolaienkeoilfeo?label=Chrome&logo=googlechrome&style=flat)](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo)                                                                                                                      | [ストアで確認](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo)                                                                                                                                                                                                                           |
| Edge アドオン       | [Edge アドオン](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) | [![Edge version](https://img.shields.io/badge/dynamic/json?label=Edge&prefix=v&query=%24.version&url=https%3A%2F%2Fmicrosoftedge.microsoft.com%2Faddons%2Fgetproductdetailsbycrxid%2Fpcokpjaffghgipcgjhapgdpeddlhblaa&logo=microsoftedge&style=flat)](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) | [![Edge Add-ons Users](https://img.shields.io/badge/dynamic/json?label=Edge%20Users&query=$.activeInstallCount&url=https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/pcokpjaffghgipcgjhapgdpeddlhblaa)](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) |
| Firefox Add-ons     | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24})  | [![Firefox version](https://img.shields.io/amo/v/%7Bbc73541a-133d-4b50-b261-36ea20df0d24%7D?label=Firefox&logo=firefoxbrowser&style=flat)](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24})                                                                                                               | [![Mozilla Add-on Users](https://img.shields.io/amo/users/%7Bbc73541a-133d-4b50-b261-36ea20df0d24%7D?label=Firefox%20Users)](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24})                                                                                                 |

<details>
<summary>📦 手動インストールや Nightly ビルドが必要ですか？（クリックして展開）</summary>

| チャネル            | ダウンロードリンク                                                                      | 向いている用途                                                                       |
| ------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| GitHub Stable       | [Stable をダウンロード](https://github.com/qixing-jk/all-api-hub/releases/latest)       | ストア版をインストールできない場合、または公開済み修正を一時的に手動導入したい場合   |
| Nightly pre-release | [Nightly をダウンロード](https://github.com/qixing-jk/all-api-hub/releases/tag/nightly) | 新機能を早めに試し、テストに協力したい場合。ストア安定版より不安定な可能性があります |

GitHub Stable と Nightly は手動インストール用チャネルです。GitHub からインストールする必要がある場合、Chromium ユーザーには `all-api-hub-chrome.crx`（Nightly は `all-api-hub-nightly-chrome.crx`）を推奨します。ストア版と同じように自動更新されます。詳しくは [インストールと更新ガイド](https://all-api-hub.qixing1217.top/ja/extension-update-install.html) と [Chromium CRX 自己更新インストール](https://all-api-hub.qixing1217.top/ja/chromium-crx-self-update.html) を参照してください。

**その他の環境：**

- **モバイルブラウザ**：Edge モバイル版、Firefox for Android、Kiwi などに対応しています。詳しくは [モバイルブラウザガイド](https://all-api-hub.qixing1217.top/ja/faq.html#mobile-browser-support) を参照してください。
- **QQ Browser / 360 Browser など**：[手動読み込みガイド](https://all-api-hub.qixing1217.top/ja/other-browser-install.html) を参照してください。
- **Safari (Mac)**：Xcode でのビルドが必要です。[Safari インストールガイド](https://all-api-hub.qixing1217.top/ja/safari-install.html) を参照してください。

</details>

<a id="sponsors"></a>

## ❤️ スポンサー

スポンサーの皆様による本プロジェクトへのご支援は、長期的な機能開発とメンテナンスを支えています。また、All API Hub を利用し、フィードバック、テスト、共有、改善に協力してくださるすべてのユーザー、コントリビューター、コミュニティの皆様にも感謝します。

> [ここに掲載したい場合はこちら](mailto:street-anime-olive@duck.com)

<div>
  <a href="https://apinebula.cc/ref/97b659cbbcbd035f">
    <img src="resources/partners/apinebula.png" alt="APINEBULA" width="128" align="left" hspace="10" vspace="4">
  </a>
  <p>
    APINEBULA は、银河录像局が運営する企業向け AI プラットフォームです。1 つの API で Claude、GPT、Gemini などを利用でき、多数の同時リクエスト、正式な契約、法人名義の振り込み、請求書の発行に対応しています。モデル料金は通常価格の 6% からで、6.3 Astra は期間限定で通常価格の 4.7% です。<a href="https://apinebula.cc/ref/97b659cbbcbd035f">こちらから登録</a>し、チャージ時にクーポンコード <code>AIHUB</code> を入力すると 10% オフになります。
  </p>
</div>

<hr>

<div>
  <a href="https://www.packyapi.ai/register?aff=all-api-hub">
    <img src="resources/partners/packycode.png" alt="PackyCode" width="128" align="left" hspace="10" vspace="4">
  </a>
  <p>
    PackyCode は、Claude Code、Codex、Gemini などの中継サービスを提供する、信頼性と効率性に優れた API 中継サービスプロバイダーです。
    All API Hub ユーザー向けの特別割引として、<a href="https://www.packyapi.ai/register?aff=all-api-hub">こちらのリンク</a> から登録し、初回チャージ時にプロモコード "all-api-hub" を入力すると 10% オフになります（<a href="https://all-api-hub.qixing1217.top/ja/sponsor-guides/packycode.html">設定ガイド</a>）。
  </p>
</div>

<hr>

<div>
  <a href="https://cn.sidrune.ai/register?source=allapihub&campaign=allapihub_2612_sponsor">
    <img src="resources/partners/sidrune-ai.png" alt="Sidrune AI" width="64" height="64" align="left" hspace="10" vspace="4">
  </a>
  <p>
    <a href="https://cn.sidrune.ai/register?source=allapihub&campaign=allapihub_2612_sponsor">Sidrune AI</a> は香港の資産運用会社が立ち上げたサービスです。世界 100 社以上の企業が利用し、登録者は 8 万人を超え、月間処理量は 5 兆トークンを超えます。リバースエンジニアリングを活用した GPT と Claude のアカウントプールを自社で運営。企業顧客向け GPT は割引後 0.0865 倍から、CC Max は 0.865 倍から利用でき、登録で 3 ドル分のクレジットがもらえます。
  </p>
</div>

<hr>

<div>
  <a href="https://modelflare.dev/sign-up?utm_source=github&utm_campaign=apihub">
    <img src="resources/partners/modelflare.png" alt="Modelflare" width="128" align="left" hspace="10" vspace="4">
  </a>
  <p>
    米国の Havenbyte LLC が運営する <a href="https://modelflare.dev/sign-up?utm_source=github&utm_campaign=apihub">Modelflare</a> では、GPT、Claude、Gemini、Grok、画像・動画生成など 80 種類以上のモデルを、本来の性能のまま安定して低コストで利用できます。一部の OpenAI グループではキャッシュヒット率に応じた補償もあります。1 回のチャージで US$20 を入金すると GPT を通常料金の 0.015 倍で、US$50 を入金すると Claude を 0.1 倍で利用できる特別グループが解放されます。専用リンクからの登録で US$0.25 分のクレジットがもらえます。中国本土を含む世界各地で業務提携や法人向けのご相談を受け付けています。
  </p>
</div>

<hr>

<div>
  <a href="https://apione.ai/?source=all-api-hub">
    <img src="resources/partners/apione.png" alt="APIONE" width="128" align="left" hspace="10" vspace="4">
  </a>
  <p>
    本プロジェクトをご支援いただいた <a href="https://apione.ai/?source=all-api-hub">APIONE</a> に感謝します！モデルのすり替えやプロンプトインジェクション、上流サービスの不安定さにお悩みですか？APIONE はモデルのすり替えゼロ、プロンプト注入ゼロを掲げ、Claude、GPT、Gemini などの主要モデルに対応。Claude Code や Codex などの AI コーディングツールでも利用できます。API 中継サービスの運営者も個人の方も歓迎します。代理店向けの特別料金や大口割引もご用意しています。
  </p>
</div>

<hr>

<div>
  <a href="https://sui-xiang.com/">
    <img src="resources/partners/suixiang.jpg" alt="Suixiang AI Relay" width="128" align="left" hspace="10" vspace="4">
  </a>
  <p>
    Suixiang AI Relay は、Claude、Codex、Gemini などの中継サービスを提供する、信頼性と効率性に優れた API 中継サービスプロバイダーです。プライバシー、透明性、迅速なサポートを重視し、データ転売やモデル品質の水増しを行いません。新規アカウントは毎日のチェックインで ¥0.5 のテストクレジットを受け取れ、1:1 チャージ、従量課金、複数回線冗長、リージョン間 DR、自動フェイルオーバー、長時間 SSE 接続の維持、99.9% の可用性に対応します。詳しくは <a href="https://sui-xiang.com/">こちらのリンク</a> をご覧ください（<a href="https://all-api-hub.qixing1217.top/ja/service-guides/suixiang.html">設定ガイド</a>）。
  </p>
</div>

<hr>

<div>
  <a href="https://noonoo.ai/login?aff=Y3u6">
    <img src="resources/partners/noonoo-ai.jpg" alt="noonoo.ai" width="128" align="left" hspace="10" vspace="4">
  </a>
  <p>
    noonoo.ai は開発者と企業向けのワンストップ AI API サービスプラットフォームです。Claude、GPT、Gemini などの主要モデルを提供し、OpenAI と Anthropic の API プロトコルに対応しています。低価格、安定性、導入のしやすさを重視し、複数の Claude モデルは公式定価の約 7.5% から、一部の GPT モデルの入力または出力単価は公式定価の約 7% から利用できます。API 利用コストを抑え、AI コーディング、AI アプリ、自動化ワークフローに安定した信頼性の高いモデルサービスを提供します。詳しくは <a href="https://noonoo.ai/login?aff=Y3u6">noonoo.ai</a> をご覧ください。
  </p>
</div>

<hr>

<div>
  <a href="https://kejicode.com/register?aff=ALLAPIHUB26">
    <img src="resources/partners/kejicode.png" alt="KejiCode" width="64" align="left" hspace="10" vspace="4">
  </a>
  <p>
    <a href="https://kejicode.com/register?aff=ALLAPIHUB26">KejiCode</a> — モデルの品質を維持し、料金倍率を明示。チャージ比率は 1:1 です。GPT は特価 0.12 倍、標準 0.22 倍、高速フラッグシップ 0.32 倍、独自の「破甲」専用回線 0.35 倍、Ultrafst「破甲」0.50 倍。Claude は特価 0.12 倍から、kiro 企業版は 0.60 倍、フル性能の ccmax は 1.50 倍です。Kimi と DeepSeek はそれぞれ 0.28 倍から、公式 API 経由の K3.2 Flash は 0.60 倍、GLM は特価 0.15 倍、Gemini Ultra は 0.80 倍。ネイティブ 4K 画像生成は 1 枚 0.03 元です。Alipay・WeChat Pay に対応し、請求書も発行できます。
  </p>
</div>

<hr>

<div>
  <p>
    <a href="https://www.byteplus.com/en/product/modelark?utm_campaign=hw&utm_content=all-api-hub&utm_medium=devrel_tool_web&utm_source=OWO&utm_term=all-api-hub">
      <img src="resources/partners/volcengine_en.jpg" alt="Dola Seed on BytePlus ModelArk" width="100%">
    </a>
  </p>
  <p>
    Dola Seed 2.0 は ByteDance がグローバル市場向けに独自開発したフルモーダル汎用大規模モデルです。統一されたマルチモーダルアーキテクチャを基盤に、テキスト、画像、音声、動画の理解と生成を横断的にサポートします。エージェント協調をネイティブに実現し、推論、長時間タスク実行、ツール連携、コーディング能力に優れています。スマートコックピット、パーソナルアシスタント、教育、カスタマーサポート、マーケティング、小売など幅広いシナリオに適用できます。マルチモーダル認識、エンドツーエンドの複雑タスク実行、安定した対話、データセキュリティに強みがあり、ModelArk プラットフォームからすぐにアクセス、デプロイできます。<a href="https://www.byteplus.com/en/product/modelark?utm_campaign=hw&utm_content=all-api-hub&utm_medium=devrel_tool_web&utm_source=OWO&utm_term=all-api-hub">こちらのリンク</a>から登録すると、各モデルにつき 500,000 トークン分の無料推論枠を受け取れます。<a href="https://dis.chatdesks.cn/chatdesk/hsyqallapihub.html"> >>中国大陆地区的开发者请点击这里</a>
  </p>
</div>

<hr>

> [!NOTE]
> 以前 [One API Hub](https://github.com/fxaxg/one-api-hub) を使っていた場合でも、All API Hub は大幅なリファクタリング後もデータ互換性を維持しているため、既存データをワンクリックでインポートできます。

<a id="quick-start"></a>

## 🧑‍🚀 30 秒クイックスタート

1. **拡張機能をインストール**：上記のストアリンクからインストールします。
2. **サイトにログイン**：普段使っている AI 中継サイトをブラウザで開いてログインします。
3. **自動検出を実行**：拡張機能アイコン -> `Add Account` -> サイト URL を入力 -> `Auto Detect` をクリックします。
4. **使い始める**：残高を確認し、自動チェックインを設定するか、アカウントを AI クライアントへエクスポートします。

👉 **[図解付きの詳しい初心者ガイドを見る](https://all-api-hub.qixing1217.top/ja/get-started.html)**

<a id="introduction-tech"></a>

### 🧩 高い互換性

どのアーキテクチャを使っていても、高い確率で対応しています。

- **アカウントサイト互換アーキテクチャ**：[New API](https://github.com/QuantumNous/new-api)、[Sub2API](https://github.com/Wei-Shaw/sub2api)（AI-ROUTER を含む）、[One API](https://github.com/songquanpeng/one-api)、[one-hub](https://github.com/MartialBE/one-hub)、[Veloera](https://github.com/Veloera/Veloera)、[VoAPI / VoAPI v2](https://github.com/VoAPI/VoAPI)、[DoneHub](https://github.com/deanxv/done-hub)、[Shell API](https://github.com/akl7777777/shell-api)、[Super-API](https://github.com/SuperAI-Api/Super-API)、[PM-Plan](https://github.com/gh7mk2l2/pm-plan)、API易、ModelFlare、v-api、Qulink、Weiwan（Mujian、Manliao）、Luna AI、および Neo-API、RIX_API などの派生版。
- **特色あるアカウントプラットフォームと中継サービス**：[OpenRouter](https://openrouter.ai)、Kimi オープンプラットフォーム（[中国版](https://platform.kimi.com/) / [国際版](https://platform.kimi.ai/)）、[AnyRouter](https://anyrouter.top/register?aff=tDKX)、[AgentRouter](https://agentrouter.org/register?aff=TUX6)、[AIHubMix](https://aihubmix.com/?aff=W3DN)、老张 API、Dahl、FoxCode、肖恩 AI、Cubence、RightCode、Grsai、FreeModel、SharedChat、WONG公益站、Krill AI、EMRank、RelayFor、Daya API、PM-API、[Requesty](https://app.requesty.ai)、[Vercel AI Gateway](https://vercel.com/ai-gateway)、Novita AI、AI/ML API、NanoGPT、BananaRouter、TeamoRouter、Refable AI、MidCode、Router Park、[GPT-GOD](https://gptgod.online)、[NofxOne](https://nofxone.com)、[WorkBuddy](https://www.workbuddy.cn)、[APIONE](https://apione.ai)、[TrustedRouter](https://trustedrouter.com) など
- **セルフホスト型管理バックエンドと AI ゲートウェイ**：[OmniRoute](https://github.com/cheaper-inference/OmniRoute)、[CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI)、[New API](https://github.com/QuantumNous/new-api)、[Magpie](https://github.com/yetone/magpie)、[Sub2API](https://github.com/Wei-Shaw/sub2api)、[gpt-load](https://github.com/tbphp/gpt-load)、[AxonHub](https://github.com/looplj/axonhub)、[Claude Code Hub](https://github.com/ding113/claude-code-hub)、[Octopus](https://github.com/bestruirui/octopus)、[Veloera](https://github.com/Veloera/Veloera)、[DoneHub](https://github.com/deanxv/done-hub) など。チャネルやプロバイダーの管理に利用でき、対応サイトでは移行とモデル同期も行えます
  - Magpie、New API、Octopus、gpt-load、AxonHub の通常 API キーチャネル、CLIProxyAPI の OpenAI 互換リソースでは、同じサイトのキーをまとめてインポートできます。キーの振り分けは対象ゲートウェイが行います。 Magpie では同じアドレスとプロトコルの既存チャネルに未登録のキーを追加でき、既存の設定とモデル設定を保持します。
- **クライアントおよび開発ツールへのエクスポート**：CC Switch、Cherry Studio、Claude Code Router、Kilo Code、Roo Code、Kelivo、AI Toolbox、Cursor++ など、詳細は [サポートされているエクスポートツールリスト](https://all-api-hub.qixing1217.top/ja/supported-export-tools.html)
- **完全な一覧**：👉 [対応サイト](https://all-api-hub.qixing1217.top/ja/supported-sites.html) と [サポートされているエクスポートツールリスト](https://all-api-hub.qixing1217.top/ja/supported-export-tools.html)

<a id="ui-preview"></a>

## 🖼️ UI プレビュー

<div align="center">
  <img src="docs/docs/static/image/ja/options-overview.png" alt="options-overview" style="width:100%; height:auto;"/>
  <p><em>ダッシュボードでアカウントと認証情報、使用量の推移、要対応事項、自動タスクの実行状況を一覧表示</em></p>
</div>

### アカウントと API キー

<table>
  <tr>
    <td align="center" colspan="2" width="100%">
      <img src="docs/docs/static/image/ja/account-manage.png" alt="account-manage" style="width:100%; height:auto;"/>
      <div><b>複数アカウント・資産管理</b><br/>各中継サイトの残高追跡、為替換算、タグ絞り込み</div>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/ja/api-key-list.png" alt="api-key-list" style="width:100%; height:auto;"/>
      <div><b>API キー統合管理とエクスポート</b><br/>クォータ照会、ワンクリックコピー、クライアント設定出力</div>
    </td>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/ja/api-credential-profile-list.png" alt="api-credential-profile-list" style="width:100%; height:auto;"/>
      <div><b>API 認証情報プロファイル</b><br/>アカウント不要の Key 管理、CLI 互換性検証、クイック利用</div>
    </td>
  </tr>
</table>

### モデル選択と API 検証

<table>
  <tr>
    <td align="center" colspan="2" width="100%">
      <img src="docs/docs/static/image/ja/model-list.png" alt="model-list" style="width:100%; height:auto;"/>
      <div><b>モデル一覧と価格比較</b><br/>同じモデルのサイト別料金を使用シーンに応じて換算し、最安値を表示</div>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/ja/web-ai-api-check-trigger.png" alt="web-ai-api-check-trigger" style="width:100%; height:auto;"/>
      <div><b>Webページ内のクイック API テスト</b><br/>ページ上の API URL とキーをコピーし、検出後に「開く」を押してテスト</div>
    </td>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/ja/web-ai-api-check-results.png" alt="web-ai-api-check-results" style="width:100%; height:auto;"/>
      <div><b>Web ページ内で API をテスト</b><br/>モデル一覧、テキスト生成、ツール呼び出し、構造化出力、描画などを確認</div>
    </td>
  </tr>
</table>

### チェックイン・残高・使用量

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/ja/auto-check-in.png" alt="auto-check-in" style="width:100%; height:auto;"/>
      <div><b>自動デイリーチェックイン</b><br/>複数アカウントの定期実行、自動リトライ、獲得履歴確認</div>
    </td>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/ja/balance-history.png" alt="balance-history" style="width:100%; height:auto;"/>
      <div><b>残高推移と収支トレンド</b><br/>アカウント別の残高推移、期間中の支出、残高の内訳</div>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/ja/account-model-usage-overview.png" alt="account-model-usage-overview" style="width:100%; height:auto;"/>
      <div><b>多次元使用量分析</b><br/>Token 消費内訳、アカウント別シェア、コスト推計</div>
    </td>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/ja/account-model-latency-overview.png" alt="account-model-latency-overview" style="width:100%; height:auto;"/>
      <div><b>応答時間と遅いリクエスト</b><br/>応答時間の分布、遅いリクエストの割合、モデル別の順位を確認</div>
    </td>
  </tr>
</table>

### セルフホストゲートウェイとモデル同期

<div align="center">
      <img src="docs/docs/static/image/ja/new-api-channel-manage.png" alt="new-api-channel-manage" style="width:100%; height:auto;"/>
      <div><b>自建ゲートウェイチャネル管理</b><br/>対応ゲートウェイ、チャネル状態、疎通確認とサイト間移行</div>
    </div>

<div align="center">
      <img src="docs/docs/static/image/ja/new-api-channel-sync.png" alt="new-api-channel-sync" style="width:100%; height:auto;"/>
      <div><b>上流モデル自動同期</b><br/>チャネルモデル自動取得、差分比較、ワンクリック反映</div>
    </div>

<a id="development-guide"></a>

## 🛠️ 開発ガイド

詳しくは [CONTRIBUTING](CONTRIBUTING.md) を参照してください。

<a id="license"></a>

## 📜 ライセンスと商用ライセンス

All API Hub は GNU Affero General Public License v3.0 (AGPL-3.0) のもとで公開されています。

AGPL-3.0 では対応できない条件が必要な組織または個人向けに、商用ライセンスを提供しています。対象には、プロプライエタリ配布、クローズドソースでの変更、ホワイトラベル再配布、その他の非公開商用統合などが含まれます。

商用ライセンスの問い合わせ先：<street-anime-olive@duck.com>

商用ライセンスは、All API Hub のメンテナーが商用条件を付与する権利を持つコードとアセットにのみ適用されます。第三者依存関係、および過去に [One API Hub](https://github.com/fxaxg/one-api-hub) から派生した MIT ライセンス部分は、それぞれの著作権表示とライセンス条件に従います。詳しくは [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) を参照してください。

<a id="tech-stack"></a>

## 🏗️ 技術スタック

- **Framework**：[WXT](https://wxt.dev) がマルチブラウザ拡張機能のツールチェーンとビルドパイプラインを支えます
- **UI Layer**：[React](https://react.dev) がオプション画面とポップアップ体験を構築します
- **Language**：[TypeScript](https://www.typescriptlang.org) により、コードベース全体の型安全性を保ちます
- **Styling**：[Tailwind CSS](https://tailwindcss.com) がユーティリティファーストのテーマプリミティブを提供します
- **Components**：[Radix UI](https://www.radix-ui.com/) がデザインシステム向けのアクセシブルなプリミティブを提供します

<a id="community-ecosystem"></a>

## 🔗 エコシステムプロジェクト

All API Hub を取り巻くコミュニティ拡張・連携プロジェクト：

| プロジェクト                                                | 概要                                               | 機能                                                                                                           |
| ----------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| [Metapi](https://github.com/cita-777/metapi)                | セルフホスト型メタ集約ゲートウェイ                 | 複数の中継サイトアカウントを 1 つの API エントリにまとめます。All API Hub が最初の着想元です。                 |
| [Fl API Hub](https://github.com/RebornQ/fl_api_hub)         | クロスプラットフォームのネイティブ管理クライアント | アカウント、残高、キーを管理し、クイックチェックインに対応します。All API Hub から着想を得たプロジェクトです。 |
| [APIManager](https://github.com/zhalice2011/api-manager)    | ローカル AI API 集約プロキシ                       | All API Hub からアカウントを同期し、統合プロキシ、ルーティング、使用状況ダッシュボードを提供します。           |

> All API Hub をベースにしたプロジェクト、All API Hub と連携するプロジェクト、または All API Hub から着想を得たプロジェクトを開発した場合は、PR を作成してこの一覧に追加してください。

<a id="acknowledgements"></a>

## 🙏 謝辞

- プロジェクトロゴをデザインしてくれた [@AngleNaris](https://github.com/AngleNaris) に感謝します 🎨
- フィードバック、テスト、周知に協力してくれた [Linux.do コミュニティ](https://linux.do)、特に [Linux.do の All API Hub スレッド](https://linux.do/t/topic/2395800) で継続的に議論と提案を寄せてくれた皆さんに感謝します
- [WXT](https://wxt.dev) - モダンなブラウザ拡張機能開発フレームワーク

<div align="center">
  <strong>⭐ このプロジェクトが役に立ったら、ぜひスターを付けてください！</strong>
</div>
