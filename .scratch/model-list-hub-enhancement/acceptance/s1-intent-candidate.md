# 收藏工作台方案 B 候选验收

[离线打开收藏工作台前后对照（HTML）](../artifacts/s3-owner/favorite-workbench.html)

> S3 本地收口更新见 [S3 最终验收与发布建议](s3-final-report.md)，可复制的 PR 文案见 [PR 提案](pr-proposal.md)。此处保留 S1 冻结候选及其原始证据。

## S1 修复第 2 轮

本轮依据只读复审 [S2 R2 原文](../review-r2-code-r2.md)，修复 bb841db3d25f07dad35405b180c638ef69638a06 上的四项必修问题。主人 e23766 要求收藏界面以用户意图驱动，e23852 选择方案 B 意图发射台。该方向保持不变。固定分支基线仍为 0d76dae805，本轮增量从 bb841db3d2 起算。仅本地提交，未推送、未建 PR。

### 本轮用户体验与回归归属

| 场景 | 修前观察 | 本轮结果与证据 |
|---|---|---|
| 筛选并选中非首项，修改 ID 后等待保存 | 写入未完成，弹窗和筛选已经消失，页面跳回首项 | 保持原筛选、选中项和弹窗草稿。Chromium 在写入边界暂停，分别检查等待、拒绝和重试成功。见 r2/before/write-correct-* 与 r2/after/write-correct-* |
| 同入口保存失败后重试 | 原 ID 留在存储，但编辑草稿与失败说明丢失 | 弹窗内显示失败说明，原 ID 仍在存储。再次保存成功后才清空旧筛选并展示新 ID。重载核对工作台持久化结果 |
| 筛选无匹配后直接收藏，写入失败 | 搜索词和直接收藏按钮消失，用户必须重新输入 | 保留搜索词和原操作按钮，可在同一入口重试。修前两项 Chromium 均因筛选被清空失败，见 [red-browser.log](../artifacts/s1-intent/r2/red-browser.log) |
| 上次保存了无报价结果，切到 Northstar 后目录失败 | 同时出现目录失败和“未在 Northstar 找到报价” | 显示“上次比价未找到报价”，保留历史查询时间与当前来源失败、重试入口，不把旧结果归给当前来源。修前同输入实测失败，见 [red-history-browser.log](../artifacts/s1-intent/r2/red-history-browser.log) |
| 保存先完成或用户后续操作先发生 | 上轮四项成功保存双序已通过 | 保留现有意图计数。成功后只在用户尚未改变意图时展示新 ID，后续筛选、选择和目录跳转继续优先。四项双序在本轮构建上重跑 |
| 普通复跑未指定 SHOTS | 默认写进已归档 final/，可能覆盖原证据 | 默认写入 Playwright 当前用例的 outputPath("intent-evidence")，显式 SHOTS 仍受支持。16 项矩阵使用默认输出并逐字节核对原图库未变 |
| 离线快照、报价归属、测试目标筛选和失败恢复 | 已有工作台与目录行为 | 保留现有实现，纳入原五份收藏 Chromium 回归。没有增加加载引导、权限、存储字段、验证条件、自动重试或用户交互要求 |

测试所有者为 ModelList.test.tsx、FavoriteModelWorkbench.test.tsx、modelListFavoriteCatalog.spec.ts 和原五份收藏浏览器用例。新增场景从真实扩展入口进入收藏，使用受控账号、目录与存储失败夹具。它们证明本地工作流与失败恢复，不代表实站自然出现这些请求或先后顺序。本轮没有修改站点协议，也没有相关可用实站条件，未进行实站或其他浏览器复验。

### 修复取舍与时序

这是已选方向下的小修。原操作失败时任务不能验收。将筛选和选中项的变更推迟到保存成功，可以保留失败现场，也复用现有的意图计数来处理晚到回调。等待期间禁止切换会增加限制，提前清空再回滚则需要保存更多界面状态并判断用户后续操作。当前修复没有额外等待时间或重试次数。用户主动关闭编辑窗口的能力保持不变。

关键事件为发起保存、保存落盘及用户后续筛选和选择。相同入口、相同 changed-id、相同后续 Other 输入重跑四种组合。

| 操作 | 实际控制顺序 | 检查结果 |
|---|---|---|
| 直接收藏 | 保存落盘后筛选并选择 Other | 最终选中 Other，筛选保留，新增 ID 已落盘 |
| 直接收藏 | 先筛选并选择 Other，再释放写锁 | 最终选中 Other，筛选保留，新增 ID 已落盘 |
| 修改 ID | 保存落盘后筛选并选择 Other | 最终选中 Other，筛选保留，新 ID 替换已落盘 |
| 修改 ID | 先关闭窗口、筛选并选择 Other，再释放写锁 | 最终选中 Other，筛选保留，新 ID 替换已落盘 |

四项均核对偏好 ID、工作台 ID 和页面重载后的保存结果，事件附件在 [pw-focused](../artifacts/s1-intent/r2/pw-focused/)。失败路径另外使用筛选后的第二项，检查保存仍待定、写入拒绝、原 ID 保留、草稿和错误提示可见、原按钮重试成功及重载结果。原有 response/switch、switch/response、catalog/price 和 price/catalog 的时序回归保留在完整套件。

历史无报价使用独立文案，九种语言同步。当前来源只有在目录已成功完成、没有失败或不完整标记且未找到目标时，才使用带来源名称的未命中文案。没有把历史快照当作当前请求成功的证据，也没有修改报价归属和测试目标规则。

### 本轮验证与冻结记录

冻结提交 6512ef0e5205aab2b05a01aaf58f14a1d7c45b71 的验证扩展输入 SHA-256 为 982e3160873e43910c629d628552f6a47176f95906554b3ec8a9f577d805652e，构建元数据见 [committed-build.json](../artifacts/s1-intent/r2/committed-build.json)。该构建上的失败保存、错误来源及四项先后顺序聚焦复验为 8 项全部通过，见 [committed/focused.log](../artifacts/s1-intent/r2/committed/focused.log)。此前同一源码的[完整回归](../artifacts/s1-intent/r2/regression.log)为 119/119 通过，[意图矩阵](../artifacts/s1-intent/r2/matrix.log)为 16 项业务场景通过和 1 项构建 setup 通过。

后续一轮隔离全回归中有 3 次 Chromium 启动在 25 秒后超时，116 项已进入业务执行的用例通过。失败上下文均停在浏览器启动阶段，不是页面断言失败。该资源争用运行已完成收尾，失败日志和清理记录均保留。

98 项组件测试见 [unit.log](../artifacts/s1-intent/r2/unit.log)。失败后重试补验为 3 项业务场景及构建 setup 全部通过，见 [final-supplement.log](../artifacts/s1-intent/r2/final-supplement.log)。TypeScript 检查见 [compile.log](../artifacts/s1-intent/r2/compile.log)。翻译抽取与状态检查见 [i18n-extract.log](../artifacts/s1-intent/r2/i18n-extract.log) 与 [i18n-status.log](../artifacts/s1-intent/r2/i18n-status.log)。

红灯证据分别在 [red-unit.log](../artifacts/s1-intent/r2/red-unit.log)、[red-history-unit.log](../artifacts/s1-intent/r2/red-history-unit.log)、[red-browser.log](../artifacts/s1-intent/r2/red-browser.log) 与 [red-history-browser.log](../artifacts/s1-intent/r2/red-history-browser.log)。首次修前浏览器运行的第三项因构建输入在执行期间变化而未进入页面，已在恢复原源码并重建后单独重跑，实际复现了错误来源文案。该失败和后续补证均保留。

本轮新增检查点为 write-correct-{pending,failed,recovered}-{desktop,narrow}、write-direct-{pending,failed,recovered}-{desktop,narrow} 与 historical-catalog-failure-{desktop,narrow}，分别使用 1280×900、390×900、英文浅色，保留弹窗或完整模型面板。原 16 项矩阵继续覆盖中文和英文的首次、无报价、筛选无匹配、零收藏、离线、未配置、有快照但不可测和可测状态，以及确认浮层、编辑、来源菜单、切源、关闭来源栏和目录搜索。

人工已检查三项错误的窄屏前后对照，以及等待保存的桌面弹窗、来源失败的桌面面板和重试后的窄屏工作台。筛选失败时原操作仍可见，错误在编辑框附近，按钮和文字没有新增溢出。其余未改变的布局沿用上一轮检查，最终矩阵截图会与本轮报告一并提供。截图与像素对照本身不作为持久化或时序通过依据。

Chromium 使用 Playwright 独占临时配置与 remote-debugging-pipe，没有 TCP 调试端口。首轮复核的 21 个主实例、199 个相关进程 PID 中，0 个仍存活、0 个相关监听端口。最终提交构建后的 7 个主实例也均正常退出、无监听端口，逐实例启动和退出代码见 [committed/browser-instances.json](../artifacts/s1-intent/r2/committed/browser-instances.json)。两次复核及配置目录处理摘要分别见 [cleanup-owned.json](../artifacts/s1-intent/r2/confirmed/cleanup-owned.json) 和 [committed/browser-instances.json](../artifacts/s1-intent/r2/committed/browser-instances.json)。另观察到属于 gateway-bulk-import-speed 工作区的 Chromium 进程，未干扰或关闭。未发现日用或归属不明实例。未新建临时检出，也未借用其他目录依赖。工作区原有的未跟踪文件和 undefined/ 均保留。

候选版本与任务-owned 文件哈希在提交后写入 [frozen.json](../artifacts/s1-intent/r2/frozen.json)。本地提交号以最终 Git 提交为准。未推送、未建 PR，独立复审尚待协调者安排。

## 第 2 轮完整 Chromium 图库

以下 84 个展开条目包含固定基线、上一轮与本轮修复对照，以及恢复后的最终界面。原始分辨率和比较元数据保留在同级目录。

### zh-CN-first-1280

![zh-CN-first-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-first-1280.png)

### zh-CN-first-390

![zh-CN-first-390](../artifacts/s1-intent/r2/final/compare-zh-CN-first-390.png)

### zh-CN-absent-1280

![zh-CN-absent-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-absent-1280.png)

### zh-CN-absent-390

![zh-CN-absent-390](../artifacts/s1-intent/r2/final/compare-zh-CN-absent-390.png)

### zh-CN-filter-1280

![zh-CN-filter-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-filter-1280.png)

### zh-CN-filter-390

![zh-CN-filter-390](../artifacts/s1-intent/r2/final/compare-zh-CN-filter-390.png)

### zh-CN-zero-1280

![zh-CN-zero-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-zero-1280.png)

### zh-CN-zero-390

![zh-CN-zero-390](../artifacts/s1-intent/r2/final/compare-zh-CN-zero-390.png)

### zh-CN-offline-1280

![zh-CN-offline-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-offline-1280.png)

### zh-CN-offline-390

![zh-CN-offline-390](../artifacts/s1-intent/r2/final/compare-zh-CN-offline-390.png)

### zh-CN-setup-1280

![zh-CN-setup-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-setup-1280.png)

### zh-CN-setup-390

![zh-CN-setup-390](../artifacts/s1-intent/r2/final/compare-zh-CN-setup-390.png)

### zh-CN-unavailable-1280

![zh-CN-unavailable-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-unavailable-1280.png)

### zh-CN-unavailable-390

![zh-CN-unavailable-390](../artifacts/s1-intent/r2/final/compare-zh-CN-unavailable-390.png)

### zh-CN-ready-1280

![zh-CN-ready-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-ready-1280.png)

### zh-CN-ready-390

![zh-CN-ready-390](../artifacts/s1-intent/r2/final/compare-zh-CN-ready-390.png)

### en-first-1280

![en-first-1280](../artifacts/s1-intent/r2/final/compare-en-first-1280.png)

### en-first-390

![en-first-390](../artifacts/s1-intent/r2/final/compare-en-first-390.png)

### en-absent-1280

![en-absent-1280](../artifacts/s1-intent/r2/final/compare-en-absent-1280.png)

### en-absent-390

![en-absent-390](../artifacts/s1-intent/r2/final/compare-en-absent-390.png)

### en-filter-1280

![en-filter-1280](../artifacts/s1-intent/r2/final/compare-en-filter-1280.png)

### en-filter-390

![en-filter-390](../artifacts/s1-intent/r2/final/compare-en-filter-390.png)

### en-zero-1280

![en-zero-1280](../artifacts/s1-intent/r2/final/compare-en-zero-1280.png)

### en-zero-390

![en-zero-390](../artifacts/s1-intent/r2/final/compare-en-zero-390.png)

### en-offline-1280

![en-offline-1280](../artifacts/s1-intent/r2/final/compare-en-offline-1280.png)

### en-offline-390

![en-offline-390](../artifacts/s1-intent/r2/final/compare-en-offline-390.png)

### en-setup-1280

![en-setup-1280](../artifacts/s1-intent/r2/final/compare-en-setup-1280.png)

### en-setup-390

![en-setup-390](../artifacts/s1-intent/r2/final/compare-en-setup-390.png)

### en-unavailable-1280

![en-unavailable-1280](../artifacts/s1-intent/r2/final/compare-en-unavailable-1280.png)

### en-unavailable-390

![en-unavailable-390](../artifacts/s1-intent/r2/final/compare-en-unavailable-390.png)

### en-ready-1280

![en-ready-1280](../artifacts/s1-intent/r2/final/compare-en-ready-1280.png)

### en-ready-390

![en-ready-390](../artifacts/s1-intent/r2/final/compare-en-ready-390.png)

### r1-zh-CN-filter-1280

![r1-zh-CN-filter-1280](../artifacts/s1-intent/r2/final/compare-r1-zh-CN-filter-1280.png)

### r1-zh-CN-filter-390

![r1-zh-CN-filter-390](../artifacts/s1-intent/r2/final/compare-r1-zh-CN-filter-390.png)

### r1-zh-CN-absent-1280

![r1-zh-CN-absent-1280](../artifacts/s1-intent/r2/final/compare-r1-zh-CN-absent-1280.png)

### r1-zh-CN-absent-390

![r1-zh-CN-absent-390](../artifacts/s1-intent/r2/final/compare-r1-zh-CN-absent-390.png)

### r1-zh-CN-pure-failure-1280

![r1-zh-CN-pure-failure-1280](../artifacts/s1-intent/r2/final/compare-r1-zh-CN-pure-failure-1280.png)

### r1-zh-CN-pure-failure-390

![r1-zh-CN-pure-failure-390](../artifacts/s1-intent/r2/final/compare-r1-zh-CN-pure-failure-390.png)

### r1-en-filter-1280

![r1-en-filter-1280](../artifacts/s1-intent/r2/final/compare-r1-en-filter-1280.png)

### r1-en-filter-390

![r1-en-filter-390](../artifacts/s1-intent/r2/final/compare-r1-en-filter-390.png)

### r1-en-absent-1280

![r1-en-absent-1280](../artifacts/s1-intent/r2/final/compare-r1-en-absent-1280.png)

### r1-en-absent-390

![r1-en-absent-390](../artifacts/s1-intent/r2/final/compare-r1-en-absent-390.png)

### r1-en-pure-failure-1280

![r1-en-pure-failure-1280](../artifacts/s1-intent/r2/final/compare-r1-en-pure-failure-1280.png)

### r1-en-pure-failure-390

![r1-en-pure-failure-390](../artifacts/s1-intent/r2/final/compare-r1-en-pure-failure-390.png)

### en-catalog-search-1280

![en-catalog-search-1280](../artifacts/s1-intent/r2/final/compare-en-catalog-search-1280.png)

### en-catalog-search-390

![en-catalog-search-390](../artifacts/s1-intent/r2/final/compare-en-catalog-search-390.png)

### en-confirm-1280

![en-confirm-1280](../artifacts/s1-intent/r2/final/compare-en-confirm-1280.png)

### en-confirm-390

![en-confirm-390](../artifacts/s1-intent/r2/final/compare-en-confirm-390.png)

### en-edit-1280

![en-edit-1280](../artifacts/s1-intent/r2/final/compare-en-edit-1280.png)

### en-edit-390

![en-edit-390](../artifacts/s1-intent/r2/final/compare-en-edit-390.png)

### en-more-1280

![en-more-1280](../artifacts/s1-intent/r2/final/compare-en-more-1280.png)

### en-picker-1280

![en-picker-1280](../artifacts/s1-intent/r2/final/compare-en-picker-1280.png)

### en-queried-1280

![en-queried-1280](../artifacts/s1-intent/r2/final/compare-en-queried-1280.png)

### en-queried-390

![en-queried-390](../artifacts/s1-intent/r2/final/compare-en-queried-390.png)

### en-selected-1280

![en-selected-1280](../artifacts/s1-intent/r2/final/compare-en-selected-1280.png)

### en-source-closed-1280

![en-source-closed-1280](../artifacts/s1-intent/r2/final/compare-en-source-closed-1280.png)

### en-source-closed-390

![en-source-closed-390](../artifacts/s1-intent/r2/final/compare-en-source-closed-390.png)

### zh-CN-catalog-search-1280

![zh-CN-catalog-search-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-catalog-search-1280.png)

### zh-CN-catalog-search-390

![zh-CN-catalog-search-390](../artifacts/s1-intent/r2/final/compare-zh-CN-catalog-search-390.png)

### zh-CN-confirm-1280

![zh-CN-confirm-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-confirm-1280.png)

### zh-CN-confirm-390

![zh-CN-confirm-390](../artifacts/s1-intent/r2/final/compare-zh-CN-confirm-390.png)

### zh-CN-edit-1280

![zh-CN-edit-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-edit-1280.png)

### zh-CN-edit-390

![zh-CN-edit-390](../artifacts/s1-intent/r2/final/compare-zh-CN-edit-390.png)

### zh-CN-more-1280

![zh-CN-more-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-more-1280.png)

### zh-CN-picker-1280

![zh-CN-picker-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-picker-1280.png)

### zh-CN-queried-1280

![zh-CN-queried-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-queried-1280.png)

### zh-CN-queried-390

![zh-CN-queried-390](../artifacts/s1-intent/r2/final/compare-zh-CN-queried-390.png)

### zh-CN-selected-1280

![zh-CN-selected-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-selected-1280.png)

### zh-CN-source-closed-1280

![zh-CN-source-closed-1280](../artifacts/s1-intent/r2/final/compare-zh-CN-source-closed-1280.png)

### zh-CN-source-closed-390

![zh-CN-source-closed-390](../artifacts/s1-intent/r2/final/compare-zh-CN-source-closed-390.png)

### write-correct-failed-desktop

![write-correct-failed-desktop](../artifacts/s1-intent/r2/final/compare-write-correct-failed-desktop.png)

### write-correct-failed-narrow

![write-correct-failed-narrow](../artifacts/s1-intent/r2/final/compare-write-correct-failed-narrow.png)

### write-correct-pending-desktop

![write-correct-pending-desktop](../artifacts/s1-intent/r2/final/compare-write-correct-pending-desktop.png)

### write-correct-pending-narrow

![write-correct-pending-narrow](../artifacts/s1-intent/r2/final/compare-write-correct-pending-narrow.png)

### write-direct-failed-desktop

![write-direct-failed-desktop](../artifacts/s1-intent/r2/final/compare-write-direct-failed-desktop.png)

### write-direct-failed-narrow

![write-direct-failed-narrow](../artifacts/s1-intent/r2/final/compare-write-direct-failed-narrow.png)

### write-direct-pending-desktop

![write-direct-pending-desktop](../artifacts/s1-intent/r2/final/compare-write-direct-pending-desktop.png)

### write-direct-pending-narrow

![write-direct-pending-narrow](../artifacts/s1-intent/r2/final/compare-write-direct-pending-narrow.png)

### historical-catalog-failure-desktop

![historical-catalog-failure-desktop](../artifacts/s1-intent/r2/final/compare-historical-catalog-failure-desktop.png)

### historical-catalog-failure-narrow

![historical-catalog-failure-narrow](../artifacts/s1-intent/r2/final/compare-historical-catalog-failure-narrow.png)

### write-correct-recovered-desktop

![write-correct-recovered-desktop](../artifacts/s1-intent/r2/final/../after/write-correct-recovered-desktop.png)

### write-correct-recovered-narrow

![write-correct-recovered-narrow](../artifacts/s1-intent/r2/final/../after/write-correct-recovered-narrow.png)

### write-direct-recovered-desktop

![write-direct-recovered-desktop](../artifacts/s1-intent/r2/final/../after/write-direct-recovered-desktop.png)

### write-direct-recovered-narrow

![write-direct-recovered-narrow](../artifacts/s1-intent/r2/final/../after/write-direct-recovered-narrow.png)

## 上一轮验收记录

按主人 e23766、e23852 与事项 116 已采纳的 S2 第一轮修订项收口。仅本地提交，未推送，未建 PR。本轮修复、回归与取证已完成。

## 版本与范围

- 固定分支基线为 `0d76dae805`。原始 Chromium 截图在 [before](../artifacts/s1-intent/before/)，英文未配置数据源的两张截图在 [baseline](../artifacts/s1-intent/baseline/)。两组均来自 `d91dab1ce8`。该提交集成了凭据余额修复，模型列表、语言资源与本轮浏览器用例路径和约定基线相同。构建来源见 [before.rev](../artifacts/s1-intent/before.rev) 与 [baseline.rev](../artifacts/s1-intent/baseline.rev)。
- 本轮修复前为 `397b38f785`，上轮最终图保留在 [review-r1-before](../artifacts/s1-intent/review-r1-before/)。原 `final.rev` 的差异摘要为 `ca6c6c6def62f6662770b3744ca73b60b6992df2`。
- 本轮最终图统一在 [final](../artifacts/s1-intent/final/)，不再引用旧 `v1/`。构建输入、源码差异与日志保留在同级证据目录。最终 Chromium 构建以 `397b38f78558fd9168cb1bd0fa0f961f25a8dc80` 为父提交，包含本轮源码修复，构建输入 SHA-256 为 `2d4a6cc7292e8dade1d0103a3ed06768c0a991d27337a8679e745ad334cb5193`，见 [r1-final-build.json](../artifacts/s1-intent/r1-final-build.json)。
- 未改离线快照存储、报价归属、测试目标筛选、权限或浏览器 API。失败来源重试、无目录恢复及离线重开仍纳入完整收藏回归。
- 浏览器证据均使用真实 Chromium 扩展与隔离的受控账号、目录和存储夹具。本轮无新增实站协议，没有相关可用的已登录实站场景。受控时序证据不代表实站自然发生的顺序。

## 用户可见结果

| 场景 | 原界面问题 | 最终行为及证据 |
|---|---|---|
| 首次无数据 | 常驻来源加载引导与多个动作竞争 | 中心获取最新报价与浏览全部模型，沿用锚定确认浮层。`final/*-first-*`、`final/*-confirm-*` |
| 无此模型或无报价 | 恢复出口与结果说明不足 | 保留重新比价、核对或修改 ID、相似搜索、取消收藏，时间带上次查询标签。`final/*-absent-*`、`final/*-queried-*` |
| 筛选无匹配 | 泛指模型，缺目录查询出口 | 明确回显收藏搜索词，直接收藏、清除筛选、在目录中查找，目录接收相同搜索词。`final/*-filter-*` |
| 零收藏 | 数据源引导抢占注意力 | 浏览模型目录与手动添加模型。`final/*-zero-*` |
| 离线无快照 | 无本地结果 | 说明离线与无本地快照，保留重试联网。`final/*-offline-*` |
| 未配置数据源 | 顶部加载入口 | 中心空态提供账户管理与 API 凭据库入口。`final/*-setup-*` |
| 有快照无可测来源 | 保存报价与测试能力易混淆 | 保留快照报价语境，检查可用密钥与重新比价。`final/*-unavailable-*` |
| 有可测来源 | 已有报价、测试与刷新 | 保留原有操作和目标规则。`final/*-ready-*` |
| 按需来源 | 来源选择常驻，关闭后作用域不明 | More 打开来源选择，主动关闭后保留轻量来源标记及再次展开入口。`final/*-more-*`、`final/*-picker-*`、`final/*-selected-*`、`final/*-source-closed-*` |
| 单来源未命中 | 容易误认为所有来源都无报价 | 未命中文案明确当前账号或凭据范围。`final/*-selected-*`、`final/*-source-closed-*` |
| 纯失败且无来源 ID | 漏显刷新失败文字 | 带语义时间及上次刷新未能更新报价的说明。`final/*-pure-failure-*` |

中文、英文均覆盖 1280 桌面与 390 窄屏，浮层、编辑弹窗和来源菜单包含周围界面。最终[图库](../artifacts/s1-intent/final/index.html)包含 44 组主要前后对照，并补有目录搜索和关闭来源栏的直接检查点。目录搜索证据见 [中文桌面](../artifacts/s1-intent/final/zh-CN-catalog-search-1280.png)、[中文窄屏](../artifacts/s1-intent/final/zh-CN-catalog-search-390.png)、[英文桌面](../artifacts/s1-intent/final/en-catalog-search-1280.png)、[英文窄屏](../artifacts/s1-intent/final/en-catalog-search-390.png)，关闭来源栏见 [中文桌面](../artifacts/s1-intent/final/zh-CN-source-closed-1280.png)、[中文窄屏](../artifacts/s1-intent/final/zh-CN-source-closed-390.png)、[英文桌面](../artifacts/s1-intent/final/en-source-closed-1280.png)、[英文窄屏](../artifacts/s1-intent/final/en-source-closed-390.png)。

### 在目录中查找

在同一受控账号下，修复前从收藏筛选输入 `test/new` 并点击「在目录中查找」，首次进入目录时无已选来源，停在来源提示，搜索框未出现。见 [原场景失败日志](../artifacts/s1-intent/r1-frozen-regression.log#L695)。修复后，显式点击沿用「浏览全部模型」的来源初始化。已有来源时保留其范围，未选择来源且可加载账号时使用全部账号，并将搜索词带入目录。常规目录切换维持原流程。

让用户先选来源再搜索会增加一次操作。复用现有初始化只影响显式的搜索动作，也避免重建一套来源选择规则。实测筛选期间报价读取为零，点击后读取一次，目录搜索框值为 `test/new`。打开再关闭来源选择器和直接收藏仍不会触发报价读取。如果显式目录搜索的默认范围将来与浏览目录分开，再重审这处复用。

![英文窄屏筛选空态前后对照](../artifacts/s1-intent/final/review-compare-en-filter-390.png)

![中文窄屏目录搜索已带入搜索词](../artifacts/s1-intent/final/zh-CN-catalog-search-390.png)

在同一受控账号下，修复前从收藏筛选输入 `test/new` 并点击「在目录中查找」，首次进入目录时无已选来源，停在来源提示，搜索框未出现。见 [原场景失败日志](../artifacts/s1-intent/r1-frozen-regression.log#L695)。修复后，显式点击沿用「浏览全部模型」的来源初始化。已有来源时保留其范围，未选择来源且可加载账号时使用全部账号，并将搜索词带入目录。常规目录切换维持原流程。

让用户先选来源再搜索会增加一次操作。复用现有初始化只影响显式的搜索动作，也避免重建一套来源选择规则。实测筛选期间报价读取为零，点击后读取一次，目录搜索框值为 `test/new`。打开再关闭来源选择器和直接收藏仍不会触发报价读取。如果显式目录搜索的默认范围将来与浏览目录分开，再重审这处复用。

![英文窄屏筛选空态前后对照](../artifacts/s1-intent/final/review-compare-en-filter-390.png)

![中文窄屏目录搜索已带入搜索词](../artifacts/s1-intent/final/zh-CN-catalog-search-390.png)

## 保存与后续操作的时序

关键事件为发起保存、用户修改筛选并选择其他收藏、保存落盘及回调。旧版无条件在回调中清空筛选并选中保存目标，晚到的完成事件覆盖新意图。

修复在新增或改 ID 发起时解除旧筛选，完成时仅当该界面选择意图仍有效才选中新 ID。后续筛选、收藏选择或目录跳转会使旧选择意图失效。存储写入继续完成，保留已请求的收藏更改。

比较过等待期间禁止操作的方案，会增加等待与交互限制。当前方案只增加一个界面意图计数，保持现有写入、恢复和重试流程，没有等待时间启发式或额外重试。今后增加改变选中意图的入口时须一并考虑失效规则。

同入口、同目标 `changed-id`、同后续筛选 `Other`，用真实扩展写锁控制两序。修改 ID 后通过现有关闭按钮离开等待弹窗，再操作收藏。

| 操作 | 实际顺序 | 修复前 | 最终版本实测结果 |
|---|---|---|---|
| 直接收藏 | 保存完成，再筛选并选择 Other | 通过 | Other 选中、筛选保留、新增 ID 已落盘 |
| 直接收藏 | 先筛选并选择 Other，再完成保存 | 筛选被清空 | Other 选中、筛选保留、新增 ID 已落盘 |
| 改 ID | 保存完成，再筛选并选择 Other | 通过 | Other 选中、筛选保留、ID 替换已落盘 |
| 改 ID | 先筛选并选择 Other，再完成保存 | 筛选被清空 | Other 选中、筛选保留、ID 替换已落盘 |

修复前实测见 [两序日志](../artifacts/s1-intent/r1-baseline-confirmed.log)，保存先完成两例通过，后完成两例失败。组件红灯见 [原实现回归](../artifacts/s1-intent/r1-red-unit.log)。修复后的每例还检查偏好 ID、工作台 ID 与页面重载后的保存结果。

原有 `response,switch`、`switch,response`、`catalog,price`、`price,catalog` 时序回归继续保留。

## 验证与收尾

本轮最终回归已完成。完整收藏 Chromium 回归为 **115 passed, 1 skipped**（构建 setup 按既有构建复用流程跳过），日志见 [r1-resume-regression.log](../artifacts/s1-intent/r1-resume-regression.log)。16 项意图矩阵为 **16 passed, 1 skipped**（同样仅跳过构建 setup），日志见 [r1-resume-matrix.log](../artifacts/s1-intent/r1-resume-matrix.log)。聚焦目录搜索及构建共 **2 passed**，见 [r1-resume-focused.log](../artifacts/s1-intent/r1-resume-focused.log)。组件测试为 **95 passed**，见 [r1-final-unit.log](../artifacts/s1-intent/r1-final-unit.log)。TypeScript 检查通过，见 [r1-final-compile.log](../artifacts/s1-intent/r1-final-compile.log)。

Chromium 使用 Playwright 临时隔离配置与 remote-debugging-pipe，没有 TCP 调试端口。工作区、启动时间、配置目录、PID 和命令行见 [本轮浏览器生命周期](../artifacts/s1-intent/r1-resume-browser-lifecycle.jsonl)，最终检查记录显示 `remainingBrowserPids: []`、`listening: []`，见该文件末行。运行器正常 context.close，独占实例已关闭。

SHOTS 未设置或为空时默认使用 `.scratch/model-list-hub-enhancement/artifacts/s1-intent/final`，不再生成根目录 `undefined/`。既有无关文件与 `undefined/` 均保留。本轮未建临时检出，未借用依赖。

有效目录未包含请求模型与请求失败可能沿用现有加载器的空结果表示。本轮保留中性的未找到报价说明，没有声称提供方确认不支持该模型。
