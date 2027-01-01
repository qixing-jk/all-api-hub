---
home: true
title: "ホーム"
heroImage: "/512.png"
heroText: "All API Hub - あなたの万能 AI 資産マネージャー"
tagline: "AI 中継サイトのアカウントと API 認証情報をまとめて管理するオープンソースのブラウザー拡張機能。CLIProxyAPI、New API、Sub2API などのセルフホスト型ゲートウェイの管理、残高確認、モデル価格比較、API 検証、暗号化 WebDAV バックアップに対応しています。"
actions:
  - text: "利用開始"
    link: "./get-started.html"
    type: "primary"
    
  - text: "Chrome ウェブストア"
    link: "https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo"
    type: "secondary"

  - text: "Edge アドオン"
    link: "https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa"
    type: "secondary"

  - text: "FireFox アドオン"
    link: "https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24}"
    type: "secondary"
    
  - text: "Safari インストール"
    link: "./safari-install.html"
    type: "secondary"

features:
  - title: "📊 複数サイトの資産ダッシュボード"
    details: "複数の AI 中継サイトの残高、利用量、傾向、アカウント状態を一画面で確認し、分散した管理を一つにまとめられます。"
  - title: "🔑 API 認証情報ライブラリ"
    details: "サイトアカウントを登録せず、共有されたものや日頃個別に収集した Base URL と API Key をまとめて保存し、情報の確認、テスト、エクスポートにすぐ使えます。"
  - title: "💰 サイト間モデル価格比較"
    details: "各サイトのモデル価格を実質価格に換算し、よりお得なモデルやグループをひと目で見つけられます。"
  - title: "✅ 複数サイトの自動チェックイン"
    details: "対応アカウントの毎日のチェックインをワンクリックまたはスケジュールで実行し、毎日のログインなしで特典を自動的に受け取れます。"
  - title: "🧪 API・モデル・CLI 検証"
    details: "API の接続状態、モデルの利用可否、CLI の接続状態をワンクリックでテストし、設定上の問題をすばやく切り分けられます。"
  - title: "🔔 お知らせとタスク結果通知"
    details: "登録済みサイトのお知らせを一か所で確認し、メンテナンス、モデル、価格などの更新に加えて、自動チェックイン、WebDAV 自動同期、モデル同期のバックグラウンドスケジュール結果もすぐに受け取れます。"
  - title: "🚀 Web ページからの取り込みとワンクリックエクスポート"
    details: "Web ページから Base URL や API Key をすばやく検出し、よく使う AI クライアントへワンクリックでエクスポートできます。"
  - title: "🛠️ 主要 AI ゲートウェイ対応"
    details: "OmniRoute、CLIProxyAPI、New API、Magpie、Sub2API、gpt-load、AxonHub、Claude Code Hub、Octopus、Veloera、DoneHub を一元管理し、保存済みのアカウントや API 認証情報からサイト設定をすばやく追加できます。対応サイトではモデル同期やリダイレクトも利用できます。"
  - title: "🔐 ローカル優先と自動同期"
    details: "データはデフォルトでブラウザ内に保存されます。暗号化 WebDAV 自動同期を有効にすると、複数デバイス間で安全に同期し、パソコンを替えてもそのまま使い続けられます。"

footer: "AGPL-3.0 Licensed | Copyright 2025-present All API Hub"
---

## 紹介

AI の時代には、節約したり別のモデルを試したりするために、複数の中継サイトアカウントを持つことがよくあります。ただし、管理は面倒になりがちです。残高は分散し、価格は比較しづらく、毎日の手動チェックインも忘れやすくなります。

**All API Hub は、その問題を解決するためのツールです。** AI 資産を一元管理し、より簡単で見やすく、自動化された管理を実現します。

## 🎯 使用シーン

### 👤 一般の AI ユーザー（初心者向け）

- **どう始めればよいですか？**：[拡張機能をダウンロードしてインストール](./get-started.md) -> [最初のアカウントを追加](./get-started.md#add-site)
- **節約したい**：[自動チェックインでクレジットを獲得](./auto-checkin.md) -> [サイト間でモデル価格を比較](./model-list.md)
- **もっと手間を減らしたい**：[資産の変化をひと目で確認](./balance-history.md) -> [アカウントを他の AI ツールに同期](./get-started.md#quick-export-sites) -> [バックグラウンドタスク通知を受信](./task-notifications.md)

### 🛠️ 上級ユーザー（Key コレクター）

- **キー管理**：[独立した URL+Key を API 認証情報庫に保存](./api-credential-profiles.md)
- **可用性テスト**：[ウェブページの API テストとクライアント互換性チェック](./web-ai-api-check.md)
- **デバイス間同期**：[暗号化 WebDAV バックアップを設定](./webdav-sync.md)

### 👑 サイト管理者（運営者向け）

- **効率化ツール**：[拡張機能内でチャネルを管理](./self-hosted-site-management.md) -> [モデルを一括同期](./managed-site-model-sync.md)
- **設定の最適化**：[モデルリダイレクトを設定](./model-redirect.md)
- **セキュリティ対策**：[2FA / OTP 検証を処理](./new-api-security-verification.md)

## 🧩 サポートされているシステムアーキテクチャ

どのアーキテクチャを使っていても、高い確率で対応しています：

- **アカウントサイト互換アーキテクチャ**：New API, Sub2API, One API, one-hub, Veloera, DoneHub など。
- **特色あるアカウントプラットフォームと互換実装**：[OpenRouter](https://openrouter.ai/)、[AnyRouter](https://anyrouter.top/register?aff=tDKX)、[AgentRouter](https://agentrouter.org/register?aff=TUX6)、[AIHubMix](https://aihubmix.com/?aff=W3DN)、Super-API、v-api、Neo-API など。
- **セルフホスト型管理バックエンド**：OmniRoute、CLIProxyAPI、New API、Magpie、Sub2API、gpt-load、AxonHub、Claude Code Hub、Octopus、Veloera、DoneHub など。バックエンド管理に利用でき、対応サイトでは移行とモデル同期も行えます。

> macOS で Safari を使う場合は、先に [Safari インストールガイド](./safari-install.md) を確認してください。
> QQ / 360 / Brave / Vivaldi / Opera などのブラウザを使う場合は、[その他のブラウザへのインストールガイド](./other-browser-install.md) を確認してください。
> ストア版が GitHub Releases より遅れる理由や、更新を手動で確認する方法を知りたい場合は、[インストール方法と更新について](./extension-update-install.md) を確認してください。

<a id="community"></a>
## 💬 コミュニティ交流

問題の相談や便利なサイトの共有をしたい場合は、コミュニティに参加してください：

- [GitHub Discussions](https://github.com/qixing-jk/all-api-hub/discussions)
- [Discord コミュニティ](https://discord.gg/RmFXZ577ZQ)
- [Telegram グループ](https://t.me/qixing_chat)
- [QQ グループ](https://qm.qq.com/q/ebSCy31Phe)
- **WeChat グループ**：下の QR コードをスキャンして中国語グループに参加してください。

<img
  src="../../../resources/wechat_group.png"
  alt="All API Hub WeChat グループ QR コード"
  style="width: min(280px, 100%);"
/>

<a id="sponsors"></a>
## ❤️ 協賛スポンサー

スポンサーの皆様による本プロジェクトへのご支援は、長期的な機能開発とメンテナンスを支えています。また、All API Hub を利用し、フィードバック、テスト、共有、改善に協力してくださるすべてのユーザー、コントリビューター、コミュニティの皆様にも感謝します。

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://apinebula.cc/ref/97b659cbbcbd035f">
      <img src="../../../resources/partners/apinebula.png" alt="APINEBULA">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    APINEBULA は、银河录像局が運営する企業向け AI プラットフォームです。1 つの API で Claude、GPT、Gemini などを利用でき、多数の同時リクエスト、正式な契約、法人名義の振り込み、請求書の発行に対応しています。モデル料金は通常価格の 6% からで、6.3 Astra は期間限定で通常価格の 4.7% です。<a href="https://apinebula.cc/ref/97b659cbbcbd035f">こちらから登録</a>し、チャージ時にクーポンコード <code>AIHUB</code> を入力すると 10% オフになります。
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://www.packyapi.ai/register?aff=all-api-hub">
      <img src="../../../resources/partners/packycode.png" alt="PackyCode">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    PackyCode は、Claude Code、Codex、Gemini など、多数の中継サービスを提供する、信頼性と効率性に優れた API 中継サービスプロバイダーです。PackyCode
    は、当ソフトウェアのユーザーに特別割引を提供しています。<a href="https://www.packyapi.ai/register?aff=all-api-hub">こちらのリンク</a>から登録し、初回チャージ時に "all-api-hub" プロモコードを入力すると、10% オフになります（<a href="./sponsor-guides/packycode.md">設定ガイド</a>）。
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://cn.sidrune.ai/register?source=allapihub&campaign=allapihub_2612_sponsor">
      <img class="sponsor-logo-small" src="../../../resources/partners/sidrune-ai.png" alt="Sidrune AI">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    <a href="https://cn.sidrune.ai/register?source=allapihub&campaign=allapihub_2612_sponsor">Sidrune AI</a> は香港の資産運用会社が立ち上げたサービスです。世界 100 社以上の企業が利用し、登録者は 8 万人を超え、月間処理量は 5 兆トークンを超えます。リバースエンジニアリングを活用した GPT と Claude のアカウントプールを自社で運営。企業顧客向け GPT は割引後 0.0865 倍から、CC Max は 0.865 倍から利用でき、登録で 3 ドル分のクレジットがもらえます。
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://modelflare.dev/sign-up?utm_source=github&utm_campaign=apihub">
      <img src="../../../resources/partners/modelflare.png" alt="Modelflare">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    米国の Havenbyte LLC が運営する <a href="https://modelflare.dev/sign-up?utm_source=github&utm_campaign=apihub">Modelflare</a> では、GPT、Claude、Gemini、Grok、画像・動画生成など 80 種類以上のモデルを、本来の性能のまま安定して低コストで利用できます。一部の OpenAI グループではキャッシュヒット率に応じた補償もあります。1 回のチャージで US$20 を入金すると GPT を通常料金の 0.015 倍で、US$50 を入金すると Claude を 0.1 倍で利用できる特別グループが解放されます。専用リンクからの登録で US$0.25 分のクレジットがもらえます。中国本土を含む世界各地で業務提携や法人向けのご相談を受け付けています。
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://apione.ai/?source=all-api-hub">
      <img src="../../../resources/partners/apione.png" alt="APIONE">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    本プロジェクトをご支援いただいた <a href="https://apione.ai/?source=all-api-hub">APIONE</a> に感謝します！モデルのすり替えやプロンプトインジェクション、上流サービスの不安定さにお悩みですか？APIONE はモデルのすり替えゼロ、プロンプト注入ゼロを掲げ、Claude、GPT、Gemini などの主要モデルに対応。Claude Code や Codex などの AI コーディングツールでも利用できます。API 中継サービスの運営者も個人の方も歓迎します。代理店向けの特別料金や大口割引もご用意しています。
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://sui-xiang.com/">
      <img src="../../../resources/partners/suixiang.jpg" alt="Suixiang AI Relay">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    Suixiang AI Relay は、Claude、Codex、Gemini などの中継サービスを提供する、信頼性と効率性に優れた API 中継サービスプロバイダーです。プライバシー、透明性、迅速なサポートを重視し、データ転売やモデル品質の水増しを行いません。新規アカウントは毎日のチェックインで ¥0.5 のテストクレジットを受け取れ、1:1 チャージ、従量課金、複数回線冗長、リージョン間 DR、自動フェイルオーバー、長時間 SSE 接続の維持、99.9% の可用性に対応します。詳しくは <a href="https://sui-xiang.com/">こちらのリンク</a> をご覧ください（<a href="./service-guides/suixiang.md">設定ガイド</a>）。
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://noonoo.ai/login?aff=Y3u6">
      <img src="../../../resources/partners/noonoo-ai.jpg" alt="noonoo.ai">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    noonoo.ai は開発者と企業向けのワンストップ AI API サービスプラットフォームです。Claude、GPT、Gemini などの主要モデルを提供し、OpenAI と Anthropic の API プロトコルに対応しています。低価格、安定性、導入のしやすさを重視し、複数の Claude モデルは公式定価の約 7.5% から、一部の GPT モデルの入力または出力単価は公式定価の約 7% から利用できます。API 利用コストを抑え、AI コーディング、AI アプリ、自動化ワークフローに安定した信頼性の高いモデルサービスを提供します。詳しくは <a href="https://noonoo.ai/login?aff=Y3u6">noonoo.ai</a> をご覧ください。
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://kejicode.com/register?aff=ALLAPIHUB26">
      <img class="sponsor-logo-small" src="../../../resources/partners/kejicode.png" alt="KejiCode">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    <a href="https://kejicode.com/register?aff=ALLAPIHUB26">KejiCode</a> — モデルの品質を維持し、料金倍率を明示。チャージ比率は 1:1 です。GPT は特価 0.12 倍、標準 0.22 倍、高速フラッグシップ 0.32 倍、独自の「破甲」専用回線 0.35 倍、Ultrafst「破甲」0.50 倍。Claude は特価 0.12 倍から、kiro 企業版は 0.60 倍、フル性能の ccmax は 1.50 倍です。Kimi と DeepSeek はそれぞれ 0.28 倍から、公式 API 経由の K3.2 Flash は 0.60 倍、GLM は特価 0.15 倍、Gemini Ultra は 0.80 倍。ネイティブ 4K 画像生成は 1 枚 0.03 元です。Alipay・WeChat Pay に対応し、請求書も発行できます。
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor readme-sponsor-featured">
  <p class="readme-sponsor-banner">
    <a href="https://www.byteplus.com/en/product/modelark?utm_campaign=hw&utm_content=all-api-hub&utm_medium=devrel_tool_web&utm_source=OWO&utm_term=all-api-hub">
      <img src="../../../resources/partners/volcengine_en.jpg" alt="Dola Seed on BytePlus ModelArk">
    </a>
  </p>
  <p class="readme-sponsor-copy">
    Dola Seed 2.0 は ByteDance がグローバル市場向けに独自開発したフルモーダル汎用大規模モデルです。統一されたマルチモーダルアーキテクチャを基盤に、テキスト、画像、音声、動画の理解と生成を横断的にサポートします。エージェント協調をネイティブに実現し、推論、長時間タスク実行、ツール連携、コーディング能力に優れています。スマートコックピット、パーソナルアシスタント、教育、カスタマーサポート、マーケティング、小売など幅広いシナリオに適用できます。マルチモーダル認識、エンドツーエンドの複雑タスク実行、安定した対話、データセキュリティに強みがあり、ModelArk プラットフォームからすぐにアクセス、デプロイできます。<a href="https://www.byteplus.com/en/product/modelark?utm_campaign=hw&utm_content=all-api-hub&utm_medium=devrel_tool_web&utm_source=OWO&utm_term=all-api-hub">こちらのリンク</a>から登録すると、各モデルにつき 500,000 トークン分の無料推論枠を受け取れます。<a href="https://dis.chatdesks.cn/chatdesk/hsyqallapihub.html"> >>中国大陆地区的开发者请点击这里</a>
  </p>
</div>

<hr class="readme-sponsor-divider">
