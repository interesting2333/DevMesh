## Context

模型接入原本只由服务器配置决定；工作台需要“更多 → 设置”入口。当前预览为单机本地运行，没有企业密钥托管。

## Goals / Non-Goals

**Goals**
- 工作台可保存 Provider／Endpoint／模型 ID／API Key，并测试连接。
- Key 只落本机 0600 文件；接口不回显；错误信息不含 Key。
- 保存后立即将设置应用到后续对话和新准备请求；正在执行的请求继续使用已冻结的配置。

**Non-Goals**
- 不做多用户管理员权限、密钥托管服务或密钥轮换。
- 不改变当前 Run 已冻结的角色快照，不在同一对话处理／工具循环中途替换 Provider；正式 Run 角色调整仍由既有配置流程处理。
- 不宣称真实模型链路已验收。

## Decisions

1. **本地操作者边界**：设置 API 要求已认证的本机身份，不绑定项目；单机预览视为本地操作者。多租户管理员隔离后续再做。
2. **文件存储**：`<dataRoot>/settings/model.json`（非秘密）与 `model-secret.json`（0600）；目录 0700；原子写。
3. **校验**：Endpoint 必须 https，或 http 且主机为 127.0.0.1／localhost；拒绝凭据、query、hash；模型 ID 限安全字符；Key 长度 1–500。
4. **测试连接**：当前表单可直接按协议读取模型目录；缺省请求体时测试已有配置。6 秒超时，只返回状态码与分类，不回显 Key。
5. **UI**：侧边栏底部“更多”→“设置”打开弹窗；保存与测试都有明确状态；未保存前不改变运行时。
6. **生效**：平台启动读取 settings，保存时立即选择默认 Provider；预览启动器提供内置 A2A 准备配置。凭据只交给 Provider，应用失败与文件保存分别反馈，不伪造可用。
7. **文档**：`design/02` 增补模型接入设置与密钥边界，`design/03` 增补设置入口/API，实施文档记录离线实现与边界；三份基线更新。
8. **模型发现**：`POST /settings/model:models` 使用表单中的 Provider / Endpoint / 可选 Key 请求其 `/models`；缺省 Key 仅允许同 Provider 且同规范化 Endpoint 的已有凭据。发现不要求先选模型，不保存配置。只返回去重后的受限模型 ID 和状态分类，不透传服务商错误；6 秒超时、1 MiB 响应上限，禁止重定向。
9. **模型选择**：已配置接入打开时自动读取模型列表，也可明确刷新。下拉框保留当前模型，可切换到手动输入；不预设服务商可用模型。Provider / Endpoint / Key 改变或弹窗关闭即中止并使旧结果失效。选择后仍需明确保存，保存后立即用于后续请求。
10. **兼容性**：列表和保存复用 Runtime 的独立 `modelId` 校验，支持冒号／斜杠；Provider和工具身份仍用 `opaqueKey`。最多返回1000个去重有效ID，无数据库迁移，既有设置保持可读。

## Risks / Trade-offs

- 本机文件不是密钥托管 → 依赖文件权限与单机边界，已在文档声明。
- 自动接入 Runtime 依赖 A2A 内置 manifest 与端点可用 → 失败回退并提示，不假报成功。

## Migration Plan

无数据库迁移；设置文件缺失即未配置。

## API protocol selection (2026-12-02)

父工作包 P0-06（协议／设置）和 P1-08（工作台）；本轮开发责任 Codex，正式状态与阶段门槛保持。dsh 自定义接入有四项：openai-completions、openai-responses、anthropic-messages、google-generative-ai；本次并补 Ollama 原生协议，总共五项。厂商兼容接口归对应协议，不声称穷尽全球 API。

- Provider 保留为接入名称；新增 API 协议下拉，用共享枚举校验，协议贯通保存、读取、模型发现、连接测试与 Runtime。旧文件／旧 API 省略协议时按 openai-completions 处理，不读取即重写文件。
- 各协议独立转换消息、系统提示、工具定义／结果、JSON 输出与完成原因。保留完整最终工具参数才执行、流式片段只展示、取消／超时／响应大小限制及未知结果不重试。OpenAI 兼容请求不携带 DeepSeek 专属字段，旧 DeepSeek 适配保持兼容。
- Responses 请求加密上下文并按顺序保存原生输出；Gemini 保存原生内容块和签名位置。两类协议的 `protocolState` 随完整响应持久化，在 Runtime 和助手工具续接中恢复；不得跨协议回放，不将密文／思考块作为普通文本展示。Gemini 未返回原生调用 ID 时，内部关联 ID 只用于本地工具匹配。
- OpenAI 两项用 Bearer + /models；Anthropic 用 x-api-key、anthropic-version + /models；Gemini 用 x-goog-api-key + /models，读取 models[].name 并移除 models/；Ollama 用 /api/tags 和 /api/chat，本机可无 Key。服务端连接测试沿用只读目录连通性语义，不代表推理／工具能力验证。
- 密钥复用要求同 Provider、同协议、同规范化 Endpoint；save 与 discovery 一致，变更接入须填新 Key；Ollama 无 Key 仅表示无需凭据，不能继承其他接入密钥。协议切换中止旧发现并丢弃迟到结果；不自动覆盖用户地址／模型。
- 为兼容 Ollama 标签、OpenRouter 等模型名，单独 modelId 校验允许 1～128 个安全 ASCII 字符（字母／数字开头，后续字母、数字、点、下划线、连字符、冒号、斜杠）；Provider／工具／操作身份仍用 opaqueKey。模型名放入 URL 时编码。
- 保存后更新默认选择，已在途处理保持原模型；无新增依赖／数据库迁移，凭据只落本机。官方协议证据、测试结果与尚未验证的真实服务记录在开发复核中。

## Live settings and draft probes (2026-12-02)

用户明确要求参考 dsh 保存即用；以下设计覆盖主对话入口和Provider切换。

- 根因已复现：服务商目录返回 HTTP 200 和9个模型，主对话客户端将设置 POST 错按业务命令 HTTP 202 校验，丢弃成功结果；测试按钮又只接受已有配置。设置的同步 POST 必须按200校验，业务命令状态约定保持。
- 测试连接接受未保存的 Provider／协议／地址／Key，省略请求体时兼容测试已有配置。沿用只读模型目录探测，显示明确的HTTP／超时／网络分类，不回显上游正文或密钥，也不写文件。
- 目录与连接测试共用凭据解析和受限传输；无须先保存或提供模型。测试按钮依表单接入是否完整启用，列表失败继续支持手动模型ID。
- 平台提供本机默认模型选择器，启动读已有设置；首次启动无模型也能在保存后创建Provider。每次保存完整写入后，提交新Provider及其独立凭据闭包，返回实际应用状态。API串行保存／应用防止并发覆盖顺序倒置；失败不伪报生效，已有Provider保持可用。
- 保存生成非秘密revision，并将密钥文件绑定同一revision；默认Provider使用该revision的稳定credentialRef。重启且设置未变时仍可定位相同快照；半写入或配置／密钥revision不一致时不读取为有效接入。旧文件无revision时继续兼容读取。
- 对话处理开始即选定Provider，理解请求及其后续助手工具循环固定同一实例；后续对话使用新选择。恢复读取原请求的Provider快照，不能把旧原生上下文发给新协议／凭据。准备任务的新派发使用最新默认Provider，已派发任务按冻结profileHash找原实例；已冻结Run角色快照不改写。
- 页面保存成功后显示“已保存并生效”，刷新模型可用状态；应用失败或独立API宿主未提供运行时适配时明确显示实际状态，不再建议重启来掩盖未应用。开发验证需覆盖真正的主对话入口、首次配置和同进程切换；dsh工程只读参考。

## Composer model choice and gateway compatibility (2026-12-02)

- 真实网关在非终态分片省略finish_reason，并把请求别名deepseek-v4.1-flash报告为deepseek/deepseek-flash。允许非终态省略字段，但仍要求明确完成原因与DONE；同一流的请求ID／报告模型必须稳定。本机已配置的兼容网关使用显式reported模型身份策略，校验有界安全模型名，记录resolvedModel，不把报告别名当作配置变更；默认和旧Provider严格校验保持。
- 输入框底部采用dsh的紧凑模型按钮、向上展开目录、搜索与选中标记，紧邻工作模式和发送；窄屏允许控制行换行，不遮挡正文或发送。目录取当前已配置接入，不把服务商名称当协议；模型列表失败可刷新或前往设置，不自动覆盖选择。
- 选择为对话／草稿级别，不写全局模型配置。conversationInput新增可选modelSelection（model、connectionRevision）；null表示跟随默认，旧消息省略字段继承该对话既有选择或默认。IndexedDB草稿及原发送信封保留该值，失败／重试不得替换已固定选择。
- 增加独立conversation_model_selections表，按conversationId／inputRevision不可变记录选择，兼容暂停后恢复和重启；历史消息及Run不改写。API先核实主体／会话写权限，再核实当前连接版本；已有幂等回执重放仍查询原操作。Runtime按已接收选择解析原连接版本的Provider，单轮及工具循环固定同一实例；不能把旧选择静默套到新Key或新地址。
- 真实生成复验仅使用最小问候，新的验证会话不重发用户历史未知请求；错误正文提供可理解的下一步，原未知状态继续保留。
