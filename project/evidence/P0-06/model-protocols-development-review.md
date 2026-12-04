# 模型 API 协议选择开发与复核

日期：2026-12-02。执行与复核：Codex（同一 Agent）；Windows、Node v24.13.1、pnpm 11.28.5、Edge 157.0.4341.60。父工作包 P0-06；工作台关联 P1-08。在上一会话未提交的协议增量上继续实施，未修改参考工程。

## 实现结果

- API 协议下拉提供 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Google Gemini、Ollama。前四项与 dsh 相同；协议与接入名称分开。官方依据及平台专用入口边界见 [协议目录](../../../docs/model-api-protocols.md)，不将五项说成全球协议总数。
- 共享协议目录贯通设置保存、读取、实际模型目录、连接测试与 Runtime。旧设置省略协议按 Chat Completions 读取，不读取即重写；旧 DeepSeek 入口保留原参数行为，通用 Chat 不发送其专属参数。
- 密钥仅同 Provider、协议和规范化地址复用；变更接入且缺少新 Key 时在本机拒绝。Ollama 可无 Key，不能继承其他接入密钥；主对话与准备流程同样接受该配置。秘密文件权限、响应不回显、超时、重定向拒绝及目录大小限制继续生效。
- Runtime 支持各协议的消息、系统提示、工具定义与结果、输出上限、JSON／SSE／NDJSON 解析及终态分类。流式内容仅展示；完整响应持久化后才执行工具，取消／截断／未知结果不自动重发。
- Responses 请求 `reasoning.encrypted_content`，Gemini 保留原始内容块与签名位置；原生状态随响应落盘，在 AgentRuntime 及助手工具续接中恢复。禁止跨协议回放。没有服务商调用 ID 的 Gemini 请求使用内部关联 ID，但不把它回传为原生 ID。
- 模型 ID 的安全字符校验扩展至冒号／斜杠，并同步准备配置、角色配置和存储请求契约；没有数据库结构迁移。模型别名允许有明确同名家族前缀的版本快照，同时记录返回模型，拒绝无关模型。
- 文档同步技术专题02／03、完整设计、使用／部署说明、实施、局部验收、OpenSpec、台账和受影响基线。正式 P0-06 状态、负责人及阶段门槛按原事实保留。

## 验证记录

原始输出位于 `project/evidence/P0-06/development/model-protocols/`。该目录的运行日志／截图按仓库规则忽略，摘要保留在本文件。

| 范围 | 结果与记录 |
| --- | --- |
| 全仓构建 | `corepack pnpm@11.28.5 build` 通过；`build-final.txt` |
| 类型检查 | `corepack pnpm@11.28.5 typecheck` 通过；`typecheck-final.txt` |
| 本次涉及源码／测试 Oxlint | `--deny-warnings` 通过；`lint-final.txt`。初次发现新增协议测试的未使用解构变量，已修正 |
| Runtime、Preparation、模型设置及相关助手回归 | `tests/runtime*.test.mjs`、`tests/preparation*.test.mjs`、两份模型设置测试、三份助手测试串行执行：98项中95通过、3项Docker条件跳过、0失败；`tests-final.txt` |
| 补充工具续接与设置浏览器 | 6/6通过：助手持久协议状态1项、模型选择／协议浏览器4项、原有设置保存1项；`targeted-final.txt` |
| OpenAPI 契约 | `node scripts/contracts.mjs --check` 通过 |
| 设计／管理／OpenSpec | 台账36个工作包／5个门槛检查通过；设计专题与完整主文一致；OpenSpec全量严格校验46/46；差异格式检查通过。最终检查见本目录 `management-final.txt`；只验证文档与记录，不代替产品验收 |

协议测试通过本机实际HTTP服务夹具校验五项路径、鉴权、模型目录、旧配置兼容、密钥边界、响应上限、终态、Unicode分片、完整工具回放、模型身份、取消／超时和未知结果不重试。新增持久化集成测试走真实SQLite／内容存储和AgentRuntime工具循环，验证Responses／Gemini原生状态从存储恢复后再发请求；助手补充检查从保存的步骤恢复状态。

浏览器使用实际React页面、本机Input API、文件存储和合成凭据，验证协议目录、切换、保存重开、无Key的Ollama、模型选择／手动回退、迟到结果丢弃与390px无横向溢出。视觉复核截图 `protocol-1440.png`／`protocol-390.png`；窄屏弹窗内部可滚动。

## 额外回归与未执行范围

扩展的既有页面／实时浏览器回归初次23项中21通过、2失败（`browser-final.txt`）。设置保存失败是旧测试仍定位已移除的菜单项；更新为当前“设置”按钮后，相关5项浏览器检查全部通过。另一个事件重连用例期望5次快照请求，实际计数为10；独立复跑仍在该断言失败（`existing-events-recheck.txt`）。本次没有修改事件客户端或放宽其断言，不能宣称完整浏览器回归通过。

3项Docker开发容器检查因未开启实际Docker验证条件跳过。未用用户真实凭据调用任何新协议服务；本机HTTP协议夹具不证明各厂商／网关／具体模型全部可用。未执行完整全仓测试、真实模型能力、企业认证、Linux／gVisor或G0～G4／人工产品验收。当前五项覆盖文本、JSON与客户端函数工具调用，其他平台专用认证、多模态和托管会话边界见协议目录。
