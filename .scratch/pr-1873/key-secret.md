# Qulink 积分密钥再次查看

2026-12-17 · 基线 `a9644bcafd` · [官网积分密钥页](https://qulink.cyou/points/account?tab=keys)

**Qulink 支持重复查看完整密钥。** 本次授权账号没有 `secretAvailable: false` 的真实条目，无法判断服务端对这种条目是否也会返回明文。保留逐条判断。不能把受控列表中禁用的按钮当成服务端拒绝的证据。

## 官网与接口

在 Edge 已登录会话核对 `/api/dist/user/self` 身份。原有一把停用的积分密钥，列表标记为 `true`，查看按钮可用。未读取其明文。

在官网同源页面用新建的临时密钥验证。每次读取先取 `GET /api/points/wallets` 返回的预览令牌，再带 `x-preview-token`、`New-Api-User`、对应的 `keyId` 和新的 `operationId` 发起 `POST /api/points/key-secret`。仅在内存中比较明文。

| 场景 | 真实观测 |
| --- | --- |
| 全平台自动路由 | 新建后、首次查看后和停用后，`GET /api/points/keys` 中的标记均为布尔值 `true`。启用时两次、停用后一次均返回 HTTP 200，`success`、`data.existing` 均为 `true`，`data.keyId` 匹配，三次 `data.secret` 相同。 |
| 固定线路 | 创建结果和两次列表读取均为 `true`。两次查看均返回 HTTP 200，ID 匹配，完整值与创建响应的 `result.key` 一致。列表不含该字段。 |

首轮探针误把创建响应的字符串 `result.key` 当成对象，未进入查看步骤。改用列表中唯一新增的临时密钥，并在固定线路复核 `result.id`。包含首轮在内，共创建并删除三把测试密钥，逐轮回读确认原有 ID、名称、启用状态、可查看标记和掩码一致。未发起推理。

## 如何解读 false

官网加载的 `PointsAccount-CwL7iS5_.js` 在列表按钮上判断 `t.secretAvailable === false`。同一页面仅替换列表响应，钱包就绪时，`true` 和缺少字段的按钮可用，`false` 的按钮禁用。官网创建回调则按合法的 `free:` ID 和资产类型直接请求明文，不检查该标记。此次未观察到新建后标记为 `false` 的情况。

[解析器](../../src/services/apiService/newApiFamily/variants/qulinkKeys.ts)保留布尔值，缺失时为 `undefined`。[解析完整值](../../src/services/apiAdapters/newApi/keys/qulinkResources.ts)时重新读取列表，只有明确为 `false` 才按该标记跳过请求。已有精确本地关联可从本地取得值，不能据此推断远端支持。停用影响调用资格，与能否查看是两个条件。

若出现授权的真实 `false` 样本，需在同一身份、同一 ID 下记录读取前后的真实标记及接口结果。只有成功返回匹配 ID 的完整值才能证明存在例外。替换前端列表不会改变服务器保存的密钥状态。

[适配器测试](../../tests/services/apiAdapters/newApi/qulinkKeys.test.ts)覆盖显式可查看时重复获取、停用后获取、缺失标记、明确不可查看及响应 ID 不符。
