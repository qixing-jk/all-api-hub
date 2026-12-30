# 导出 API 凭据到 Cherry Studio

> 从 All API Hub 导出已保存的服务商地址和 API 密钥，在 Cherry Studio 桌面端添加模型并开始对话。

本文以支持 OpenAI Chat Completions 的服务为例，界面和步骤基于 All API Hub 4.17.0 与 Cherry Studio 2.2.12。截图中的 Lab Qwen 是本地示例，请使用自己的服务商地址和密钥。测试、检测和对话可能消耗额度。

## 开始之前

在同一台电脑上[安装 All API Hub](./get-started.md)和 Cherry Studio 桌面端，并准备好服务商提供的 Base URL 和 API 密钥。

## 保存并测试 API 凭据

1. 打开 All API Hub 设置，在左侧进入[**API 凭据库**](./api-credential-profiles.md)。已有凭据可以直接复用。需要新建时，点击 **添加 API 凭据**，填写名称，选择 **OpenAI 兼容**，输入 Base URL 和密钥后保存。
2. 在凭据卡片上点击 **测试 API**。运行 **模型列表**，选中想用的模型，再运行 **文本生成**。记下能正常回复的模型，稍后在 Cherry Studio 中添加。

如果返回 `401`，关闭测试窗口，编辑凭据，核对密钥、Base URL 和接口类型，保存后重试。

## 导入到 Cherry Studio

::: warning 导入链接含有 API 密钥
只允许你信任的 Cherry Studio 桌面端打开导入链接。不要把链接贴到聊天、日志或问题反馈中。
:::

1. 点击同一张凭据卡片右下方的 **导出** 图标（向上箭头），在 **聊天客户端** 下选择 **在 Cherry Studio 中使用**。

   ![API 凭据卡片的导出菜单，聊天客户端下的第一项是在 Cherry Studio 中使用](./static/image/export-to-cherry-studio/all-api-hub-export-menu.png)

2. 如果浏览器询问是否打开 Cherry Studio，允许本次打开。
3. 在 Cherry Studio 中核对 **服务商名称**、**服务商 ID** 和 **基础 URL**，确认密钥会发往预期地址后点击 **添加**。如果在浏览器或 Cherry Studio 中取消，可以回到凭据卡片重新导出。

::: tip 已存在相同 ID 的服务商
默认选中的 **合并** 会添加密钥并保留原来的名称和端点。**替换** 会用导入的值覆盖名称和端点。如果想创建独立的服务商，可以修改 **服务商 ID**。如果使用新密钥或改为新的服务商 ID，点击 **添加**。如果该服务商已有相同密钥，点击 **确认**。

如果已存在相同密钥且 **确认** 不可用，点击 **取消**，继续使用已有服务商。
:::

## 添加模型并试聊

1. 在 Cherry Studio 中打开 **设置 → 模型服务**，选择刚导入的服务商。新建服务商使用 OpenAI Chat Completions，密钥已保存，模型列表仍为空。

   ![Cherry Studio 中的 Lab Qwen 服务商，密钥已保存，空的模型列表旁有同步模型按钮](./static/image/export-to-cherry-studio/all-api-hub-provider-zh.webp)

2. 点击 **同步模型**，找到刚才测试过的模型，点击对应行的 **+**，然后关闭列表。如果服务商不提供模型列表，可点击 **同步模型** 旁的 **+**，根据表单填写服务商提供的模型 ID 等信息。
3. 如果右上角的服务商开关仍处于关闭状态，打开它。点击 **检测**，核对模型后点击 **开始**，等待显示“连接成功”。
4. 回到聊天，在输入框下方点击模型名称或 **选择模型**，从刚导入的服务商下选择模型。发送“只回复 OK”，检查是否收到回复。

## 常见问题

### 浏览器没有打开 Cherry Studio

确认已安装桌面端，浏览器允许打开 `cherrystudio://` 协议。可以先手动启动 Cherry Studio，再回到 All API Hub 重试。如果仍无法打开，可参照 Cherry Studio 的[自定义服务商指南](https://cherryai.com.cn/docs/zh-cn/pre-basic/providers/zi-ding-yi-fu-wu-shang/)，手动填写服务商地址和密钥，然后按上面的步骤添加模型。

### 检测成功后，聊天仍提示登录 CherryAI

检查聊天输入框下方选中的模型。如果选到了 CherryAI 的内置模型，切换到导入的服务商下的模型。以图中的本地示例为例，应选择 Lab Qwen 下的 Qwen2.5 0.5b Instruct。

## 相关文档

- [API 凭据库](./api-credential-profiles.md)
- [快速导出站点配置](./quick-export.md)
