# 模型 API 协议选择

核实日期：2026-12-02。

模型设置提供 5 种常见的对话与工具调用协议。前 4 种与参考工程 dsh 的自定义模型 API 选项一致，另加 Ollama 原生接口。协议表示请求和响应的格式；Provider 是接入服务的名称，DeepSeek 等兼容服务可以使用同一种协议。这里的 5 种是本项目的接入范围，并非全球模型 API 协议的总数。

## 选择与地址

| 下拉选项 | 配置值 | API 地址示例 | 生成请求 | 模型列表 |
| --- | --- | --- | --- | --- |
| OpenAI Chat Completions | `openai-completions` | `https://api.openai.com/v1` | `POST /chat/completions` | `GET /models` |
| OpenAI Responses | `openai-responses` | `https://api.openai.com/v1` | `POST /responses` | `GET /models` |
| Anthropic Messages | `anthropic-messages` | `https://api.anthropic.com/v1` | `POST /messages` | `GET /models` |
| Google Gemini | `google-generative-ai` | `https://generativelanguage.googleapis.com/v1beta` | `POST /models/{model}:generateContent` | `GET /models` |
| Ollama | `ollama` | `http://localhost:11434` | `POST /api/chat` | `GET /api/tags` |

表中请求路径接在 API 地址后面；公司网关存在路径前缀时应保留该前缀。Gemini 地址需带 API 版本，Ollama 原生地址使用服务根地址。选择协议时，以服务商给出的实际接口为准，同一个模型可能通过不同网关暴露为不同协议。

OpenAI 的两种生成接口和模型目录分别见 [Chat Completions](https://developers.openai.com/api/reference/chat-completions/overview)、[Responses](https://developers.openai.com/api/reference/resources/responses/methods/create) 与 [Models](https://developers.openai.com/api/reference/resources/models)。Anthropic 路径见 [API 概览](https://platform.claude.com/docs/en/api/overview)；Gemini 路径见 [生成内容](https://aistudio.google.com/api-reference/generate-content) 和 [模型目录](https://aistudio.google.com/api-reference/models)；Ollama 路径见 [Chat](https://docs.ollama.com/api/chat) 和 [模型目录](https://docs.ollama.com/api/tags)。

模型列表是便利功能。网关未实现列表接口、权限未开放或模型不在目录时，可以手动填写模型 ID；列表成功也不代表每个模型都支持工具调用或结构化输出。

“测试连接”直接检查当前表单里的接入，无需先保存。保存后显示“已保存并生效”，后续对话立即使用新的默认模型；无需重启。正在执行的请求和工具循环使用原Provider及其凭据，已派发的准备任务和正式Run角色快照保持原配置。应用失败会与“配置已保存”分别提示，不能仅凭保存文件判断当前模型可用。

## 鉴权与格式差异

| 协议 | 直连鉴权 | 请求和工具调用格式 | 流式响应 |
| --- | --- | --- | --- |
| OpenAI Chat Completions | `Authorization: Bearer <key>` | `messages`；工具定义位于 `tools[].function`；结果通过 `tool_call_id` 关联 | SSE；文本与工具参数位于 `choices[].delta`；结束标记为 `[DONE]` |
| OpenAI Responses | `Authorization: Bearer <key>` | `input`、`instructions`；工具为 `function_call` / `function_call_output`；输出上限为 `max_output_tokens` | SSE；`response.*` 事件，成功结束为 `response.completed` |
| Anthropic Messages | API Key 接入使用 `x-api-key`，并发送 `anthropic-version` | 顶层 `system`；消息内容含 `text`、`tool_use`、`tool_result` 块；输出上限为 `max_tokens` | SSE；内容块的开始、增量、结束事件；整个消息由 `message_stop` 结束 |
| Google Gemini | `x-goog-api-key: <key>` | `contents[].parts`、`systemInstruction`、`functionDeclarations`、`functionCall` / `functionResponse` | `:streamGenerateContent?alt=sse`；每条数据是 `GenerateContentResponse` 分片，含 `candidates` 与结束原因 |
| Ollama | 本机服务默认无需 Key；云端使用 `Authorization: Bearer <key>` | `messages`、函数工具定义、`message.tool_calls`；生成配置在 `options` | NDJSON，逐行 JSON；最终对象含 `done: true`，不是 SSE |

上述格式依据 [OpenAI 鉴权](https://developers.openai.com/api/reference/overview)、[Responses 请求与事件](https://developers.openai.com/api/reference/resources/responses/methods/create)、[Anthropic 鉴权](https://platform.claude.com/docs/en/api/overview)、[Anthropic 流式事件](https://platform.claude.com/docs/en/build-with-claude/streaming)、[Gemini 流式接口](https://aistudio.google.com/api-reference/generate-content/stream-generate-content)、[Ollama 鉴权](https://docs.ollama.com/api/authentication) 和 [Ollama 流式格式](https://docs.ollama.com/api/streaming)。适配层必须按所选协议处理这些差异。

Anthropic 的版本头是 API 兼容约定。本项目使用 `2023-06-01`；官方另有新版本，字段可随所选版本不同而改变。例如 `2026-10-21` 移除了 `temperature`、`top_p` 和 `top_k`，不能只替换版本号而沿用全部旧参数。见 [API 版本说明](https://platform.claude.com/docs/en/api/versioning?version=2023-06-01)。

Gemini 返回的 `thoughtSignature` 是需要保留的原生元数据。发生工具调用并将模型结果放回历史时，应回传对应签名，避免部分模型在后续请求中拒绝历史；它不应当作普通文本或重新构造的参数。该字段见 [GenerateContent 的 Part 定义](https://aistudio.google.com/api-reference/generate-content/stream-generate-content)。

Responses 使用 `store: false`，同时请求 `reasoning.encrypted_content`；模型原始输出按顺序随完整响应保存，工具结果回传时带回对应加密上下文。Gemini 同样保存原始内容块、工具调用和签名，保留签名所在位置；原生接口未给调用 ID 时，内部生成的关联 ID 不会被伪装成服务商 ID 回传。流式文本只用于展示，工具仅在收到协议结束标记且完整响应持久化后执行。见 [Responses 加密上下文](https://developers.openai.com/api/reference/resources/responses/methods/create)。

Ollama 还提供 OpenAI 兼容入口。如果服务公布的是 `/v1/chat/completions`，应选择 OpenAI Chat Completions，并填写如 `http://localhost:11434/v1`；如果使用 `/api/chat`，选择 Ollama。兼容入口只承诺官方列出的能力子集，不能据此推断所有 OpenAI 功能可用。见 [Ollama OpenAI 兼容说明](https://docs.ollama.com/api/openai-compatibility)。

## 接入范围

2026-12-02 实际网关兼容记录：模型目录和连接测试成功只证明目录可读。生成流还须验证完整结束；本次实测网关在中间分片省略 `finish_reason`，并将请求别名返回为另一个安全模型名。本机 Chat 兼容接入允许这两种行为，记录请求模型和 `resolvedModel`，仍拒绝同一流内模型／ID漂移、没有明确终态或缺少 `[DONE]` 的响应。原严格 Provider 身份策略不变。官方流式结构参见 [Chat Completions streaming events](https://developers.openai.com/api/reference/resources/chat/subresources/completions/streaming-events)；省略字段和网关别名是本次实测兼容行为。

输入框底部模型选择使用当前接入目录，选择按对话和草稿保留，发送时固定模型及接入版本；它不会修改设置中的默认模型。接入配置变化后需重新选择，原未知请求继续通过原键核实。

本次范围为文本、JSON 输出与客户端函数工具调用的接口适配。协议选项不等于任意模型的全部功能承诺；多模态、实时音视频、服务端内置工具、推理等级和平台托管会话需按各自能力继续实现与验证。某项协议的离线测试通过，也不能代替真实服务、真实凭据和具体模型的联调记录。

以下独立接口或平台接入未作为本次新增下拉项：

- **Amazon Bedrock Converse / ConverseStream** 使用独立请求和流格式，涉及区域与 IAM 权限。本项目未实现该专用适配。Bedrock 也支持 Bearer API Key，不能将它概括为“只能 SigV4 签名”。见 [Converse](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html) 和 [Bedrock API Key](https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys.html)。
- **Google Cloud Vertex AI 的平台接入** 涉及项目、位置、平台端点及相应凭据配置，本项目未新增该配置与凭据管理。Gemini 内容格式相似不代表平台入口、鉴权与路由已全部支持。见 [Google Cloud 生成内容接口](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/model-reference/inference)。
- **Azure 平台专属接入** 存在资源、部署、鉴权及接口版本差异，本项目未新增 Azure 部署与凭据管理。旧版接口的 `api-version` 与新 v1 入口不能混为一谈；若服务明确提供受支持的 OpenAI 兼容入口，应按该入口文档选择对应协议。见 [Azure OpenAI 接口与鉴权说明](https://learn.microsoft.com/en-us/azure/foundry-classic/openai/how-to/switching-endpoints)。
- **Google Gemini Interactions API** 是另一个接口，使用 `/v1beta/interactions`，请求与状态管理方式不同于本次的 `generateContent`。当前 Google 示例已介绍 Interactions，不能把“Google Gemini”选项理解为同时覆盖该接口。见 [Google 文本生成示例](https://aistudio.google.com/docs/text-generation) 和 [Interactions 的签名管理说明](https://aistudio.google.com/docs/thought-signatures)。

后续增加协议时，应同时补齐目录、地址规则、鉴权、模型发现、请求转换、工具回放、JSON 与流式响应解析以及异常测试，再开放选择项。

## dsh 参考依据

只读参考工程 `D:/yms/AI/deepseek-harness` 的以下文件用于核对交互与协议目录，未修改参考工程：

- `docs/user/guide/providers.zh.md` 的“添加自定义模型 API”说明列出前 4 种。
- `packages/client/ui-settings-models/src/client/protocol-label.ts` 提供对应显示名称。
- `packages/llm/llm-pi-ai/src/provider.ts` 的 `PROTOCOLS` 实现表同为前 4 种。
- `packages/client/ui-model-selection/src/client/ModelSelect.tsx` 与对应样式用于参考输入区紧凑按钮、向上展开、搜索和选中标记；本项目保留单个已配置接入的交互范围。

本项目目录契约维护在 `packages/contracts/src/model-endpoint.ts`，界面与服务端共用该目录。
