# 密钥列表与清空搜索

## S3 验收

建议按减少重复计算和短暂挂载的范围审阅。基线 696e8632cb，主线 b1f6ffc223，最终生产构建输入为 Git 树 985c080d43（报告更新前）。[本地验收与六组 Chromium 对照](artifacts/s3/index.html)随工作树保留。下文原始测量及截图链接均为本地证据，干净检出可按复跑步骤生成新样本。

| 操作 | 之前 | 现在与证据 |
|---|---|---|
| 选择全部账号 | 每个账号单独更新 | [读取](../../src/features/KeyManagement/resources/workflows/readAllAccountKeyResourceInventories.ts)首次加载的首个结果、首个非空结果和完成时立即提交。其余进度和错误按首个待提交结果起算的固定 100 ms 窗口合并，主线程忙时显示可能更晚。旧批次取消后丢弃，账号顺序不变。 |
| 保留成功账号并重试多个失败账号 | 空结果和失败立即反馈 | 首次重试若先返回空列表或失败，且还有待完成账号，反馈也可能等一个窗口。首个恢复的非空结果或全部结束会提前提交。只重试一个账号时结束即提交。[虚拟时钟测试](../../tests/features/KeyManagement/resources/workflows/useAccountKeyResourceController.test.tsx)验证第 99 和 100 ms 边界、取消、完成与恢复，未实测重试绘制延迟。 |
| 全部展开后清空无匹配搜索 | 首次挂载 9 组，留 3 组 | [生产探针](artifacts/s3-prod/profile-profile-100/samples.jsonl)挂载 3 组，留 3 组。200 次站点密钥请求，展开、搜索与清空没有新增请求。选择保持，末组 99 仍可见。 |
| 小列表或定向导航 | 全部挂载 | [组件测试](../../tests/features/KeyManagement/inventory/KeyAccountGroups.test.tsx)与 [10 账号生产探针](artifacts/s3-prod/profile-profile-10/samples.jsonl)覆盖小列表，定向导航由组件测试覆盖。混合折叠仍以 64 px 估算。 |

S3 在 Chromium 156 的 100 账号生产探针中记录到 98 次列表合并，累计 5045 行，与 S1 优化后相同。探针改变计时条件，只用于核验机制和交互。下节独立计时保留原构建与负载，未对 S3 做新的计时配对。

## S1 原始记录

2026-12-26，696e8632cb → fc386fdc0f。**生产同源总等待未见明显缩短**。100 个合成 New API 账号各一条，200 个请求受每分钟 108 次、突发 8 次的[默认预算](../../src/services/accountSiteDefinitions/requestLimits.ts)约束。[测试模式](../../src/services/apiTransport/siteRequestLimiter.ts)关闭限速，S0 的 8.64 秒与生产不能直接比较。

### 复测

每格依次为等待、CDP Task、Script（ms）及整机忙碌度（%）。每版本每模式一轮独立计时，原始 JSONL 含长任务、请求与时间戳。Playwright 操作至目标文本加两帧，CPU 指标可重叠。Windows Core Ultra 9 275HX，Chromium 156.0.8078.4 无头英文，1280×720。复测仍遇到高负载和其他任务并行，绝对秒数仅作记录，不能推算低负载收益。无实号或真实网络。

| 版本 | 总数齐全 | 全展开 | 无匹配 | 清空恢复 |
|---|---|---|---|---|
| [review-before](artifacts/review-before/profile-profile-100/samples.jsonl) | 110856 / 12093 / 5398 / 100 | 3544 / 1531 / 303 / 100 | 1945 / 142 / 69 / 100 | 3004 / 1504 / 287 / 100 |
| [review-final](artifacts/review-final/profile-profile-100/samples.jsonl) | 111226 / 11688 / 5460 / 100 | 3532 / 1502 / 263 / 100 | 1934 / 181 / 65 / 100 | 3000 / 589 / 115 / 100 |
| [review-before-fast](artifacts/review-before-fast/profile-profile-100/samples.jsonl) | 29548 / 27112 / 21745 / 95 | 4189 / 4037 / 1257 / 96 | 302 / 307 / 154 / 100 | 3824 / 3650 / 1401 / 75 |
| [review-final-fast](artifacts/review-final-fast/profile-profile-100/samples.jsonl) | 9788 / 8498 / 6158 / 100 | 3940 / 3845 / 1182 / 100 | 274 / 264 / 185 / 100 | 1289 / 1264 / 436 / 100 |
| [prod1-before](artifacts/prod1-before/profile-profile-100/samples.jsonl) | 110941 / 12538 / 5858 / 99 | 3546 / 1920 / 354 / 100 | 1963 / 121 / 56 / 100 | 2999 / 1734 / 349 / 100 |
| [prod2-before](artifacts/prod2-before/profile-profile-100/samples.jsonl) | 112457 / 15717 / 7218 / 97 | 3544 / 1634 / 311 / 100 | 1953 / 127 / 63 / 100 | 3013 / 1193 / 247 / 100 |

fast 为快速返回测试模式。末两行是前期受干扰的生产基线。生产清空用时约 3 秒，Task 从 1504 降到 589 ms。展开、搜索和清空均未新增模拟站点请求。

### 重复工作与行为

- [加载](../../src/features/KeyManagement/resources/workflows/useAccountKeyResourceInventoryWorkflow.ts)首个结果和首个非空结果立即展示，随后从新结果到达起合并 100 ms 内的中间更新，进度和失败反馈也可能稍晚，完成立即提交，取消丢弃旧批。沿用原顺序和重试。独立探针中账号 flatMap 次数及输出累计行数在[生产前](artifacts/baseline-probe/profile-profile-100/samples.jsonl)与[生产后](artifacts/proof-probe-final/profile-profile-100/samples.jsonl)为 100/5050 → 98/5045，在[测试前](artifacts/red-probe-before-fast/profile-profile-100/samples.jsonl)与[测试后](artifacts/proof-probe-final-fast/profile-profile-100/samples.jsonl)为 100/5050 → 23/1182。数组输出量不等于渲染次数。
- [恢复](../../src/features/KeyManagement/inventory/KeyAccountGroups.tsx)全部展开时用 250 px 初估，随后动态测量。原先按折叠 64 px 预挂载 9 组，实测 253 px，稳定 3 组。现在挂载 3 组。小列表、定向导航及混合折叠沿用原逻辑。未覆盖其他浏览器和窄屏。
- [TDD 初次失败](artifacts/log/red-burst.log)、[慢首屏失败](artifacts/log/red-slow.log)、[多挂载失败](artifacts/log/red-probe-before-fast.log)、[通过](artifacts/log/proof-probe-final.log)。[180 项通过](artifacts/log/final-suite.log)，覆盖渐进、取消、乱序、部分失败、重试和搜索。修正测试初始值类型后，类型检查、两项新增用例及[提交检查](artifacts/log/commit.log)通过。初期 pnpm 安装冲突，按一致锁文件从原测工作树补齐 dayjs 缺失文件。生产初测 90 秒超时，复测上限放宽到 220 秒。

## 复跑

按 [e2e/README.md](../../e2e/README.md) 安装 Chromium 和依赖。仓库根目录执行以下命令。基线可将 S1_BUILD 指向 696e8632cb 独立构建目录，旧版 probe 预计挂载上限断言失败。当前探针按可见控件、字体就绪和减弱动画截图，原测脚本有固定等待，复测应在两端使用同一脚本。测试模式用 pnpm build:e2e 和 chrome-mv3-test。探针以回调源码辨认合并函数，打包变化后核对 maps。

```powershell
pnpm build
$env:S1_BUILD=(Resolve-Path .output/chrome-mv3).Path
foreach ($mode in 'baseline','probe') {
  $env:S1_MODE=$mode
  $env:S1_RUN=(Get-Date -Format yyyyMMddHHmmss)+"-"+$mode
  pnpm exec playwright test -c .scratch/key-inventory-cost/config.ts -g 'profile 100'
}
```

## S1 生产实拍

已检查下列六个状态。前五组原图逐字节一致，最后一组滚动位置可能不同。原图与日志保留在本工作树 artifacts 供复核。

### 总数齐全

![总数齐全](artifacts/compare/loaded/run-3uSwaz/comparison.png)

### 展开首条

![展开首条](artifacts/compare/expanded/run-ZRPlDI/comparison.png)

### 无匹配

![无匹配](artifacts/compare/empty/run-Opfh39/comparison.png)

### 清空恢复

![清空恢复](artifacts/compare/restored/run-oPFpZm/comparison.png)

### 选择恢复 1/100

![选择恢复 1/100](artifacts/compare/selected/run-Xe2Hda/comparison.png)

### 末组 99 可见

![末组 99 可见](artifacts/compare/last/run-R1XvOC/comparison.png)
