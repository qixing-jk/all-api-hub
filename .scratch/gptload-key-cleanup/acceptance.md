# GPT Load 关联渠道清理验收

## 结论

固定基线为 `96409275d03350ba6f1bf64f1284b1ae6ca7c094`。在密钥管理勾选“同时清理当前管理站点中的关联渠道”后，基线会报“无法删除此密钥。请刷新后再试。”并保留来源。修复保留原入口、勾选项和默认值。预检通过后先删除来源，再按最新清单清理 GPT Load 匹配项。未勾选仍只删除来源。

S2 第四轮对新增预算、清单可信度和 DELETE 业务拒绝等修复增量判为通过。该轮因整组删除写前最后读回与写入之间的并发新增窗口尚未定案，未给整项 PASS。主人随后明确接受该窗口作为已知边界，按 Magpie 同样处理。因此本报告的整项结论是“在已接受边界内验收通过”，不表示并发误删风险已修复。R4 的详细行为、基线对照和证据见 [R4 验收](artifacts/r4-acceptance.md)。

## 用户可见结果与范围

| 操作 | 冻结基线 | 候选结果 |
| --- | --- | --- |
| 勾选关联清理，目标组仅含匹配钥 | 确认后失败，来源未删 | 先删除来源，复核后删除目标组 |
| 勾选关联清理，目标钥位于 GPT Load 凭据池 | 同上 | 只删匹配行，保留其余凭据和独立渠道 |
| 60 钥规模并遇到限流 | 清理超时，来源保留 | 限流器保持启用，删除来源后仅移除匹配行 |
| 清单不完整、不可读或写入业务拒绝 | 原流程无法正确区分部分情况 | 来源删除前失败则保留来源；来源已删后保留待办，刷新后可重试 |
| 不勾选关联清理 | 只删来源 | 仍只删来源，关联渠道不变 |

在主人接受的边界里，整组删除使用最新清单作写前检查，但检查与写入之间不是原子操作。如果另一请求在这个间隙新增凭据，整组删除仍有误删风险。此窗口未被实测为自然站点并发事件，也未在本分支修复。自然发生的外站限流拒绝也未声称已实测。

## S3 主线同步复验

同步前的本地头 `852c719be4` 已通过 S3 增量复审。四个提交变基到 `e783e0fe5685592d1beb6820c74a1cf0aaa8116e`。生产包由 `1483f60884f9fda39014f1d698ae3cecaa5d5139` 构建，源码树 `7430973a53ee7a3296681ead79335a2256e39bca` 与第三个提交 `815e333f26` 一致。之后仅更新本验收记录。见[构建指纹](artifacts/s3-sync-build.json)、[提交对比](artifacts/s3-sync-range-diff.txt)和[文件核对](artifacts/s3-sync-blobs.json)。

主线独有的 29 个文件和分支独有的 16 个文件均与各自原提交的 Git 文件对象一致。仅两处需要合并。

- [清理接口](../../src/services/apiAdapters/contracts/managedResourceNative.ts) 同时保留 Magpie 原生指纹、GPT Load 已确认空池与整组删除标记。
- [共享任务](../../src/services/managedSites/linkedChannelCleanup.ts) 在预检、写前复核和失败读回时均保留来源比对。只有 GPT Load 选择按来源类型比对和逐请求超时。Magpie 仍检查指纹与可选前缀，末钥判断由其原生适配器在最后一次读取后执行。

本轮使用独立 Chromium 配置和临时后端，从已保存账户的密钥管理页确认删除。GPT Load 使用生产包和临时 New API 来源。Magpie 使用同一提交的 [E2E 包](artifacts/s3-sync-e2e-build.json)和模拟来源。[首次运行](artifacts/s3-sync-magpie.log)误用生产包，缺少 E2E 元数据，19 项均在浏览器启动前中止。重新构建后核对了提交和输入哈希。异常清单和写入拒绝采取受控注入。没有测试新账户接入或自然外站故障。

| 场景 | 同步前约定 | 同步后观察 |
| --- | --- | --- |
| GPT Load 单钥 | 删除来源后清理目标组 | [通过](artifacts/s3-sync-small.log)，目标组消失，同址异钥组不变 |
| GPT Load 14 钥 | 保留限流和逐请求预算 | [通过](artifacts/s3-sync-large14.log)，65 次请求跨度约 122 秒，只删 ID 14，另外 13 钥、设置和独立渠道不变 |
| GPT Load 另有空池 | 已确认空池跳过 | [通过](artifacts/s3-sync-empty.log)，匹配组已删，空池保留 |
| GPT Load 预检遇到混合无效 ID | 保留来源与全部凭据 | [通过](artifacts/s3-sync-bad-id-pre.log)，确认失败后勾选保留，恢复清单后原按钮重试，仅删除目标行 |
| GPT Load 来源已删后清单不可读 | 保存未完成任务 | [通过](artifacts/s3-sync-unknown-post.log)，重载后重试成功，来源只删一次，待办归零 |
| GPT Load 行删除返回 HTTP 200 和 FORBIDDEN | 读回确认失败并保留待办 | [通过](artifacts/s3-sync-business-row.log)，原池两钥保留，重载重试后只留非目标钥 |
| Magpie 未勾选、单钥、主次钥、无前缀、Gemini、另有无钥渠道 | 只动所选关联项，末钥删除渠道 | [7 项通过](artifacts/s3-sync-magpie-e2e.log)，未勾选不改渠道，多钥保留另一钥，同址同名渠道不变 |
| Magpie 整组或单行写入丢响应、被拒绝 | 读回判定，未完成时可重试 | [4 项通过](artifacts/s3-sync-magpie-e2e.log)，丢响应未重复写，被拒绝保留待办，重试后清零 |
| Magpie 两次读取前分别触发新增、替换、单钥或池改址 | 按最新指纹和地址决定是否写入 | [8 项通过](artifacts/s3-sync-magpie-e2e.log)，新增或替换的钥保留，改址时暂停，恢复后重试，来源都只删除一次 |

同步复验通过，未发现冲突处理引入额外行为变化。以上 19 项 Magpie 场景均检查了真实临时后端读回，预置对照数据不变，测试资源已清除。[进程记录](artifacts/s3-sync-magpie-e2e.ledger.jsonl)对应的浏览器和后端均已退出，临时目录已移除。整组删除最后读写之间的已知风险仍在。

### 复验方法

- [Vitest](artifacts/s3-sync-vitest.log) 沿用 [R4 命令](artifacts/r4-acceptance.md)，追加 `tests/services/apiAdapters/managedResources/magpie tests/services/apiAdapters/managedSites/magpie tests/services/managedSites/providers/magpie.test.ts --reporter=verbose`。23 个文件、420 项通过。覆盖普通与无效钥删除、重试、超时、并发变动和共享逻辑。[类型检查](artifacts/s3-sync-compile.log) `pnpm compile` 退出码 0。两个冲突文件的 ESLint 与 [Prettier](artifacts/s3-sync-format.log) 检查通过。
- GPT Load 的 6 项均通过。工作树根目录设 `$a='.scratch/gptload-key-cleanup/artifacts'`，用 `pwsh -NoProfile -File "$a/r4-build.ps1" <新包名>` 构建，随后执行 `pwsh -NoProfile -File "$a/r4-run.ps1" <新运行名> <新包名> <场景>`。场景为 `small`、`large14`、`empty`、`bad-id-pre`、`unknown-post`、`business-row`。每轮结束均核对来源余量为零、其他管理站数据保留、临时服务退出及配置目录移除。
- Magpie 使用 `pnpm build:e2e`，按[临时后端说明](../../e2e/realSite/README.md#magpie-managed-gateway)设置 `AAH_E2E_MAGPIE_BINARY`，令 `AAH_EXTENSION_DIR` 指向 `.output/chrome-mv3-test`。执行 `node scripts/with-magpie-test-backend.mjs -- node node_modules/@playwright/test/cli.js test e2e/realSite/magpieLinkedCleanup.spec.ts --project=chromium --no-deps --workers=1 --retries=0 --reporter=list --output=$a/<新运行名>`。

## 既有复审与验证

- R4 行为候选为 `a72686e0e0b00744a7b9767a39c4e3fffc7ea77b`。以下为同步前的历史记录，55、60 钥耗时数据来自该轮。
- R4 在 14、55、60 钥规模，0/4 个预耗令牌，空或混合无效清单、HTTP 200 `FORBIDDEN` 写入拒绝及失败重试等场景有候选实测或受控注入证据。受控响应来自真实临时后端答复并标注为控制注入，不能当作自然外站故障观察。
- R4 记录 17 个指定测试文件、285 tests passed，TypeScript 类型检查通过，生产构建产出 394 个文件。E2E 构建 hash 与候选包元数据一致。没有冻结版本按同一 E2E builder 重建后的 hash，因此不作冻结与候选 E2E 包相同的断言。
- 浏览器证据使用临时 GPT Load / New API 服务与独享临时账户。它证明报告所列受控流程，不证明真实用户数据或自然并发行为。

## 本地交付

原始记录、截图、日志和运行脚本保留于当前工作树的忽略目录 `.scratch/gptload-key-cleanup/artifacts/`。本地[PR 提案](pr-proposal.md)保留同步前的验证数据。本轮未推送或创建 PR。
