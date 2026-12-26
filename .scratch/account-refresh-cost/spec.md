# 批量刷新读写与排队顺序

基线 696e8632cb。复核 S0 的 10 / 100 个合成账号，使用生产构建和独立临时 Chromium。测试入口为批量刷新返回值、实际扩展存储读写与账号管理页完整反馈。保护并发上限、停用、编辑和删除、单账号失败、历史余额及过期请求。本地验收日志与截图位于各次运行的 artifacts 目录，仅保存在测试机。

## 复跑

在同一依赖版本下，分别在基线与当前版本运行 `pnpm build`，将两个 chrome-mv3 目录保存在独立位置。按 e2e/README.md 安装 Chromium。在当前树用 PowerShell 分别指定两份生产构建。使用独立运行名保存每轮结果。

```powershell
$d = '.scratch/account-refresh-cost'
$env:S1_BUILD = (Resolve-Path .output/chrome-mv3).Path
$env:S1_RUN = Get-Date -Format yyyyMMddHHmmss
$env:S1_MODE = 'baseline'
$env:S1_DISTRIBUTED = '0'
pnpm exec playwright test -c "$d/config.ts" -g 'profile 100'
```

- baseline 从账号管理页刷新到成功反馈后两帧，probe 额外包装页面存储和 JSON、克隆计数。每个案例单独启动临时配置。S1_DISTRIBUTED 为 1 时每账号独立模拟站点，避免共享站点限流队列。两种拓扑应各自在同输入下前后对比。
- 设置 S1_MODE 为 race，S1_DISTRIBUTED 为 1，选择 `-g 'profile 10$'`，在所有请求发出后由第二个页面在账号锁内模拟编辑、停用与删除。验证可见反馈与历史记录。
- 页面样本在 artifacts 下相应的 samples.jsonl，wall、task、js、long 单位毫秒，busy 为整机 CPU 忙碌百分比。CDP 指标不代表扩展独占 CPU。主机高负载与后台历史请求影响比较，不应直接用单次运行做速度承诺。
- S0 测试构建关闭生产站点限流。生产同站 100 账号等待约 225 秒，首轮 90 秒超时后延长测量窗口。早期候选 生产版同站探针解析 664 → 504 次，写入 200 → 169 次，多站 659 → 440 次及 200 → 54 次。仅统计到成功反馈。未修改限流、站点请求、历史写入策略或 UI。

## 先排队停用，再进入刷新

用上方 S1_BUILD、S1_RUN 逐版运行 `pnpm exec playwright test -c "$d/config.ts" -g 'queued disable' --repeat-each=2`。在两个账号管理页分别点击刷新与停用。用浏览器锁控制先后，确认停用已排队，随后放行较慢账号，最后解除存储等待。观察请求、同步时间、刷新序号、余额历史与结果提示。服务层测试为 `pnpm exec vitest run tests/services/accounts/accountStorage/batchRefreshStorage.test.ts -t "skips a late"`。

696e8632cb 与修正版均跳过该账号。曾尝试合并已在等待浏览器锁的写入，结果两次均多发两个请求并记入历史。修正只合并仍在本地队尾、尚未申请浏览器锁的刷新。

## 验收边界

同一轮只共享尚未开始的读取。序号申请和结果提交分别在账号锁内重读，失败时允许序号出现空缺。单个站点异常或无效余额数据只影响该账号。共享存储操作失败可能影响整组。用 `batchRefreshStorage.test.ts` 分别模拟六个账号共同申请序号和共同写回时的整包写入失败，前者不发请求，后者已发请求，均不推进同步时间，下一次批量刷新可恢复。没有新增重试。

2026-12-26 在 b1f6ffc223 上验证优化后的生产构建。100 个合成账号共用站点，另一个页面在首个个人信息请求后输入、清空、滚动，再切回刷新页。弹窗、侧栏、管理页各跑一轮。切回后 120 秒三轮均只完成 64 个个人信息和 64 个统计请求。点击后约 223 秒才显示全成功提示，约 4 秒后消失。复测要从点击前持续监听所有完成提示、记录失败请求，并给生产限流留足时间。旧测试只等待 120 秒，不能判断旧样本的最终结果。
