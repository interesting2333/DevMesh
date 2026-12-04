# 03 API 契约与工作台交互

适用版本：V1.1。业务与维护 API 路径以 `/api/v1` 为前缀；§8 单独列出的对外 A2A／Card 路由使用完整根路径。以下是首版业务契约，编码时转成 OpenAPI 与 Zod schema；不宣称已有服务可调用。A2A 协议请求不套用业务 REST 的响应 envelope。

## 1. 命令通用契约

客户端对每次用户动作生成 UUID `Idempotency-Key`，先存本地操作记录再发送；重发沿用原键。服务按 `(principalId, scopeId, key)` 去重，并保存规范请求哈希。同键不同参数返回 `409 IDEMPOTENCY_KEY_REUSED`。scopeId 为项目 ID；首次创建使用用户创建命名空间。操作键在项目记录保留期内不删除；离线草稿不包含服务密钥。

修改已有版本化资源必须传 `If-Match: "r17"`，业务载荷还要带所确认的内容版本。缺失前置条件返回 428；CAS 不匹配返回 412；内容已失效返回 409。校验顺序为认证→资源权限→原操作去重查询→新操作版本／状态校验：已成功请求的重发应返回原结果，不因现在版本增加而变成失败。

项目名称 1～80 字、任务标题 1～120 字；创建时可由平台生成，不作为提交需求的前置步骤。正文和名称按 Unicode code point 计数，不使用 JavaScript UTF-16 length 误算；超限仍保留输入。

返回约定：纯查询 200；单事务创建完成 201；已持久受理但需后台处理 202；非法字段 422；资源不向该用户公开时 404；权限不足但可知资源存在时 403；资源冲突 409；限流 429。502/503 不代表操作一定没有发生，客户端先查询原键。首版 JSON 请求上限 256 KiB，附件走独立流式上传。

```json
{
  "operationId": "op_01",
  "status": "ACCEPTED",
  "resource": { "projectId": "prj_01", "runId": "run_01", "revision": 18 },
  "links": { "operation": "/api/v1/operations/op_01" }
}
```

```json
{
  "error": {
    "code": "PLAN_SUPERSEDED",
    "message": "计划已经更新，请检查第 4 版后再确认。",
    "requestId": "req_01",
    "retryable": false,
    "details": { "submittedRevision": 3, "currentRevision": 4, "changedWorkIds": ["work_03"] }
  }
}
```

`GET /operations/{id}` 返回 ACCEPTED／RUNNING／WAITING／SUCCEEDED／FAILED／OUTCOME_UNKNOWN，包含已完成阶段、缺项、最近核实时间和可用动作。`GET /operations/lookup?scopeId=...&key=...` 用于“首个响应丢失，还不知道 operationId”；它仍检查主体权限。查询结果不存在只说明当前无持久记录，客户端可用原键再次发送，不能换键创建。

## 2. 请求、校验与落库边界

| 路径与方法 | 必填业务字段 | 条件、持久效果及返回 |
| --- | --- | --- |
| POST /attachments | multipart file、clientAttachmentId | 每文件独立 operation；流式大小／UTF-8／内容校验；返回 attachmentId、READY 或 FAILED |
| POST /projects | initialRequest.text、attachmentIds、clientDraftId | 同事务建 Project、UserTask、Run、输入与理解 operation；201；初始名称可自动生成 |
| POST /projects/{id}/tasks | kind、goal、attachmentIds、baseAcceptedReleaseId | 无活动 run；起点必须匹配当前接受版本；冲突返回 ACTIVE_RUN_EXISTS 并指向该 run；新目标草稿不覆盖它 |
| GET /projects/{id}/workspace | runId 可选 | 返回单一上下文快照、eventCursor、权限和允许动作；必须区分 current／history |
| POST /runs/{id}/messages | text、attachmentIds、clientMessageId、intentHint 可选 | 消息先持久化，意图判断异步；查询／解释不产生变更应用 |
| POST /runs/{id}/questions:answer | answers[{questionId,questionRevision,value}] | 仅提交已答项；全批校验后事务保存；返回 interpretationOperationId；不自动恢复暂停 |
| POST /runs/{id}/understanding:retry | failedInterpretationOperationId | 使用已保存答案重试解释；不复制回答、不增加回答介入数 |
| POST /runs/{id}/plans/{revision}:confirm | requirementRevision、reviewHash | 仅当前可确认计划；CAS 保存确认；OPEN 时发执行事件，PAUSED 时只保存确认 |
| POST /runs/{id}/plans/{revision}:feedback | text、workIds 可选 | 原计划立即标需修订、不可再确认；反馈落库后异步规划；保留反馈草稿 |
| POST /runs/{id}/changes | proposedText、sourceMessageId | 创建 proposal 和分析作业，不修改有效需求 |
| POST /changes/{id}:decide | action=confirm/reject、analysisId、basisHash | 串行队列、依据有效；confirm 202 并进入冻结／应用，reject 200 保留原范围 |
| POST /conflicts/{id}:decide | optionRevision、basisHash、optionId 或 rejectAllReason | 同 basis 只能一项有效决定；保存后应用与复验单独跟踪 |
| POST /runs/{id}:pause | reason 可选 | 关闭准入、epoch 递增、保存停止目标；202 返回 controlOperationId |
| POST /runs/{id}:resume | controlRevision、recoveryReviewHash | 必须已暂停且核实完成；通过时重新开放；否则 409 返回缺失材料或未知作业 |
| POST /runs/{id}:cancel | impactReviewHash | 影响摘要有效；进入不可撤销取消流程；202 |
| POST /works/{id}:retry | runId、failedAttemptId、retryReviewHash | 失败明确、无未知写入、输入有效、预算许可；新 attempt；暂停时只登记待恢复重试意图 |
| GET /runs/{id}/redo-review | 无 | 返回最新确认需求、原始代码起点、全部重做范围、阻塞条件和 reviewHash |
| POST /runs/{id}:redo | redoReviewHash | 绑定整个 UserTask；安全停止后创建关联 run；202；重复提交查询同一 redo operation |
| GET /runs/{id}/delivery-review | candidateId | 返回逐需求检查、证据、数据方案、接受条件和 reviewHash |
| POST /candidates/{id}/manual-checks | checkId、checkRevision、result、note、evidenceRefs | 人工结论独立保存；只能记录适用候选的检查，不改自动报告 |
| POST /candidates/{id}:return | requirementId、problem、evidenceRefs | 原范围缺陷走修复；新增目标先生成变更提案；允许用户纠正分类 |
| POST /candidates/{id}:accept | runId、candidateRevision、manifestHash、reviewHash、dataPlanHash、expectedAcceptedReleaseId、preparationOperationId／requestHash、expectedPreparationRevision／expectedObservationSequence、proofHash、confirmation=ACCEPT_RELEASE | 独立准备完成后实际复核冻结材料字节并执行T5；202的SUCCEEDED回执固定ACCEPTED及当时PENDING，发布另查；原键正文恢复先于新版本／配置检查 |
| POST /previews/{id}:stop | previewRevision、impactReviewHash | 只停止该预览，202 跟踪真实退出；不删除代码、记录或其他实例 |
| GET /runs/{id}/previews/{previewId} | 无 | 当前成员只读查询；明确未配置／恢复中／到期状态，不返回 Runner 端点或身份凭据 |
| GET /runs/{id}/previews/{previewId}/view | 无 | 只读预览入口；受限 iframe，GET 不签发票据或接受版本 |
| POST /runs/{id}/previews/{previewId}/access | 空 JSON；准确平台 Origin | 从可信身份签发一次性预览 ticket；不接受客户端 principal 或任意目标 URL |
| GET /runs/{id}/candidates/{candidateId}/materials/{key}/download | 无 | 解析原冻结交付材料，经权限及内容复核后以 attachment 下载；不执行 HTML、不接受或重新生成 |
| POST /artifacts/{id}/exports | format、includeRefs | 独立打包 operation；失败只重试打包，不回滚接受 |
| POST /exports/{id}/download-access | 无 | 重新鉴权签发短期下载凭据；原包哈希不变、不重做研发 |
| POST /runs/{id}/replay-exports | cutoffEventSeq、includeArtifacts | 固定截止快照；可导出执行中快照，明确 incomplete |
| POST /replay-imports | uploadId | 隔离校验与登记；返回 replayId；没有运行控制能力 |
| GET /replays/{id} | cursor／filter | 只读投影，无原项目权限的资料不暴露在线地址 |
| GET /runs/{id}/configuration | 无 | 返回当时配置快照、来源、限额；敏感值不回显 |
| POST /runs/{id}/budget-adjustments | expectedBudgetRevision、newLimit、reason、reviewHash | 作为配置调整的受限入口；先暂停、审查影响并确认；保存后仍暂停；不能降低统一质量门槛 |

长表中的 `reviewHash` 均由服务端对“对象 ID、有效版本、动作及影响摘要”计算并返回。它只用于绑定审查内容，不是授权令牌；权限仍由当前身份检查。

## 3. 从输入到开始执行的完整顺序

```mermaid
sequenceDiagram
    participant U as 工作台
    participant A as 业务 API
    participant D as 数据库
    participant P as 产品与架构 Agent
    participant S as 调度器
    U->>A: 创建请求 + 原操作键
    A->>D: 项目、目标、执行、原文、理解作业同事务
    A-->>U: 同一项目与 operationId
    D-->>P: 持久队列激活需求理解
    P->>D: 有来源的理解、必要问题
    U->>A: 保存部分回答
    A->>D: 回答与解释作业同事务
    P->>D: 新理解、有效需求、计划草稿
    A-->>U: 计划摘要、范围、门槛、限制
    U->>A: 当前计划确认 + reviewHash
    A->>D: CAS 保存确认与事件
    D-->>S: PlanConfirmed
    S->>D: 准入事务校验后创建 attempt
```

需求理解与规划本身是受预算和控制门约束的准备工作，不要求先确认尚未生成的实施计划；只有只读资料访问和保存分析成果权限。仓库实施、依赖安装及执行生成代码必须等实施计划确认。这样避免“所有 Agent 都要先有计划，计划又需 Agent 才能产生”的循环依赖。

输入意图保存 `classification={kind,confidence,source,basis}`。无法确定是查询还是变更时先要求说明；即使判为变更也只产生提案。已应用的误分类通过后续更正变更处理，不删除原生效记录。

## 4. 事件与重连

平台浏览器订阅使用 `/events` WebSocket，A2A SSE 是独立连接。事件字段如下；浏览器不得根据自由文本推断状态。

```json
{
  "schemaVersion": 1,
  "eventId": "evt_1042",
  "projectId": "prj_01",
  "runId": "run_01",
  "seq": 1042,
  "type": "AttemptStateChanged",
  "occurredAt": "2026-11-10T08:00:00.000Z",
  "observedAt": "2026-11-10T08:00:00.120Z",
  "timeSource": "producer",
  "resourceRevision": 18,
  "requirementRevision": 4,
  "planRevision": 6,
  "operationId": "op_01",
  "payload": { "attemptId": "attempt_01", "state": "VERIFYING" }
}
```

1. workspace 快照在同一个数据库读事务中返回投影与最后 `seq`。
2. WebSocket 订阅 `(runId, afterSeq)`；服务先注册有界实时缓冲，再读取历史补发，合并缓冲并按 seq 去重，避免“查完历史才订阅”的缺口。
3. 客户端仅按连续 seq 推进游标；重复丢弃，缺口先补查。慢客户端队列超过配置容量时发 resync-required 并断开，不能无限积压。
4. 权限变化、项目切换或断线后重新鉴权；游标不授予访问权。历史已归档则返回新快照与保留边界，不能把缺失事件伪装成完整回放。

模型 token 增量只作临时显示，不为每个 token 分配持久领域 seq；最终消息、工具动作、控制与决定必须持久化。断线后可恢复最终消息，未保存片段显示中断；不会用片段驱动工具。持久事件与 UI 临时增量使用不同消息类型。

occurredAt 是生产者提供的发生时间，observedAt 是平台接收并登记的时间；事件排序只用 seq。生产者未提供可信时间时，occurredAt 采用观察时间并标 timeSource=observed，不伪造远端发生时间。requirementRevision／planRevision 在准备阶段允许 null；有工作归属时同时保存 workId／attemptId。序列化必填字段由事件记录或当次持久 envelope 生成，不能查询“当前 run”补上已经变化的版本。

持久事件至少包括：InputSaved、UnderstandingUpdated、QuestionAnswered、PlanPublished／Confirmed、WorkAdmitted、AttemptStateChanged、A2ATaskObserved、ToolOperationUpdated、ArtifactRegistered、ChangeApplied、DecisionSaved、ControlProgress、ConfigurationApplied、CandidateUpdated、ReleaseAccepted、PreviewStateChanged 和 ExportUpdated。每类 payload 以 type 为判别字段验证 schema，字段不兼容时增加 schemaVersion，不让消费者猜字段含义。

## 5. 前端状态归属

| 状态 | 存储与键 | 更新规则 |
| --- | --- | --- |
| 业务状态、版本、权限、允许动作 | 服务端投影；projectId/runId/resourceId | 按事件版本替换；前端不乐观显示已暂停／已接受 |
| 正文、附件状态、未提交答案 | IndexedDB；userId/projectId/runId/formId/basisRevision | 输入即增量保存；登出清理本地敏感缓存；过期草稿可参考但不自动提交 |
| 当前页签、选中工作、滚动、阅读锚点 | 每个 workspace context 独立 UI store | 业务更新不重置；返回历史前保存当前位置 |
| 提交中的键与结果查询 | IndexedDB operation journal | 刷新后先核实原操作；明确完成才清除 pending 标记 |
| 回放播放位置／速度 | replayId 专用 store | 不与真实执行 pause、resume 共用命令 |

三栏共享 `WorkspaceContext={projectId,runId,mode:live|history|imported,replayId?}`。切换先取消旧读请求和订阅；迟到响应校验 contextToken，不能写到新项目。历史与导入模式从依赖注入层不提供 CommandClient，按钮隐藏只是第二层。

会话正文和附件的服务端索引／内容提交成功后才标“已保存”；本机 IndexedDB 中未提交草稿显示为草稿。重开页面从对应 run 的已提交消息和事件续读，不能读取服务器某个 JSONL 文件来猜当前状态。服务器文件、会话导出和 Runner 日志通过授权记录 ID 访问，API 不暴露任意宿主绝对路径；底层目录约定见 [D5 §7](./05_数据与事务.md#7-本地会话与文件存储布局)。

右侧固定五页签：**概览、协作、成果、预览、记录**。理解、计划、澄清回答与计划确认位于主输出区；右侧“概览”展示状态及主区域定位，变更、冲突、收尾保留详情入口；配置与工具连接信息位于“协作”。从计划到工作到来源使用主区域内部导航栈，不连续打开多层抽屉。新事件只增加提示和未读数量；用户已在底部且未选择文字时才跟随消息滚动。

提交键处理：新旧对话输入统一 Enter 发送、Shift+Enter 换行，兼容 Ctrl／Cmd+Enter；IME composition、isComposing 与确认候选词的 keyCode 229 不发送。重复回车阻止默认行为但不再次发送；键盘发送经过与提交按钮相同的可用性检查。键盘可遍历关键待办与控制。关闭修改表单优先保存草稿；若 IndexedDB 保存失败，切项目／离开必须拦截并提供重试、继续编辑或明确放弃，不能静默丢失。非空输入应用示例先确认是否替换，示例只填文本不提交。

窄屏按左侧导航抽屉、中栏主区域、右侧全宽详情切换，顶部当前执行与待办入口常驻。取消／停止预览等确认框在真正提交前关闭不产生操作；提交受理后关闭进度面板不撤销后台作业。冲突推荐无默认选中项，“拒绝全部”必须有非空理由。不完整导入包先显示完整性说明，用户明确选择有效片段后才进入只读回放。

## 6. 状态反馈与权限

空列表、过滤无结果、加载失败、无权限、历史只读、后台待核实分别显示，不复用“暂无数据”。进度只显示真实工作数／事件时间；没有可靠估计展示未知，不能用时间流逝生成进度条。

首版使用组织 OIDC 登录、服务端 Session、HttpOnly/Secure/SameSite Cookie；开发环境可启用明确标识的本地测试身份，部署模式不得开放匿名项目写入。Cookie 写请求校验 CSRF 和 Origin；WebSocket 升级校验同源及 Session。OIDC 不可用时已存在只读会话依有效期处理，不能自动降级为管理员。

项目权限最小集合：viewer 查看授权成果；operator 提交、控制、决定、接受；owner 管理成员与项目保留配置。platform-maintainer 管理模型／MCP／Runner 连接，但不能仅因维护权限接受他人项目。每次 API、事件订阅、下载、预览入口都校验项目授权。首版是否映射企业现有角色由部署配置决定，但权限矩阵不能省略。

凭据存在部署密钥存储，业务记录只保留 credentialRef 和配置指纹。调试日志先去敏再写入；项目正文、附件和工具结果视为资料，不授予扩大权限的能力。下载响应禁止执行 HTML；Markdown 不解析原始 HTML，不允许 `javascript:` 链接。

## 7. 配置查看、连接检查与当前执行调整

### 7.1 三类配置与五种连接状态

`DeploymentDefaults` 是当前部署默认值；`RunConfigurationRevision` 是某 run 在一个生效区间使用的完整配置；`RoleSnapshot` 是具体 attempt 实际使用的角色配置。普通部署更新只影响以后创建的执行；当前 run 仅在显式调整应用成功后新增配置 revision，已有 attempt 和历史不回写。

配置视图分基础条件、执行限制、角色专业信息，包含模板、模型、A2A、MCP、工具范围、Prompt、并发、次数、时间与各类保留日期。打开当前部署比较视图只比较差异，不替换当次展示值。敏感项显示 configured/credentialRef，永不回显秘密。

| 连接展示状态 | 来源与可用范围 |
| --- | --- |
| 未配置 | 必要地址、认证引用或能力声明缺失；列出具体项 |
| 检查中 | 有 checkOperationId 和检查阶段；不覆盖最近一次结果事实 |
| 可用 | 最新检查通过并展示 checkedAt；不代表本 run 已实际调用 |
| 部分可用 | 能力列表中部分通过；只有通过且仍适用的能力可准入 |
| 不可用 | 必要检查失败、过期需重查或原能力不再兼容；阻塞消费者 |

EndpointCheck 保存配置 revision、能力／工具 schema 哈希、checkedAt、结果与原因。健康检查和实际调用记录分开。重新检查只做身份／能力发现等批准的只读动作；需要付费模型探测或实际副作用的验证使用明确的维护测试作业，不在打开配置页面时自动执行。

### 7.2 当前执行调整的状态与事务

调整对象限制为角色模型／Prompt、已批准的 A2A 端点版本和工具连接、并发／次数／时间和保留设置；模板或业务约束改变同时走需求／计划影响流程，不能借配置入口绕过范围确认。

1. 操作者提交明确的调整请求，说明对象和目标值。平台创建 adjustmentId；“暂停并分析调整”动作进入现有暂停流程。询问解释、查看比较或保存草稿不会暂停或改配置。
2. 安全暂停完成后，分析新旧差异、受影响工作、可保留成果和是否需要重新验证。维护员负责平台连接／资源的可用性配置；项目操作者负责是否将变化应用到本 run。二者权限不能互相替代。
3. 检查部署新配置与工具 schema、模型能力和配额。新限额不能低于已消耗量，不能抹除重试／修复历史；不能下调统一质量门槛或扩大为未授权工具。
4. 确认绑定 `basisConfigRevision + analysisId + diffHash + controlRevision`。重新检查仍为 PAUSED、没有未知写入、依据和维护校验仍有效。
5. 短事务新增不可变配置快照与 RunConfigurationRevision，更新有效绑定、预算 revision 和受影响 workEpoch，登记成果 held／复验要求，写 ConfigurationApplied 与操作结果。失败保留旧绑定；外部连接检查不在事务中进行。
6. 应用成功后仍 PAUSED；用户恢复时再核实必要条件。新 attempt 使用新配置，旧 attempt 保留原快照；已结束会话不伪装成使用新模型继续。

调整状态为 PROPOSED／WAITING_PAUSE／ANALYZING／WAITING_MAINTENANCE／REVIEW／APPLYING／APPLIED／REJECTED／FAILED。重复确认查原 operation；分析后配置或执行条件变化返回 CONFIG_BASIS_CHANGED，不自动套用旧确认。单纯修复同一连接的凭据且未改 endpoint／能力时登记维护审计与健康结果，不能顺带替换模型、Prompt 或工具权限。

### 7.3 补充接口

| 路径与方法 | 关键字段 | 行为 |
| --- | --- | --- |
| GET /runs/{id}/configuration?compare=deployment | 无 | 返回当次、历史 revision 与脱敏部署差异，保留配置页面位置 |
| POST /runs/{id}/configuration-exports | configRevision、format | 导出指定当次值与 Prompt；不读取当前默认值拼装历史 |
| GET /connections/{id}/status | runId | 返回授权可见的能力状态、检查时间、受影响工作 |
| POST /connections/{id}/checks | expectedConnectionRevision | 有维护权限；只读检查也记 operation，重复键复用 |
| POST /runs/{id}/configuration-adjustments | requestedChanges、reason、pauseReviewHash | 有执行控制权限；暂停并建立调整分析；202 |
| GET /configuration-adjustments/{id} | 无 | 返回阶段、差异、影响、维护缺项和允许操作 |
| POST /configuration-adjustments/{id}:confirm | basisConfigRevision、analysisId、diffHash、controlRevision | 新依据全部有效才受理；202；应用后仍暂停 |
| POST /configuration-adjustments/{id}:reject | basisConfigRevision、reason 可选 | 保留原配置与暂停状态；不隐含恢复 |

以上接口沿用本章幂等键、项目鉴权和 If-Match；维护员对部署的操作不能凭维护权限确认项目调整。保留期限缩短涉及已保存材料时必须展示将到期的范围和日期；确认配置变化不会在同一请求里静默删除历史文件。

### 7.4 内部注册表的可见性

连接详情返回 endpointId/revision、manifestRevision、activeGeneration、cardHash、生命周期、健康检查时间与过期时间，并区分“部署默认绑定”和“本 run 固定绑定”。维护诊断还返回数据库 projectionRevision、内存投影版本、同步状态和最近同步错误，不能只显示进程存活就认为注册已生效。平台维护员可查看脱敏的部署登记；项目操作者仅查看本项目使用的连接与影响。检查接口只刷新健康事实，不注册新端点、不把新 Card 的技能自动加入授权。

首版内部端点地址和实现通过受控部署清单启动协调，不提供开放的 `registerAgent(url)`。端点 DRAINING 停用与项目配置应用分别审计；旧绑定不能继续派新工作，查询／停止已有任务仍按原记录进行。注册启动、代际切换和恢复见 [D2 §5.1](./02_Agent与协议详细设计.md#51-拓扑)。

## 8. 对外 A2A 接入与发布管理

外部 Agent 使用服务身份的 OAuth 2.0 client credentials 与短期 Bearer token；浏览器继续使用 §6 的 OIDC Session。服务端校验 issuer、audience、有效期、scope、主体授权及 Task 归属，不能把服务 token 当作某个人的 Session。初版服务 scope 为 `devmesh.group.invoke`、`devmesh.agent.invoke`、`devmesh.task.read`、`devmesh.task.cancel`；具体项目／输入范围来自 service_grants，scope 本身不授予任意项目访问。调用接入包须说明各操作所需 scope；Card 中声明调用入口所需条件。

| 入口 | 认证与行为 |
| --- | --- |
| GET `/.well-known/agent-card.json` | 返回已发布的默认 Exposure Card；无默认发布时 404；按部署策略公开或保护 |
| GET `/agents/{agentKey}/agent-card.json`、`/groups/{groupKey}/agent-card.json` | 返回指定已发布 Card；检查公开范围，不包含内部地址 |
| GET `/catalog/agents` | DevMesh 自定义目录，按主体、skill、类型分页；只返回可见已发布项，默认需要服务认证 |
| POST `/a2a/agents/{agentKey}`、`/a2a/groups/{groupKey}` | 标准 JSON-RPC／SSE；SendMessage 等操作使用 A2A schema，不返回 `/api/v1` 的 operation envelope |

业务载荷和完整请求样例见 [D2 §8](./02_Agent与协议详细设计.md#8-对外发现单-agent-与-agent-组服务)。标准协议错误通过锁定 SDK 的错误类型返回，认证失败使用相应 HTTP／协议机制；项目冲突、预算不足、缺少资料等业务原因放在约定的结构化错误详情／Task 消息。不得自创 A2A 方法来替代查询、取消和补充消息。

维护接口以下仍以 `/api/v1` 为前缀，由维护员管理对外 Exposure；service_grants 的项目授权还需要项目 owner 批准，维护员不能单方取得他人项目调用权。

| 路径与方法 | 关键字段 | 行为 |
| --- | --- | --- |
| POST /agent-exposures | kind、publicKey、agentKey/groupKey、definitionRevision、skills、visibility、authPolicy、quotaPolicy | 建立 DRAFT；publicKey 是稳定对外路径，目标只引用受控登记的定义与端点 |
| PATCH /agent-exposures/{id} | 草稿变更、basisRevision | 修改草稿，撤销旧校验结果；已发布版本内容不可改写 |
| POST /agent-exposures/{id}/validations | draftRevision | 检查 Card、技能、权限、固定目标及部署可达性；202，记录 validationHash |
| POST /agent-exposures/{id}:publish | draftRevision、validationHash、expectedPublishedRevision | 复核依据，事务切换已发布版本、Card 与路由；旧 Task 仍引用旧版本 |
| POST /agent-exposures/{id}:drain | expectedPublishedRevision、reason | 禁止新委托并撤下目录项；保留已有 Task 查询／取消，不强杀任务 |
| GET /agent-exposures/{id}/status | 无 | 返回版本、校验、在途数、下线阶段与目录同步结果 |

所有维护变更都记录 Idempotency-Key、资源 If-Match 和审计；外部 A2A 消息则采用 D2 定义的 clientRequestId／messageId 去重，不能让客户端误以为 JSON-RPC id 能保证幂等。发布回执仅代表本地 Card／路由事务生效；企业目录同步走 Outbox，失败单独可见且可重试，不伪称第三方已收录。

任务等待人类确认时返回受保护的 reviewUrl 与 requiredAction，由授权人员在 DevMesh 操作；URL 不包含访问令牌，不因外部消息里出现“同意”就代替确认。外部服务撤权后不能继续接收新执行／新资料，停止由维护控制流程兜底；已打开 SSE 也按授权变更终止，不能靠长连接保留过期权限。

### 撤销完成与原请求恢复

撤销决定受理后显示ABORTING；服务清理或数据回执单独完成均不改变该结论。只有原后端提交全套核实证明并成功提交控制事务后才显示ABORTED，用户可以重新准备候选。原始SENT／UNKNOWN及错误仍可追溯；重复完成返回准确原结果，不重复事件。源仍有DISPATCHED／UNKNOWN写请求、健康过期或旧服务归属未核实时继续展示待核实，不能以超时清除。

### Release 独立访问入口（2026-11-13 开发增量）

已增加 GET /api/v1/runs/:runId/releases/:releaseId、GET /view 和 POST /access 的显式组件。当前成员可读查询，GET 不签票据；仅当前接受指针对应的 PUBLISHED 原路由、准确 Runner 实例、当前 guard／fences 和实际 HTTP 健康均核实后 AVAILABLE。未配置为 NOT_CONFIGURED，未发布或事实不确定为 RECOVERING，历史版本为 NOT_CURRENT，不隐式回退。POST 要求空 JSON、平台准确 Origin 和当前成员身份。

独立 RELEASE 用途，dmr_ticket／dmr_session 与 __Host-devmesh-release Cookie；票据最长60秒、会话最长5分钟，哈希持久化，原子兑换，撤权即时检查。r-<摘要> 主机与预览 p- 主机分开。页面先 POST 领票、跨站兑换、GET 核实 Cookie，再加载受限 iframe；仅业务网关收到应用凭据，平台身份不透传。Viewer 只读；每项写与业务响应再次核实当前权限和原门。默认平台／物理适配器未启用，详见 packages/preview-gateway/RELEASE.md。

### 已接受版本交付入口（2026-11-13 开发增量）

GET /api/v1/releases/:releaseId/exports/view 提供独立 React 18 交付页，原 Release /view 链接到该页；历史已接受版本同样可导出。页面展示原接受时间、准确源码 SHA、当前／历史标识、作业状态及校验信息。GET 只读取原事实，不创建或重试。固定 client.js 也要求当前成员，使用本地 tsdown 浏览器构建、完整第三方许可证和 nonce CSP，不加载 CDN。完整工作台仍按 P1-04 的 React／Vite 选型实施。

创建只由按钮 POST 触发：先在当前标签 sessionStorage 保存每个 Release 的 UUID 原键，再提交；结果丢失或刷新后显示“核实创建请求”，仅用户点击才以原键核实，不在加载／轮询中自动 POST。不能保存原键时拒绝新建。成功后显示固定原任务；分页每页20条，以稳定游标前后翻页，当前创建任务另行固定展示。只有 QUEUED／PACKING 可见任务每2秒 GET 核实，后台标签暂停，单页单在途请求并有15秒合作取消；关闭页面取消在途请求，BFCache 恢复重新加载以鉴权。

canRetry 由服务端基于原创建者、当前成员及 FAILED／过期 PACKING 计算；客户端不推断所有者。重试发送原 generation，下载仅对 READY 原归档提供链接。状态无法核实时隐藏下载并关闭创建／重试，刷新可恢复；401／403／404清除作业并要求重新进入。Bootstrap JSON 转义 HTML 特殊字符，错误只映射固定用户文案。此入口未配置企业身份；实际宿主须注入可信 IdentityResolver，浏览器夹具不是登录实现。

### 候选逐项人工审查入口（2026-11-13 开发增量）

预览页链接到 GET /api/v1/runs/:runId/candidates/:candidateId/review/view，独立 React 页面展示准确源码SHA、候选资格、原自动检查、完整必要人工项和Run内当前退回。人工项每组20条，记录实际操作／预期／观察／证据和明确PASS／FAIL；预期来自原冻结条目，只读显示。退回明确区分原范围缺陷与新增范围，原范围须关联条目；纠正及有理由撤回都追加历史，不自动实施修复／变更。

同级 GET /review 返回公共投影与Run ETag；POST /review/results、/review/rejections 使用原UUID Idempotency-Key、Run If-Match和当前记录 previousResultId，原成功回执恢复先于新操作版本检查，仍复核当前owner。GET /review/history、/review/rejections/history 按条目／退回ID及 afterSequence 读取，默认20／最多100；/view 与 /client.js 也检查当前成员。不存在或不可见的对象统一404，其余陈旧审查以明确冲突返回；不暴露后端目录／策略或写入能力。该审查入口本身不触发接受；接受入口按下文单独的两阶段契约及可信装配执行。

服务端 canRecord 只对当前有效候选和可交互REVIEW的owner开放；canWithdrawRejections允许相同Run尚可交互的owner有理由撤回历史候选退回，历史不能新批准。该能力不参与reviewHash，也不改变原自动质量。仅审查全部通过且没有OPEN退回时显示“逐项审查已完成”；版本仍须独立准备和T5接受。

页面每个Run／当前标签最多一份待核实提交，先把原payload／UUID／If-Match写入sessionStorage，再POST；刷新后只由用户点击核实原请求，不自动改正文、换键或重发。无法存储或旧记录无法读取时关闭新提交，核对后可显式清除损坏的填写记录；服务端明确拒绝时，用户须刷新核对再决定放弃本次填写。失联关闭新提交，撤权清除审查／历史并关闭动作。单在途、15秒合作取消、离开取消，BFCache恢复重载鉴权。JSON转义、nonce CSP、React惰性文本与固定本地资产共同保护用户观察及错误元数据。

### 准确接受准备与T5私有入口（2026-11-13 开发增量）

GET /runs/:runId/candidates/:candidateId/acceptance 返回准确SHA、candidateRevision、manifest／review／dataPlan hash、原方案与当前接受指针、Run ETag、显式策略是否匹配、owner能力、替换确认及项目未决准备阻塞。GET /acceptance/preparations 默认20／最多100条原行序号游标；GET /acceptance/preparations/:operationId 返回原意图、当前resolution和readiness摘要。读取不驱动外部准备或刷新健康，能力投影只是当前观察，实际命令仍独立鉴权及CAS。

POST /acceptance/preparations 保存原意图；/replacement-confirmations 独立确认准确REPLACE；/preparations/:operationId/close-unsent 仅关闭从未派发；/preparations/:operationId/abort 记录有理由撤销决定。统一标准UUID及Run If-Match，原成功重放仍核实当前owner及原正文。撤销回执decisionState=RECORDED，不声明清理完成。已派发UNKNOWN不通过新意图、超时或普通关闭替代。

POST /candidates/:candidateId:accept 使用本节表格的完整两阶段正文，经ReleaseAcceptor实际读取全部冻结材料并校验SHA后才调用T5；客户端不能提交proof正文、端点／路径／后端身份或任意目标dataset。成功回执有原operationId和固定accepted结果，links.preparation指向当前成员可读的准确原准备URL；其当时PENDING不是当前发布状态。准备及撤销操作不冒充现有InputOperation，后者只查询其本来登记的输入类操作。原接受回执未知时以原UUID／正文核实，不发新键。

可信宿主通过startPlatform的acceptancePolicies提供projectId→已登记policyHash快照，Input API由宿主装配既有ReleaseAcceptor；默认不配置。DB中的策略须匹配冻结模板／数据方案；客户端不得选择未在宿主快照启用的策略。缺配置关闭新准备／接受，但成员读取原状态、owner核实已提交原请求及请求适用清理不依赖重启新后端。此入口不自动登记策略、派发准备或提供公共后端回执端点；真实准备／恢复器仍须可信装配。投影不返回原storageKey、Runner端点／主体、原prepared proof／claim或物理围栏细节。

### 两阶段接受的私有React页面（2026-11-13 开发增量）

候选审查可进入 /runs/:runId/candidates/:candidateId/acceptance/view；同级client.js只对当前成员返回本地React脚本，页面及脚本复用Input API身份、Host／Origin、无Cookie认证和no-store边界。nonce CSP禁止frame、对象、任意外部脚本与原生表单提交，固定接受依据以转义JSON引导；没有默认登录或公开入口。

页面展示准确SHA、candidate／manifest／review／dataPlan摘要、冻结／当前接受指针，INITIAL空／演示、PRESERVE_MIGRATE原迁移材料和REPLACE来源及初始数据均保持候选固定。REPLACE有独立确认，创建准备与最终接受分别勾选确认；刷新、切换原准备或失败会清除确认，避免将旧同意套用新观察。未配置、未审查、来源变化、项目未知操作及就绪缺失分别由服务端能力关闭；查询不驱动后端或刷新健康。

准备历史使用20项原游标，明确区分尚未派发、已派发、UNKNOWN和当前就绪／过期。未派发关闭与有理由撤销各自确认；ABORTING只表示决定已记录，仍显示清理待核实，不能呈现ABORTED。最终接受固定所选原准备revision、requestHash、原观察sequence／proofHash及其接受依据，不用当前候选摘要替换历史准备。成功显示原接受回执；当时PENDING与已接受版本页面的当前发布状态分开，可进入独立导出。

每Run／标签页在POST前保存原请求种类、正文、UUID及If-Match。准备、替换、关闭、撤销和接受均使用原请求显式核实，重新加载不自动POST；未知结果保留原记录，新动作关闭。明确拒绝后也须成功刷新并由用户决定才丢弃本次填写；损坏或不可写会话存储关闭新提交。当前成员撤权／降权发现后清空受保护内容并关闭操作；请求串行、超时有界、离页取消，BFCache恢复重新加载。

此页面是私有接受入口，可信准备后端advance／恢复消费仍另行装配，未配置时保持关闭。真实企业登录、完整React／Vite工作台、正向后继保留／替换业务链与物理容器验收继续单独完成。

原准备列表通过有界私有Worker请求，在同一次同步事务内读取准确候选／审查依据、全部原准备与readiness；相同原主体、候选版本、审查、数据方案、Run epoch和来源绑定的有效性只在本页事务内复用，不跨请求缓存。各条resolution、proof与当前健康仍独立投影，响应前再次复核成员；不会逐条往返Worker。公开能力属于读取时观察，不能替代写入时的当前owner、原正文／版本／观察校验；GET不更新健康或派发。

### 可信接受准备后台消费（2026-11-13 开发增量）

startPlatform可通过可信acceptancePreparation工厂显式装配接受准备消费者；没有工厂不扫描或派发。要求Input API、持久存储和acceptancePolicies启动快照；工厂绑定的project／policyHash须匹配该快照，并通过私有Worker读取核实已登记策略的backendPrincipalId／backendRef／runnerId。重复项目、禁用后端或无效限制拒绝启动，失败释放服务。后端实例不能从HTTP／MCP／普通JSON配置注入，不安装默认物理适配器。

私有未决工作查询排除FAILED、ABORTING／ABORTED和COMMITTED；历史不占消费页。最多32个显式项目、跨项目最多2个并行后端调用、每项目串行，有界范围／页预算和轮转游标；并发tick合并。PREPARED仍经preflight及writer一次性许可，SENT／UNKNOWN只查询原对象；周期独立核实当前健康，不改变不可变proof，GET不刷新。异常记录受限错误码并按轮询重试，不自动接受、发布或清理。

停机同步停止新扫描和派发授权，preflight之后及后端最终授权回调复核停止标志；已经开始的调用真实排空后才关闭Worker。后端接口没有强制取消，不能以超时竞赛假装调用结束或释放名额；实际适配器需自行提供有界I/O。此显式宿主能力不代表CLI默认安装真实Runner，登录／真实Linux与物理围栏／完整工作台仍另行验收。

### 可信已接受发布后台消费（2026-11-13 开发增量）

startPlatform通过显式releasePublication可信工厂安装原发布消费者，绑定projectId／policyHash／principalId／backendRef／runnerId和后端实例；默认无发布器。要求持久存储与DB已登记原接受策略完全匹配，不要求新接受入口或Input API仍启用，允许关闭新接受后恢复原已接受版本。所有绑定校验和后续宿主组合成功后才启动消费，配置错误拒绝启动并释放资源；外部适配器资源由构造者管理。

私有工作页只返回当前accepted_release_id的PENDING／SENT／UNKNOWN；已发布与被取代历史不占工作页，原历史接口保留。最多32项目、每项目唯一绑定、跨项目最多2并发、范围／页预算、轮转与tick合并。原PENDING经一次许可publish，SENT／UNKNOWN先inspect，仅在原continuation授权成立且后端提供resume时续接原Runner日志；未知已派发阶段只查询，未派发下一阶段仍经独立许可。不得重建Release／T5或重做数据迁移；缺后端／充分事实保持UNKNOWN。失败保留接受事实及关闭的目标写门，完整发布证明仍由writer原子核实并开门。

停机同步关闭新扫描、publish／resume最终授权；preflight后再次复核，实际调用排空后关闭存储。后端无强制取消，由实际适配器保证有界I/O；PUBLISHED不作为工作周期改写或延长健康。该宿主增量不代表默认CLI已安装物理Provider，也不替代真实容器、围栏、后继业务链或产品验收。

### 可信撤销后台消费（2026-11-13 开发增量）

startPlatform的acceptanceAbort可信工厂固定project／policyHash／主体／backendRef／Runner及原后端，启动核实DB策略，所有后续组合成功才开始扫描。仅要求持久存储；新接受入口关闭或原owner撤权后，已确认撤销仍由原后端恢复。默认不安装物理清理器。私有工作页只取存在原撤销决定但无completion的准备，原历史保留；最多32项目、每项目串行、最多2并发及范围／页预算、轮转、tick合并。

RunnerAcceptanceAbortCoordinator核实清理器与finalizer的Runner／controller／主体／backendRef一致，按原服务清理→数据永久撤权与原源恢复→控制面完成串联。未知已派发阶段只查原对象，不能重建准备、替用户撤销或删除dataset。完成仍由原writer核实准确proof、目标闭门、适用原源归属与新鲜健康／未知写屏障；缺证据保持ABORTING。

停止同步中止信号，原清理阶段许可前后、driver最终授权、数据Worker授权与进入后续finalizer步骤检查停止。数据Worker超时／退出后，父进程仍排空其未返回的authority RPC，之后才结束advance、释放名额或关闭存储。适配器无强制取消，须自行有界I/O；真实物理Driver／fence／源恢复与后继业务链继续单独验收。

### 原预览生命周期后台消费

startPlatform显式previewLifecycle工厂提供固定项目／策略／service主体／backendRef／Runner和PreviewExecutionBackend，启动按DB原策略核实，全部后续宿主组合成功后才扫描；默认无后端，持久存储必需，Input API／网关／身份单独装配。只恢复已登记原预览，不自动创建dataset或owner决定，不自动接受／发布。原一次启动／停止、SENT／UNKNOWN只查询、周期健康保持原receipt、确定键到期停止和Release归属保护沿用原内核。最多32项目、跨项目2并发、单项目串行、有界轮转／页预算和tick合并；stop同步关闭扫描及最终授权，预检后复核，实际调用排空后才关闭存储。

可信宿主可显式配置 `previewDatasets(services)`，核实DB原策略／项目／服务主体／backendRef／Runner，默认关闭且不依赖新入口、模型或身份。专用私有工作页只扫描已有DATASET_PREPARE未决操作，有限页／范围轮转、项目串行及最多2项目并发；原SENT／UNKNOWN只查、不重做初始化。不创建owner决定、预览或接受。准备器预检后复核停止，实际文件Worker建原日志前请求当前owner／候选／源与停机授权；超时关闭线程及迟到授权但等待已开始的父RPC排空后交还名额，宿主最后关闭存储。直接可信后端的可选授权保持兼容，宿主与准备器始终提供授权。

准确候选预览管理私有API新增workspace、dataset／preview详情与明确owner创建／停止意图。可信previewPolicies启动快照选择原策略供新数据／启动使用，默认关闭，不等于后端健康；既有历史与原键恢复保留。writer一次成员投影，数据／预览各1～20项独立游标，排除内部路径／Runner／实例／proof；创建沿用Run强If-Match和UUID，停止独立STOP_PREVIEW／原预览版本与impact hash、只USER并保护Release归属。GET不派发／刷新健康／接受。React管理页继续下一增量。

### 准确候选预览管理页面增量

preview-management/view和client.js为受保护成员入口；逐项审查提供管理链接。nonce CSP／转义初始JSON，GET不准备、派发、停止、签票据或接受。React显示固定候选、INITIAL或已接受来源隔离方案、数据／预览原记录和各10项独立游标；跨页保留选中原记录。数据准备、启动和原服务停止各自确认，刷新／切换／错误清除确认。启动有效期由UI选2～1440分钟，保存绝对expiresAt后再提交；服务端仍校验首次60秒～24小时，避免一分钟输入在网络传输后必低于服务端最小值。

每Run sessionStorage先保存严格原UUID／候选／完整正文及创建Run If-Match或停止原preview版本／impact hash，随后才POST；刷新／重进不重发，仅显式核实原提交。未知结果保留并禁止新提交，条件拒绝须刷新成功后再明确放弃；损坏／不可用存储关闭新操作。权限撤销清空受保护UI，pagehide取消请求、bfcache恢复重载。新创建默认关闭时保留历史及原停止／恢复。REPLACE接受计划在此仍使用来源隔离快照，替换确认留在接受入口。

### 后继数据方案与替换确认顺序

REPLACE交付是方案收集，先固定原作业输出与当前sourceReleaseId，再冻结候选并逐项审查。交付／冻结不要求尚未能够绑定候选的通用CHANGE批准，也不授权替换。接受页已有独立replacement-confirmations命令绑定准确候选／manifestHash／reviewHash／原接受指针／dataPlanHash／decisionId及owner、UUID、Run If-Match；确认后才允许准备。审查改变使旧确认失效。保留迁移的准确artifact与INITIAL来源限制保持；实际执行／T5／发布仍分离。

### 替换确认的追加历史

冻结方案的replacementDecisionId保持不变，首次确认保存为不可变锚点；审查变化后再次明确确认，使用新原UUID和当前Run If-Match，向acceptance_data_confirmations追加当前reviewHash的记录。旧确认仍可按原键恢复原回执，但不能授权新审查。同一owner以最新Run条件重复当前已确认审查时，新键返回409 ACCEPTANCE_REPLACEMENT_ALREADY_CONFIRMED。确认和准备均核对准确候选、manifest、来源、方案、decisionId和当前owner；旧键重放仍先核实当前权限。准备查询当前审查的准确历史确认，不改写首次决定。

再次确认的并发条件：成功确认推进Run版本；并发持相同旧If-Match的另一请求返回412，最新If-Match下重复当前已确认审查的新键返回409。保持原键恢复与当前权限核实，不调整版本前置校验顺序。

冻结依据仍有效时，其他当前owner不能借用原确认，须用自己的新原UUID和当前Run条件明确确认。历史按decisionId／reviewHash／actorId去重，原操作者和首次决定保留，撤权后原键回执不可恢复。

原冻结／上游操作依赖的主体权限失效时，候选继续陈旧，其他owner的确认不能恢复它；需要先产生有效候选。本次验证多个当前owner对仍有效候选分别确认，并验证原冻结主体失去owner权限（包括仅保留operator）时不放宽既有资格检查，不宣称完整owner交接产品流程。

### 后继接受到第二次发布

第二轮T5完成后，原只读接受服务仍须退役，随后由ReleasePublisher协调准确源服务停止／容器和网络移除、原围栏递增、独立可写目标及当前路由；完整证明落入控制事务后才开放目标。路由generation递增为2，旧dataset保持CLOSED并转为RETIRED。两轮Release／acceptance commit／promotion Outbox及原T5回执保留；发布状态更新不改写原接受回执。

源清理或路由丢回执时只查询原Runner journal和reservation，检查前不得重放物理动作；控制与Runner重开仍使用原证明。源容器消失的当前证明决定旧容量释放，不能仅凭发出删除请求释放容量。最终控制提交丢ACK时恢复已提交PUBLISHED；路由事务失败保留已完成T5和双门关闭，核实原完整物理证明后继续。

同库两轮真实T5后的本地组合验证已覆盖保留／替换数据和第二次发布，实际模板HTTP写入新目标、旧业务记录保留。共用HTTP夹具按当前挂载dataset查门，路由夹具按项目维护唯一当前绑定；物理围栏／guard／容器／网络／路由仍为受控事实，不代表真实后台写入隔离、Linux或独立Release网关验收。

### 工作台本地持久输入基础

工作台受保护React入口接入独立浏览器存储模块与初始三栏／五页签。IndexedDB草稿键包含可信主体／项目／Run／表单／依据，本地revision在同一事务CAS，陈旧页不得覆盖。原命令正文／UUID／条件在事务完成前不交给发送方；commands稀疏唯一pendingForm索引跨basis锁住同一主体／项目／Run／表单，版本变化不能绕过旧未知请求。原信封只读，非成功观察保持锁，准确成功输入回执与草稿清空／新clientDraftId／释放锁同事务；旧正文保留于命令历史。

原API POST包装回执与operation lookup核心回执分别按既有严格契约解析；包装的resource／links还须与原结果和operationId一致，再保存统一核心观察。损坏草稿、错位上下文或原命令路径关闭准入。浏览器schema版本独立，versionchange关闭旧连接，旧代码拒绝较新schema且不删除原数据。此模块不自行发HTTP、不替代服务端授权；页面负责保存提示、导航保护、显式恢复按钮，实时订阅继续实施。

### 工作台受保护入口与原提交恢复

新增GET `/api/v1/workbench/view`、`/api/v1/workbench/client.js`，复用默认拒绝未配置身份的Input API边界。页面允许准确projectId／runId选择，runId须同时有projectId；渲染前检查成员与执行归属，异步读取后再次检查成员。HTML使用nonce CSP、转义bootstrap和no-store；页面／脚本GET不创建项目、输入或其他业务操作。

bootstrap主体来自可信IdentityResolver；页面JSON请求携带可选`X-DevMesh-Principal`，服务端在解析JSON、保存内容或业务写入前核对当前主体。该头只限制已认证请求，不建立身份；不匹配403、重复400，旧客户端未提供时保持原行为。账号变化或当前执行不可见时清空受保护UI、推进本页请求代际并取消旧读取；迟到项目列表不能重新填回已清空内容。

新项目／补充输入先事务保存原UUID、原正文、clientDraftId和If-Match，完成后才POST。页面重进只加载本机状态，不自动发送；用户明确核实原提交，lookup404保留原记录，可再明确按同一信封继续。成功回执只证明输入已持久，不表示后台理解／执行完成。条件拒绝仍保留原信封，原提交只按下文已经核实的STALE_BASIS或REMOVED_ATTACHMENT规则明确关闭；不得通过换键或换basis绕过未决记录。

导航先完成当前本机保存，失败保留内存输入并阻止切换；允许重试或明确放弃本页未保存修改。快速切换取消旧上下文请求并按代际拒收迟到结果。每上下文保存当前页签／窄屏面板选择。历史／viewer上下文不挂载命令输入与本机命令连接；显示已保存输入并提供返回当前执行。手动刷新合并原消息ID，保留输入basis、草稿、焦点和选择；新Run版本须明确切换，旧草稿通过原生有界游标分页作为参考，复制正文后使用当前依据，不改旧请求。

新旧对话输入 Enter 发送、Shift+Enter 换行，兼容 Ctrl／Cmd+Enter；检查IME及重复键，操作期间沿用原提交互斥与持久化边界。五页签支持方向键／Home／End，窄屏按项目／输入／详情切换。附件和问题回答的本机开发验证范围见下文；新任务、准确候选交付导航、WebSocket和完整首次路径继续按OpenSpec实施，已有子链不等于完整工作台验收。

### 工作台理解、计划与准确来源

任务页读取真实understanding／plan review，核对项目、Run、需求／计划版本及Run资源版本；并发依据变化时提示刷新，不混合生成确认依据。理解、问题、分层DAG、工作和来源共用最多16层内部返回栈。工作详情按原计划显示目标、需求、依赖、输入、输出、检查、写入范围与资源估计；问题显示已保存状态／回答，并提供当前版本回答表单，不默认选择或回答。DAG仅使用服务端校验后的拓扑，图节点与列表进入同一工作详情。

新增GET /api/v1/runs/{runId}/sources?ref=<JSON>，严格接受message／artifact／requirement三种引用。同Run消息定位原正文；artifact必须以准确ID／SHA出现在已保存理解、需求或计划中，并为READY；需求按准确版本和ID读取。内容最多2MiB、严格UTF-8与SHA核实，异步读取后再次复核权限／来源。返回有界纯文本或需求对象，页面转义显示，不执行HTML、不暴露磁盘路径。读取可以登记并释放READ租约；不产生输入、确认或执行等业务事实。公共错误契约保留CONTENT_CORRUPT 409、CONTENT_TOO_LARGE 413及CONTENT_TYPE_INVALID 415。

计划确认使用独立plan-confirm本地原命令，绑定主体／项目／Run／Run版本／planRevision／requirementRevision／reviewHash及适用carryForwardHash。用户每次进入须重新勾选，事务保存原UUID／正文／If-Match后才POST；确认前保存输入区草稿。刷新和来源浏览不自动确认；丢ACK只明确核实或重用原信封。原键lookup404和条件拒绝均保留原锁，不自动换键；准确成功回执只释放本表单锁，不改消息草稿或历史。viewer／历史不挂载确认组件，确认回执不表示执行或发布完成。附件等已实施子链与余项按下文范围区分；完整2.3、交付导航和WS继续实施。

### 工作台问题回答与原提交

理解详情为当前非viewer成员提供独立回答表单，读取准确问题版本和原选项ID，不采用defaultOption；空项不入批次，用户可部分回答。questions-answer本机上下文包含主体／项目／Run、Run资源版本、需求版本和问题版本，选项仍按同版本快照验证。答案逐次事务CAS保存，本机事务提交成功后才显示本机已保存；内部返回、页签／项目切换及刷新均先排空，失败保留本页选择并阻止离开。多页陈旧写不能覆盖已保存内容；用户可重试保存，或重新勾选确认放弃本页未保存的回答后读取已保存草稿，读取成功前仍保留本页内存答案。该入口不删除持久草稿或待核实原提交。

原信封固定questions:answer路径、原UUID／批次／If-Match，事务入队后才POST。准确成功回执核实project／Run及interpretationOperationId，只说明答案已保存，后续理解仍待处理。重进不自动提交；即使服务端已ANSWERED或不再允许新回答，当前成员仍可核实原提交，恢复入口不依赖OPEN问题数量。原lookup404或版本／条件冲突保留原锁，不换键。

旧依据回答仅供参考，明确复制仍匹配当前问题版本／选项的内容后再审阅；未知原信封不可复制绕过。answers最初作为schema1的可选字段加入，当前由IndexedDB2继续兼容读取；旧项目／消息键及信封不变，不清库；严格校验答案范围／大小／去重，原成功释放仅对应表单。历史／viewer不挂载回答存储或写入客户端。附件子链按下文实现范围核实，新任务仍继续按2.3实施；过期原提交按下节的明确核实关闭规则处理。

### 工作台过期原提交的明确关闭

原消息、问题回答和计划确认保留既有原键重放及lookup恢复；单次404、412、409或网络失败均不能解锁。用户每次重新明确勾选关闭后，先读取受保护的准确项目／Run当前快照，核对非viewer及资源版本严格高于原If-Match，再顺序查询同主体／scope／UUID。已有操作按真实回执观察；后一次lookup须使用includeAbsence=true，200严格返回准确主体／scope／key且operation:null，才形成STALE_BASIS关闭记录；权限不可见的404永不构成不存在证明。默认lookup响应保持兼容，新增选择写入契约及OpenAPI。不能反转／并行读取，也不适用于无版本条件的新项目创建。

服务端这三类命令在同一事务里按原键重放，首次执行才检查单调Run版本；较新版本后不存在的旧请求以后也不能首次生效。本机关闭事务CAS核对原命令完整观察、未决指针和草稿版本；成功回执或其他页的观察不能被关闭覆盖。释放准确锁同时保留原信封、clientDraftId、原正文／答案，记录独立closure，不伪造SUCCEEDED，不清空草稿。旧依据草稿标记closedKey并拒绝原地新键入队；当前新依据仅明确参考／复制后重新审阅，不自动复制、换键或POST。关闭事务失败则原锁和内容保持。关闭字段最初兼容加入schema1，当前由IndexedDB2继续读取；旧草稿不清除，旧代码遇到不认识的关闭字段安全拒绝。

### 工作台原请求的独立恢复入口

当前非viewer的准确Run在新消息准入关闭、计划成为history／不可读、问题依据不可读时，显示对应原提交恢复区域，与正常表单互斥。恢复按主体／项目／Run／表单严格读取pendingForm索引，在只读事务验证完整原命令和准确草稿pendingKey／revision，不要求当前计划或问题依据，不创建草稿、UUID或新信封，不改schema1。历史Run／viewer不挂载本机命令客户端。

区域仅显式核实原键、继续原正文／原If-Match，或按顺序证明明确关闭；普通404／未知／权限失败保留原记录。原确认成功只表示旧计划的原决定，不确认当前新计划；终态恢复不开放新消息。当前计划确认另须与当前工作台Run／需求／计划／资源版本完全匹配；依据加载过程中的旧投影不能开放新确认。

### 附件本机日记基础（版本2，页面接入继续）

沿用原生devmesh.workbench，版本1→2只增加uploads及主体索引，不迁移或重写旧草稿／原信封／pendingForm唯一索引。每个文件保存原UUID、clientAttachmentId、准确名称、派生文本MIME、原字节和SHA-256，2MiB／UTF-8／无NUL及既有文件名规则先验证。选择与准确草稿uploadKeys／revision在同一事务提交；正文保存保留选择，解除选择不删除或取消原上传。当前每主体最多32份驻留内容、256条日记，未知结果不自动清理。

上传成功回执与附件GET观察分开保存；只接受准确附件ID、clientAttachmentId、名称、大小和READY，不能自造服务端hash字段。主输入入队比较完整观察／版本及准确原字节，冻结既有项目／消息attachmentIds；未核实、移除、损坏或并发变化均拒绝，不能省略为[]。真实服务端T1最终检查当前归属／READY，原请求冻结后不改附件。明确成功／失败后才可显式释放本机字节，保留原信封／hash／结果与观察；释放不等于服务端删除。

上述为本机存储与事务层的约束；页面附件选择／明确上传／核实与已知字节释放、永久移除原输入处置见下文已验证范围。服务端删除入口仍未提供，新任务继续实施；不得使用Run的STALE_BASIS证明关闭无版本的项目创建，附件子链也不单独完成2.3。

### 原结果反馈跨刷新保留

原操作成功或关闭已在本机事务提交后，结果反馈由工作台父层保存，与“正在刷新／刷新失败”分开显示，刷新导致的表单重挂载不清除已保存结果。切换项目／执行或身份、权限失效时清除该反馈；已过期页面的回调不能恢复旧上下文提示。反馈只说明原提交／原决定已保存，不表示后续理解、实施或发布完成；刷新仍不自动POST。

### 已保存结果的跨面板反馈

原请求成功回执或核实关闭已提交本机事务后，唯一结果提示放在共享顶部区；390px窄屏切换项目／输入／详情均可见，工作区刷新和子表单重挂载不清除。切项目／Run或身份／权限失效按原规则清除，旧上下文回调仍不得恢复提示。提示仅说明原请求结果，不能表示后续实施完成。计划尚在读取时显示读取中；读取失败且没有可读计划时显示“当前计划暂不可读”，不能显示“尚无计划”这一未经核实的事实。

### 附件永久移除的原输入处置（本机开发已验证）

原项目／消息的准确附件ID中若有永久REMOVED，先读取受保护的准确附件，再顺序读取原主体／scope／UUID的includeAbsence。工作台GET必须200；普通404、非200成功状态、未知操作、权限／网络失败均不证明不存在。已有操作转为观察原结果。服务端禁止移除已绑定附件，T1在首次准入检查READY，故永久移除后尚不存在的原请求以后也不能首次成功。此证明独立于STALE_BASIS，项目不伪造Run版本，消息也不假定移除附件会推进Run版本。

关闭事务比较完整原命令观察、原pendingForm、完整原草稿及revision；只释放准确未决锁，保留信封、clientDraftId、正文／名称／附件选择，独立记录REMOVED_ATTACHMENT证明和完整关闭前草稿快照，不伪造成功回执。仅用户明确“开始空白输入”时，再以完整关闭记录和关闭后草稿CAS生成新clientDraftId、单调增加revision及空正文／名称／附件选择；零自动复制／POST。项目和同Run版本消息均适用，刷新／导航不自动重开。

原草稿可选previousClosedKey沿准确上下文连接只读关闭历史，成功提交和普通保存保留该链接。每页最多10项，原envelope.draftRevision沿链严格下降，分页锚点也重新核实主体／上下文、根及下降关系；缺失、跨主体、循环／坏记录显式拒绝。旧依据即使只有附件，也能通过带关闭链接的参考草稿读取原记录。沿用IndexedDB版本2，不改SQL；旧代码对不认识的新字段拒绝准入而不清库。


### 附件选择与明确上传开发增量（本机开发验证）

本增量属于P1-08／implement-workbench-first-path的2.3，已完成上述范围的本机开发验证，详见附件选择与明确上传证据；正式前置、G0及完整产品验收未变。工作台复用IndexedDB2已有上传原日记，不新增SQL迁移、依赖或公共协议。

用户每次明确选择一个文件，本次输入最多3个，沿用1字节至2MiB的严格UTF-8文本、后缀／MIME／名称规则。先捕获File，在本机准确字节／SHA、原UUID／clientAttachmentId与草稿选择的同一事务提交后才清除页内File；选择或重进不会自动上传。校验／事务中止／配额／竞争失败保留未保存File，阻止导航和主输入；可重试保存或明确放弃，不能以清空选择绕过。文本保存队列与文件保存分离，离开前同时核对未保存正文与File。

明确上传只读取已提交原文件／身份，发送实际multipart；上传201须严格解析上传回执，原键lookup须受保护200且为准确操作记录，404／其他状态／网络或未知结果保留原记录。成功上传回执之外，独立受保护附件200与本机完整身份映射才建立当前可用观察。主请求冻结前重新核实全部所选附件，传入实际ID及完整LocalUpload快照，由本机事务比较选择／上传快照／草稿revision；未知、REMOVED、损坏、失权或并发变化不自动删成[]。服务端T1仍为最终准入。新项目允许仅附件；补充消息继续要求正文。

已选文件可明确从本次输入移除，这只改变本机选择，不执行服务端DELETE。上传库按当前主体隔离，显式打开后才读取，32份驻留文件／256条日记不变。未知结果不可释放或重建身份；已知结果可明确释放原文件字节并保留回执／hash／信封。旧READY可能已绑定其他输入，库不直接重选旧附件ID；再次使用须明确把可读已知结果原字节作为一个新File添加，产生独立上传身份和新附件，保留旧日记。已释放原文件需用户重新选择磁盘文件。

待核实主请求只读显示其原上下文的所选文件；不采用新basis的附件代替。页面保持原权限、账号失效、CSP和窄屏边界。现阶段不增加服务端删除交互。真实选文件、实际multipart／文件Worker、丢ACK、原键恢复、原生事务中止／双页竞争、失效附件和身份变化将分别验证；真实模型／OIDC／Linux和产品门槛仍未执行。


### 新任务原信封与项目依据日记（本机开发验证）

继续P1-08／implement-workbench-first-path的2.3，当前增量已经完成原生存储与项目版本证明的上述本机开发验证。新任务页面与完整2.3另行继续；正式前置／G0未变，不以基础模块代替产品入口。沿用IndexedDB2，新增task记录判别与可选字段，不改旧项目／Run表单键、SQL1～45、Runner或公共契约；旧代码遇到不认识的记录安全拒绝，不清库。

任务草稿按主体／项目／task／项目revision／准确baseAcceptedReleaseId隔离，runId固定null；任务草稿在尚无已接受发布时可记录baseAcceptedReleaseId:null，独立保存下一目标以满足PRD5.2.1；该上下文不能通过既有createTaskInput入队，不产生待核实命令或POST。取得已接受发布后明确切换依据，旧草稿只供参考和明确复制，不自动采用发布或生成任务。与当前执行消息、回答、计划确认草稿分开。kind可空、title可暂空以保存未完成目标；只有明确ITERATION／FIX和满足既有createTaskInput标题、目标、附件规则才入队。task字段不得出现在旧表单，任务不得包含项目改名或问题答案。标题是任务标题，项目名不变。

原命令scope为项目ID，路径projects/:projectId/tasks，If-Match使用项目revision；冻结kind／title／goal／baseAcceptedReleaseId／clientDraftId／原UUID，不借用Run版本。唯一pendingForm按主体／项目／task跨项目版本和发布依据锁定；新Run出现或createTask动作隐藏也不能绕过原请求，可从准确项目范围读取待核实原信封。重进不自动POST，明确原键查询／重放；成功必须是同项目、新Run初始revision1、项目revision=原依据+1，且task／message／understandingOperationId齐全。成功观察与只清空该准确任务草稿同事务，重置输入身份，原信封保留。

过期任务只用独立STALE_PROJECT_BASIS：先受保护200读取准确授权当前项目的更高project.revision，再按主体／项目scope／原UUID受保护200查询includeAbsence=true。已有操作走原回执，404／非200／未知／失权／同版本均无关闭证明。Run的STALE_BASIS不得关闭任务。原生关闭比较完整命令观察、pending索引和完整草稿snapshot，保留kind／title／目标／附件选择／clientDraftId；单独记关闭，不伪造成功。过期项目依据不能原地开始空白或重发新命令，必须明确切当前依据并审阅；旧稿和关闭快照可查。

任务附件复用准确原上传字节／READY映射与完整选择CAS。永久移除则沿用独立REMOVED_ATTACHMENT顺序证明及完整关闭CAS；只有该证明允许明确空白开始，清任务字段／选择、生成新输入身份并保留不可变历史。未知观察不得被证明覆盖，原生事务abort或双页竞争均不丢锁／原稿。已接受发布和终态Run在本轮测试中用明确SQL元数据夹具提供，后续创建任务／附件／原键重放走真实API、SQLite和文件Worker，不声称真实发布接受或物理停止。

后续页面须在执行中允许独立保存下一目标，但仅当前准确acceptedRelease且无active Run时提交；原任务丢ACK后即使新入口消失仍可恢复。历史／viewer不挂载命令连接，旧依据只供明确审阅和复制，不默认答案或生成假模型结果。


### 新任务目标入口与原提交恢复（本机开发验证）

继续P1-08／implement-workbench-first-path的2.3，复用已验证的task原生日记和项目依据证明，不新增SQL、依赖或公共协议。页面只在当前项目的非viewer上下文提供下一目标入口；历史／viewer不挂载任务本机命令连接。正常输入与目标表单互斥，通过已有保存／未保存File／问题回答及计划确认guard切换，失败保留当前内容并阻止离开。只有明确打开目标表单才读取相应草稿，不因打开或关闭而POST。

类型初始不选，用户明确选择新增功能或修复问题；任务标题可编辑，也可明确按目标／首个材料名称在本地生成120字以内标题，不调用模型、不启动研发、不改变项目名。目标、类型和标题随准确任务草稿保存，附件沿用原上传／READY全量核实和主信封快照CAS。当前活动或暂停执行仍可独立保存下一目标；没有已接受版本使用null依据只保存，提交按钮就近说明条件。切回当前执行保留目标，不能混入当前Run消息。

提交新任务前，独立受保护200重新读取准确当前项目，比较project.revision／acceptedRelease和createTask准入。条件已变时保留原稿／选择，零主命令入队与零任务POST；提示刷新、比较原／当前接受版本并明确切起点。切换依据形成独立空白草稿，旧稿仅在明确复制时带入目标／类型／标题，原clientDraftId、条件和旧附件ID不自动采用。准入读取之后的竞争仍由服务端T1和原信封恢复规则兜底。

原任务POST丢ACK后，即使新Run已存在、fresh createTask动作消失，当前项目仍按主体／项目范围读取待核实原任务并显示独立入口；不因重进自动POST。明确打开后核实原键或重放同一信封，成功核实只说明任务／目标已保存，进入返回的准确新Run。过期任务关闭使用STALE_PROJECT_BASIS顺序证明与全量CAS，随后进入当前项目；旧目标及完整关闭历史从任务旧依据参考可读。永久移除沿用REMOVED证明关闭和明确空白，清空当前任务字段／选择但保留原历史，不伪造成功。

本增量将用受保护生产页面／CSP、真实File chooser／IndexedDB和实际HTTP／文件Worker验证，并保存1440／390px截图。已接受版本和终态Run仍为明确测试元数据准备；模型／OIDC／Linux和完整产品／阶段验收不代签。上述范围已取得本机开发验证，2.3结合附件／回答已验证子链完成；详见任务页面证据，完整产品路径与门槛仍未验收。


### 交付候选入口与准确返回（本机开发验证）

2.4从工作台成果／预览页签读取准确Run的已冻结候选，按revision有界分页，明确选择后进入已有逐项审查、预览管理、接受页面。项目当前已接受版本单独显示其真实来源Run／候选和接受时间；当前执行不能冒用旧版本的接受身份。链接仅GET，不创建审查、数据、预览、接受、导出或访问票据。

新增受保护GET /api/v1/projects/:projectId/runs/:runId/delivery，复用存储getInputWorkspace、listReleaseCandidates、准确getReleaseCandidate及getReleaseExportEntry，无新控制库迁移。响应严格验证项目／Run／版本、成员、候选顺序和游标；选中项必须属于准确Run。异步读取后再次核实成员和完整依据，变化返回BASIS_SUPERSEDED，不拼接不同版本或默认选第一候选。不存在的选择可由用户明确重新选择列表，不修改原命令。

离开前排空现有正文／任务／答案／计划保存guard；页内未保存File阻止切换，需明确保存或放弃。随后保存严格、最多50条、按主体／项目／Run隔离的session阅读位置（页签、小屏面板、候选、分页游标），保存失败保留页面并阻止离开。它不保存凭据、原请求身份或授权，不能替代IndexedDB草稿。返回读取仍以服务端当前权限为准，坏记录只影响阅读位置恢复。

已有审查／预览管理／接受／已接受版本／导出页面在React根外显示返回导航。服务端checkInputAccess按实际目标Run生成准确项目／Run的默认链接；受保护共享脚本可读取最长8小时且主体／项目／目标Run准确匹配的session启动记录，将返回路径重建为原工作台Run，解决当前Run打开旧已接受版本后返回错误执行的问题。不接受任意return URL；启动记录不授予访问权限，目标页面身份始终独立绑定实际候选／发布。直接打开、记录损坏／过期／不匹配时保留默认链接。

缺模型／认证／Linux时仅显示真实已保存事实和目标页面的实际配置状态。本轮另将旧切换失败提示改成过去事实，并区分当前Run补充输入与下一任务。2.4已按实际本机检查完成，证据见准确交付导航开发复核；WebSocket和完整产品／门槛验收继续。

准确候选交付导航的OpenAPI同时列出有界delivery读取、工作台返回脚本，以及原有acceptance/view和client.js的受保护只读入口；页面GET不代表准备或接受命令。既有契约测试的旧路径总数／实现列表按实际已公开入口补齐，并保留共享schema、参数引用和GET边界断言。


### 实时事件服务（3.1 本机连接验证）

服务端选用ws 8.23.0（MIT）及@types/ws 8.18.2，浏览器后续使用原生WebSocket；版本与完整性由锁文件固定。使用noServer挂在实际平台HTTP宿主的/events，关闭压缩，限制并发升级、连接数、载荷、历史补发量、提交唤醒计数、发送字节与期限。共享HTTP原边界／可信IdentityResolver，底层请求类型为IncomingMessage（Express Request的基类）；升级要求准确同源Origin，principalId只作为当前身份匹配条件。Cookie／企业认证继续未配置，不授予默认身份。

Worker仅在已结束事务后发无payload提交唤醒；先订阅有界唤醒缓冲再按当前权限读取准确Run事件窗口，以连续seq补发，不把唤醒当业务事实。新增只读getInputEventWindow RPC，在同一事务返回head／保留边界；原HTTP事件分页形状不变，无SQL迁移。每页异步读取后、发送该页前重新鉴权及授权，空闲定期核实；游标超前、保留缺口、慢客户端或缓存超限明确resync并关闭。平台停止先关闭升级准入、撤销身份读取、清订阅与有界关闭，排空后再关存储。WebSocket关闭宽限不超过宿主shutdownTimeoutMs；它不改变其他既有后台服务的停止契约。模型临时token和客户端合并在3.2继续，不能写假持久seq。

实际升级路径为`/events?principalId=user_1&projectId=prj_01&runId=run_01&afterSeq=17`，必须同时满足可信身份、准确Host／Origin和当前Run成员权限；查询不得携带token、任意目标、重复或未知字段。未配置身份为503，无身份401，Origin／主体不符403，目标不可见404，非法订阅422，容量或停止503。普通HTTP GET不建立订阅。当前企业Cookie认证未配置，不能将上述URL当作匿名连接地址。

每帧严格包含`schemaVersion:1`、`projectId`、`runId`及kind对应字段；领域事件使用`{kind:'domain-event',event:<完整持久envelope>}`，不是自由文本。`subscribed`带afterSeq，`caught-up`带throughSeq；`resync-required`带最后实际发送cursor和RETAINED_GAP／CURSOR_AHEAD／BUFFER_OVERFLOW／SLOW_CLIENT／CATCHUP_LIMIT／STORAGE_UNAVAILABLE／PROTOCOL_INVALID之一。`authorization-lost`和`service-stopping`不含业务payload。断线可能来不及送达控制帧，客户端仍须重新鉴权／快照，不能据正常或异常关闭推断业务成功。服务不接受客户端命令，收到应用消息按1008关闭；授权失效1008、停止1001，其他resync通常1013，强制终止可能观察到1006。

默认上限：64连接、16待升级、每连接256条提交唤醒、每页50事件（最大200）、首次补发2000事件、256KiB待发送字节、5秒发送期限、10秒空闲重新鉴权／ping、250ms关闭宽限。压缩关闭、客户端应用载荷最大4096字节。所有上限在构造时校验；无未配置的无限队列。临时数据库缺失历史测试明确注入故障并恢复不可变触发器，不能据此宣称归档删除已经实现；背压测试cork实际服务端TCP写入，不替代真实远程网络验收。

选型来源：[ws官方README与认证示例](https://github.com/websockets/ws#client-authentication)，实际冻结版本按官方npm元数据与pnpm锁文件记录。真实文件Worker／平台宿主／网络连接完成本机开发验证，客户端接入、完整产品及正式门槛按后续步骤核实。


### 连续事件客户端开发增量（3.2未完成）

客户端从准确快照游标订阅同源WS，严格验证帧及项目／Run；已应用seq去重，未来事件最多200条／512KiB，发现缺口通过原授权HTTP每页最多200条补取、每轮最多2000条。冲突、缺失、溢出或断线以授权limit=1快照核实新游标后重连，旧连接／读取随代际取消。连接期限16秒，网络失败指数退避最多5次；自动重快照另有30秒5次预算，防止成功快照后的异常协议形成热循环，耗尽后保留明确重连入口。撤权立即停止并清空受保护页面。

事件只推进独立观察游标、固定高度进展提示及最多100条最近记录；重快照不替换正在阅读的工作区。明确“查看更新”仍先排空原保存guard，输入依据保留至用户明确切换，草稿／原信封／选择／页签／焦点不随事件重建。该观察器只有GET／WS读取，不读取本机命令日记或发送业务POST。

持久事件客户端的先前开发记录见project/evidence/P1-08/events-client-development-review.md；后续独立临时输出已按下节接入，历史记录保留当时验证范围。

### 工作台独立临时模型输出

Provider可显式配置responseMode:sse；未配置仍用原JSON，冻结配置不注入默认字段。按准确模型／请求ID解析UTF-8与SSE，须有完整结束及DONE；只读content回调不包含reasoning或工具参数。Runtime／Preparation在完整响应提交后才发送已保存状态及继续工具处理；失败／取消／截断／落盘失败发中断，未知请求不自动重试。

原同源WS增加token-stream／token-delta独立帧，以streamId和局部index识别，无领域seq、不入库、不补放。宿主publisher仅供受信内部调用，无外部上报API；发送前逐帧复核身份／成员，队列沿用256条和256KiB总字节预算。浏览器最多保留4个流、每流64KiB文本，React转义显示；缺片段、断线、溢出与补快照标记中断。临时更新不改变持久游标、工作区、草稿、输入依据、页签或焦点；重新加载只恢复原持久结果和准确依据草稿。

2026-11-16：完成3.2临时模型输出与中断显示，变更累计9/13。DeepSeek显式responseMode:sse按实际HTTP协议增量解析，默认JSON及旧配置hash保持；只读content片段独立streamId/index，无领域seq或历史重放，最终响应落盘后才显示已保存及执行工具。WS逐帧复核权限并有界排队；浏览器断线／截断显示中断，保留草稿、页签和焦点，刷新只读取已保存结果。最终协议18、Runtime／Preparation28、契约18、WS13、既有实时浏览器6及新实际平台浏览器3，共86通过，零失败／跳过／取消；构建／类型／Lint／OpenAPI通过。初次类型错误和浏览器旧依据草稿预期错误的准确输入／原日志保留，修复后验证通过。实际本地SSE／官方A2A／平台／文件Worker／Edge不代签真实模型、OIDC、Linux或完整产品验收。按用户指令完成本项后统一提交并暂停，不执行3.3或下一项；正式P1-08、P0-06及G0～G4不变。 证据：project/evidence/P1-08/model-stream-development-review.md。

### 键盘窄屏与事件期间交互验证（2026-11-16）

2026-11-16：P1-08完成3.3键盘／窄屏／事件期间交互验证与4.1集成回归，变更累计11/13。实际Edge157（headless）页面1通过：Enter换行、IME composition与repeat期间Ctrl/Cmd+Enter零POST、页签ArrowRight／End／Home、390×844无横向溢出且切面板不丢正文、截图及单次提交；实时事件6通过：快照缺口、真实TCP断线重连、乱序／重复帧、缓冲溢出、空闲撤权均保持草稿／页签／焦点／选区且零额外POST；交付导航1通过。仓库全量check执行到acceptance组，终止前顶层TAP 224通过、0失败，覆盖构建／类型／Lint及smoke／contracts／storage／content／a2a／runtime／runner／mcp／workspaces／input／events／preparation／scheduler／verification与部分acceptance；单个验收场景在宿主100%负载下耗时5～6分钟，故主动终止，未宣称全量全绿；构建与contracts:check另跑通过。完整验收组、完整13文件浏览器矩阵和真实OIDC／模型／Linux保持未执行，留待5.2与门槛复核；正式P1-08／G0不变，身份／模型／Runner为明确夹具。证据：project/evidence/P1-08/event-continuity-development-review.md、integration-regression-development-review.md。

### 2026-11-16 P2-08 工作台控制交互离线开发记录

2026-11-16：P2-08提前开发增量完成，变更3/3。工作台暂停／恢复按钮接入真实控制API，失败不乐观、断线重连保持权威状态；取消因缺impactReviewHash不提供；配置调整面板、变更队列、控制多页竞争与完整E2E／T08／路径五审计确认未实现。workbench-live暂停恢复测试1/1。正式P2-08与G1～G4不变。


### 2026-11-16 工作台模型接入设置（P0-06 开发增量）

- 入口：侧边栏底部“更多”→“设置”打开弹窗，字段为 Provider、API 协议下拉、Endpoint、模型 ID、API Key。协议目录为 Chat Completions／Responses／Anthropic Messages／Gemini／Ollama；切换后保留已有地址与模型。
- API：`GET /api/v1/settings/model` 返回 `{configured,providerId,protocol,endpoint,model,hasApiKey,updatedAt}`；`PUT /api/v1/settings/model` 保存并返回 `applied`／可选 `applicationMessage`；`POST /api/v1/settings/model:test` 接受当前连接表单，省略请求体时兼容测试已有配置。模型设置同步 POST 均返回200，主对话客户端与旧工作台均须接受；不能套用领域命令的202规则。
- 模型列表：`POST /api/v1/settings/model:models` 接收 `{providerId,protocol?,endpoint,apiKey?}`，返回 `{ok,status,message,models}`，不要求先填写模型、不保存接入信息。按协议请求 `/models` 或 Ollama `/api/tags`，复用 Runtime 的 `modelId` 校验（兼容冒号／斜杠），去重后最多返回 1000 项；目录仍分页时明确提示。未提交新 Key 时，仅同 Provider、协议和规范化 Endpoint 可使用已有 Key，保存接口同样遵循此边界；Ollama 可无 Key。不透传上游错误，6 秒超时、响应最多 1 MiB、禁止重定向。
- 安全：API Key 只写本机 0600 文件，不写数据库、不回显、不写日志；非法 Endpoint 返回 `MODEL_ENDPOINT_INVALID`，未配置测试返回 `MODEL_KEY_REQUIRED`。
- 生效：保存完整配置后平台立即选择默认 Provider，新对话处理和新准备派发使用新配置；在途处理与已冻结Run角色保持原配置。
- UI 状态：应用成功显示“已保存并生效”，同步刷新主对话模型能力；应用失败单独说明，不能仅凭文件写入显示可用。测试按钮依据当前表单的接入信息及可复用密钥启用，无需先保存；连接测试显示HTTP、超时或网络分类，不显示密钥或上游正文。
- 模型交互：打开已配置接入时自动读取只读模型元数据，也可点击“获取模型列表”／“刷新列表”；下拉框保留当前配置，提供“手动输入模型 ID”。失败或空列表保留现有模型并开放手动输入，不预置服务商可用列表。修改 Provider／协议／Endpoint／Key 或关闭弹窗会中止请求并使旧结果失效，迟到结果不得替换新列表；协议切换和保存后清空页面密钥输入。GET／PUT 返回所选 `protocol`；省略协议的旧配置按 `openai-completions` 兼容。
- 对话选择：输入区底部增加紧凑模型按钮，与模式／发送并列，目录向上展开，支持搜索、刷新、选中标记及“跟随默认”；窄屏限制弹层宽度并允许工具栏换行。模型列表由当前已保存接入发现，失败保留当前选择并提供设置入口；只读或原发送待核实时禁用切换。
- 接口与草稿：设置视图增加非秘密connectionRevision；conversationInput／conversationSummary增加可选modelSelection={model,connectionRevision}，null跟随默认。选择保存在IndexedDB草稿和原发送信封，不修改全局设置；刷新、附件上传和原键恢复不改变已固定选择。新消息先检查会话写权限、接入版本；旧版本返回409并提示重新选择。配置保存后刷新模型目录与能力，在途轮次不切换。
- 明确拒绝恢复：收到MODEL_SELECTION_UNAVAILABLE说明本次消息未准入，将原发送信封保留为FAILED并解除草稿pending，正文／附件保持，刷新目录后允许重新选择及明确发送；网络未知或本机保存失败继续保留原pending，不换键重发。


### 工作台视觉规范落地（2026-11-17）

按PRD §3.3和原型图索引采用灰蓝背景、白色功能面板、深蓝主操作及统一本地线性SVG图标。视觉变量集中在workbench-styles.ts，工作台原nonce CSP内联样式，无外部字体或资源依赖。桌面为224px项目导航、弹性对话及至少380px五页签详情；980px以下按原项目／输入／详情全宽切换。顶部上下文与连接／控制状态分层，提示自然增高；已保存输入、补充输入和下一目标形成主次。输入、附件、保存反馈和操作栏统一间距；键盘focus、暗色和减少动画偏好分别适配。

2026-11-17：按用户请求完成工作台视觉排版优化5.1。依据PRD三栏／五页签与灰白／深蓝规范，紧凑顶部状态，左224px导航／弹性对话／至少380px详情，统一图标、输入、附件、主按钮、草稿反馈和新建引导；下一目标降为紧凑次级入口。实际Edge157宽屏1440、1024、390px与暗色8张截图无页面横向溢出；相关独立用例36项通过（页面9、详情／附件11、实时／流式13、HTTP3），最终键盘／390px另复验1项，不重复计数。构建、类型、本次input-api范围Lint通过；全仓Lint被既有其他文件5处未使用声明阻断，原日志及HEAD同字节证明保留。首次恢复状态文案误改引发1项失败，已还原原文案，不改测试，实时整组复跑通过；最后仅调整详情导航间距／侧栏脚注，最终截图、HTTP、键盘及实时复验分别留证。业务API、本机日记、权限和执行规则未改；本次不代签完整T08或真实模型／OIDC／Linux验收，不推进工作包或阶段状态。 证据：project/evidence/P1-08/visual-refresh-development-review.md。

### 三栏统一边界与内部滚动修复（2026-11-17）

后续5.2修正先前按单栏估算高度的问题：桌面#root使用100dvh纵向flex，顶部自然高度占位，工作区以minmax(0,1fr)和stretch统一三栏顶底。各栏取消独立min-height／sticky估算；中栏为完整白色面板，去掉输入嵌套外框并收紧新建引导。项目列表与对话／详情内部滚动，长内容不撑破外框，操作仍可达；980px以下仍用原自然页面滚动。

2026-11-17：按用户截图修复5.2三栏底边不齐。桌面#root纵向flex按顶部真实高度分配剩余视口，三栏使用同一grid行和stretch，取消独立min-height／sticky估算；中栏合并为完整面板并去掉输入嵌套外框，导航列表与中／右栏内容独立滚动。实际Edge157复核1843×960、1440×900、1843×640、1024×768及390×844，共7张截图；所有桌面三栏顶底偏差小于1px且无文档纵／横向溢出，16项目列表可滚动且新建／更多可见，表单提交可滚动到达，切窄屏保留草稿。既有页面9/9通过，范围Lint与含类型声明的Input API构建通过；只有CSS变化，未重复全仓类型／Lint或外部验收。 证据：project/evidence/P1-08/panel-alignment-development-review.md。

### 任务发起与对话布局增量（2026-11-17，P1-08）

经用户确认，以任务发起替代首页创建表单：主区域上方输出、下方固定输入，输出独立滚动；文字、仅附件和组合输入均可点击“发起任务”。项目名称与上传历史按需展开，附件可选择或一次拖入一个（最多3个，沿用UTF-8 TXT／Markdown、2 MiB限制）。右侧默认收起，桌面展开320px，1200px以下改为覆盖式抽屉，开关不卸载输入或计划表单；执行阅读位置增加向后兼容的detailOpen偏好。

用户点击发起任务同时授权上传本次所选原文件：原文件字节／上传信封先在本机事务保存；提交动作先按原键查询未知上传，未查到时用同一原键及字节上传，再核实全部READY元数据，最后按原草稿revision和完整附件快照CAS冻结主请求。上传失败或回执丢失保留字节、草稿及原身份；再次明确发起先核实原键。选择、拖入、打开、刷新和详情切换均不自动POST。主请求未知仍使用独立原请求恢复控件，不生成替代键。需求理解、问题回答、计划和原计划确认组件移到主区域，模型临时输出也在主区域；业务准入、权限、历史只读及计划明确同意规则沿用原实现。

### 任务输入区精简（2026-11-17，P1-08，用户确认）

移除常驻附件限制说明、上传记录折叠项、创建前项目名称和正常保存状态。限制说明使用添加附件的title／aria-describedby，不改变类型、容量、数量或拖拽校验；“更多 → 附件管理”加载原本机记录并以对话框核实／复用／释放已知结果的原文件，复用成功回到当前输入。保存失败、内存文件、未知上传和原提交恢复控件保留。

新增PUT /api/v1/projects/{projectId}/name，body={name,previousName}，强制原Idempotency-Key、受信身份及owner/operator权限；使用既有事务操作表保存RenameInputProject，比较previousName避免覆盖并发更名，返回InputOperation。重放仍重新授权。仅更新projects.name／updated_at，不改变project.revision、Run、任务、接受版本或执行依据，不新增数据库迁移；PROJECT_NAME_CHANGED表示可核实的名称冲突。前端按主体／项目将原UUID／正文写入独立sessionStorage后才发送，更名丢ACK重开不自动PUT，明确重试使用同一信封；本机记录失败不发送。该临时记录不复用任务草稿／主请求身份，历史和viewer无更名入口。


### 深色工作台确认稿落地（2026-11-18，P1-08）

本次5.5按用户确认稿替代5.1／5.2历史配色和外层卡片：固定深色，不随系统浅色切换；侧栏260px（1440px起288px）贯穿全高，主区顶栏60px，余下区域上输出、下固定输入。主输入最大1024px，附件与发起分居操作行两侧。输出与详情内部滚动；右栏保持320px，1200px以下覆盖，980px以下保留区域导航。真实项目可按已加载名称过滤，不新增服务端搜索或示例项目。更多中的附件管理及直接设置齿轮沿用现有能力。无新增API、依赖或持久化格式；草稿、原键、权限及任务发起规则保持。

2026-11-18：用户确认深色效果图后授权5.5。工作台改为石墨黑平面分区，左栏品牌／项目搜索／最近项目，简洁面包屑顶栏，底部圆角输入框、左侧附件／右侧发起；执行详情保持默认收起、桌面320px和窄屏覆盖。项目搜索仅过滤已加载的真实项目，更多项目仍按原分页读取。25项相关浏览器回归通过，最终新视觉用例2/2复验；Input API构建、全仓类型及7文件96规则Lint通过。同一Codex开发复核，不推进正式P1-08或阶段门槛，不代签完整产品验收。证据：project/evidence/P1-08/paseo-style-development-review.md。


### 首页需求示例与空态构图（2026-11-18，P1-08）

5.6将空态标题、说明及三个示例组成独立内容组，在可用输出高度内安全居中；空间不足时顶部可滚动，输入dock不移动。示例采用本地SVG、深色轻边框卡片，980px以下改为紧凑单列。Composer仅对新项目、初始化完成且无正文／原提交／关闭／保存异常／内存文件的情形发布填入动作；回调再次核对实时refs后调用原edit／IndexedDB保存并聚焦textarea，不触发提交、上传或改写附件。动作在状态改变和卸载时清除，消息／历史／只读不提供示例。

2026-11-18：按用户标注优化首页空白区（5.6）。标题与三张需求示例卡片组成居中引导区；桌面横排、窄屏紧凑列表，底部输入和收起详情保持。业务系统／数据看板／展示网站示例仅填入空白本机草稿并聚焦输入，沿用原保存流程；已有正文、原提交、关闭依据或保存异常时不可使用，不覆盖附件、不自动提交。26项浏览器检查通过，最终新增用例单独复验1/1；构建、全仓类型和5文件96规则Lint通过。同一Codex开发复核，正式P1-08及阶段门槛保持。证据：project/evidence/P1-08/task-starters-development-review.md。

## 持续对话入口（2026-11-18，CW-01～09）

新建工作台使用ConversationWorkbench：底部固定正文／附件／发送及EXECUTE／PLAN选择，上方持续显示持久消息，右侧详情默认收起。已配置运行时启用新首页；projectId／runId及legacy=1继续进入原工作台，保留历史、本机原命令和完整方案／DAG／来源。原首页5.3～5.6视觉保留，新交互以本节为准。

| 路径 | 行为 |
| --- | --- |
| GET /api/v1/conversation-capabilities | 当前模型、准备和执行能力；不返回凭据 |
| POST、GET /api/v1/conversations | 幂等创建和按更新时间分页读取本人可见会话 |
| GET /api/v1/conversations/{id} | afterSeq有界读取有序消息、当前状态与写权限 |
| POST /api/v1/conversations/{id}/messages | 持久接收正文／READY附件／模式／准确所见方案依据；202不等于已实施 |
| POST /api/v1/conversations/{id}/control | 原键及revision控制；真实Run协议仍为唯一控制事实 |
| GET /api/v1/conversation-operations/{key}?scope=... | 当前身份重新授权后核实原命令 |

新的原生IndexedDB库devmesh.conversations与旧库并存；草稿CAS、原文件字节与上传身份、完整原消息及控制命令先事务提交再发HTTP。刷新只读，丢ACK先核实原键；新编辑保留，未知请求不重建UUID或正文。事务abort保留页面输入，双页冲突由用户明确选择；附件管理明确复制产生新上传身份，已知且未被草稿／未决请求引用的本机字节才可释放。

消息正常回完整自然回复，暂不逐token展示主助手JSON。只读投影按序轮询与去重，保留草稿／焦点／手机输入；原Run的事件订阅及临时专业模型输出仍在原详情入口。候选、预览、检查和交付包链接来自准确Run的真实delivery接口，已接受版本标明是否来自本轮。

inputApi.conversationAdmission=false关闭新对话及新消息准入，并令根入口回到旧工作台；准确conversationId仍可读取原记录、控制及原键核实，已经授权的后台工作按真实协议继续或收尾。不存在反向删除迁移的回滚。

最终正文呈现增加React文本节点组成的段落、强调、列表、标题及代码，禁止模型HTML执行。位于底部且没有文字选择时布局阶段跟随新增消息，保留输入框焦点；历史滚动不抢位置。真实模型专项已发现并修正完整chat/completions地址重复拼接，模型设置读取、发现、连接测试与Runtime统一API根，旧文件和密钥不重写。

## 2026-11-18 桌面对话工作台优化增量

桌面对话使用760～840px阅读区、240／64px导航、56px页头与紧凑自适应输入。用户气泡、助手开放排版、可折叠进展按角色区分，空闲不显示持续状态行。阅读历史时保留位置并提供新回复／回到最新。快捷键提示预留位置，仅聚焦时显示，避免按钮在点击时移动。草稿与附件异常恢复继续可见。

新增POST /conversations/:id/rename，正文{name,previousName}；POST /conversations/:id/plan-confirmations，正文{inputRevision,basis,carryForwardHash?}，均以UUID Idempotency-Key、会话scope返回202 InputOperation。新增GET /conversations/:id/work-context，返回受保护的薄上下文或null；读取前后核对会话输入、Run、项目版本与成员，版本变化拒绝旧快照。确认的新授权遵守conversationAdmission，改名属于元数据操作；读取、原请求核实继续保留。

右侧336px详情默认收起，并排后正文空间不足640px则覆盖。目标、需求／约定、必答问题、完整工作方案与准确状态在当前面板查看；原始资料／依赖／技术记录沿用受保护专用入口。首页隐藏常规执行详情入口，能力说明按需打开。

### 模式选择器补充（2026-11-18）

右下角模式入口使用带图标的深色选择菜单，与发送按钮等高；选项分别说明执行与计划的授权边界。缺执行环境时标明真实条件，保留原选择。切换只更改下一条发送的本机草稿，不立即控制正在进行的任务；暂停仍需独立操作。浮层避免输入滚动区裁切，并支持方向／首尾键、确认、退出、Tab和当前项ARIA语义。

### 执行详情页签恢复（2026-11-18）

执行详情恢复任务／协作／成果／预览／记录五个页签。任务承接当前目标与完整方案，协作读取成员角色、真实分工和变更配置；成果与预览复用既有WorkbenchDelivery，保留准确候选选择、分页、审查／接受／预览管理和已接受版本／导出入口；记录展示保存的对话与准确Run最近50条事件，无绑定时保留页签和空态。切换不POST、不替换草稿；候选专用页面在新标签页打开，原对话保持，仍检查未保存正文／文件。完整方案入口选中任务页签。

## 任务删除补充（2026-11-18）

新增GET /conversations/:id/deletion-state返回当前revision、能否删除及ACTIVE／UNRESOLVED／READ_ONLY原因；POST /conversations/:id/deletions使用会话scope、UUID Idempotency-Key与{revision}返回202 InputOperation。新输入准入关闭仍可清理有权限且安全的既有任务。删除后的原操作lookup可读取准确回执；普通会话GET／写入仍404。原会话页仅对当前有权限的主体提供新任务／原请求恢复入口，不能读取已删消息。

侧栏更多菜单与页头删除按钮进入明确确认。新删除UUID和正文先写本机事务；未核实的消息／控制／改名／确认阻止新删除。结果未知时显示独立恢复入口，刷新不自动POST。删除成功后列表刷新失败不改报删除未知。

## 工作空间管理补充（2026-11-18）

新增 GET／POST /workbench-spaces、GET /workbench-spaces/:id、POST /:id/updates、POST /:id/deletions、POST /conversations/:id/space-moves、GET /workbench-space-operations/:key、GET /workbench-directories 及 /inspection。修改／删除／迁移比较当前 revision，原请求重放重新鉴权。对话创建接受可选 spaceId，省略时保留旧客户端默认空间语义；对话列表接受 spaceId／query 并服务端搜索全部当前空间任务。工作台页支持 spaceId，直接任务链接根据实际任务恢复空间。新旧工作台均消除重复「更多／设置」，齿轮只进入应用设置。

任务书签以会话实际空间为准；迁移后即使 URL 携带已删除的旧 spaceId，当前有权限的用户仍进入实际任务。已删会话保留原请求恢复页，不读取已删消息。空间保存结果已确认而列表读取失败时显示完成状态，不提供重复保存入口。


## 执行详情整改第一阶段（2026-11-20）

本节作为对话工作台的当前交互说明，替代此前页签恢复中“成果／预览同内容、协作混合成员权限与需求变更”的安排。五个可见页签为概览、协作、成果、预览、记录；内部稳定值“任务”保留以兼容旧阅读记录。

- 概览优先展示目标、阶段、已保存的问题与方案待审阅项、当前工作和需求变更；需求与完整方案默认折叠。完整方案按钮选中概览并准确展开；澄清、计划确认在主对话完成。
- 协作展示实际工作角色与状态、本次配置记录；不以角色分工推断 Agent 在线状态。当前详情未接入交接／工具调用投影，明确说明缺项，原技术记录入口保留。
- 成果承接候选、审查、接受和项目已接受版本／交付包；查看效果切换到预览，保留准确候选。跨执行的项目版本明确注明来源。
- 预览独立读取所选候选的实例及访问状态，区分未启用、无实例、读取失败与未知；已就绪不等于当前访问可用。准备数据、启动和停止复用原专用页面及原请求恢复流程，查看不自动操作。
- 记录默认显示同一执行最近最多50条事件，保留未知事件类型、序号与工作引用，聊天正文通过返回主对话查看；不宣称完整回放。
- 阅读偏好按主体／会话／执行保存页签、候选及滚动位置，新版本不抢选择；新窗口受阻或草稿保存失败明确反馈。主对话成果卡定位同一候选详情。

第一阶段使用现有受保护接口，不新增数据库迁移或业务写 API；交接／工具投影、完整事件筛选分页、综合验收摘要与执行总结仍属第二阶段。方案：project/plans/2026-11-20-execution-details-remediation-proposal.md。开发验证：project/evidence/P1-08/detail-remediation-development-review.md；正式工作包和阶段门槛按台账独立评审。


### 执行详情顶部精简（2026-11-20）

移除详情内重复的任务标题、普通对话状态和常驻模式说明；正常状态下标题后直接进入五个页签。只有待确认、待补充、暂停／收尾、阻塞／未知或已授权任务缺少执行环境时显示简短提示及适用动作。任务标题保留在主顶栏，模式说明由输入区选择器承接；暂停／取消控制移到详情底部，沿用原权限和原请求恢复逻辑。


## 会话项目执行开发增量（2026-11-23）

新增项目工具循环及 project-tasks / project-applications / assistant-applications 三条接口。模型请求、步骤、顺序工具调用、工具结果和应用原请求持久化；迟到响应受输入版本／模式／ACL约束。项目副本继承未应用候选，命令只使用冻结的 package.json 检查定义，Docker 身份／退出码与真实差异构成结果。专业 Run/DAG 仍使用原确认与生产执行边界；DOCKER_DEVELOPMENT 单独声明能力。详见 docs/assistant-project-execution.md。


## 新建HTML与实时执行修复（2026-11-23）

新增会话 SSE 与受授权文件／预览读取，文件以会话、输入版本、session及SHA绑定；预览使用无同源权限沙箱并禁止网络，下载核对哈希后保存原字节。新建工作区允许空来源；已有来源的应用CAS不变。Provider增量仅用于显示，完整工具参数验证后才产生文件操作。写入／旧读取摘要和8KiB分页限制上下文膨胀；新增基于SHA与唯一匹配的局部修改。恢复通过既有控制日记先暂停旧Run，核实无执行后保留审计并转入新循环；未配置准备角色不启动消费者或宣称就绪。SQLite60不改写旧消息。

## 助手执行详情接入（2026-11-23）

GET /api/v1/conversations/{id}/execution-details?sessionId=... 在会话ACL下读取最近20次助手摘要与选中轮次；默认选当前输入版本的执行，无当前版本时明确标记历史。投影目标／回复、文件／差异／检查及最近至多200项持久执行事实，并保留总量。仅暴露工具名称、相对路径、状态、时间和检查退出码等显示字段，不返回模型请求、原始工具参数、工作区本机路径。五页签按助手或专业Run来源显示；异步读取按主体／会话／输入／选中轮次隔离。无新迁移，不生成合成Run或协作角色，不产生执行副作用。

助手历史列表在详情顶部按需展开。摘要按输入版本对应已提交的用户消息，并附执行开始时间。读取接口提供当前需求以及最近已保存的成果和 HTML 预览所对应的执行身份。即使接口为兼容调用方回传上次执行，前端的默认范围仍锚定当前输入。选中历史后按同一执行身份读取五个页签及精确版本的成果文件。

## A2A 协作工作台增量（2026-12-01）

2026-12-03 新增完整本地入口：通过scripts/local-a2a-adapter.mjs和可信部署JSON装配，tools/a2a-harness初始化隔离订单源码、存储与固定检查配方。原预览及用户数据保留。conversation-capabilities可返回orchestration=a2a，普通开发请求进入专业流程；按当前问题补充、方案审阅及原确认按钮继续，确认包含executionProfileHash。真实派发后才展示参与统计；静态部署探测不计入业务调用或测试。

2026-12-04 交互修订：对话工作台将 A2A 过程集中在右侧执行详情的协作页，主对话保留消息、输入与必要方案确认，不重复插入过程卡片；原工作台保留协作入口。按业务工作分组展示专家分工、中文动作、当前状态、原失败原因与前置依赖，原操作／工作／执行尝试／端点／追踪标识仅在诊断折叠中显示。普通助手／未派发／默认绑定／池选择分开显示；范围预检不计入实际安全拦截。核对按钮仅创建原任务查询。失败原因来自原 Runtime／独立核验记录，原 Git 提交可展示为代码已保存，不能推断候选提交、核验通过或用户接受；最后一个模型响应不代表工作仍在进行。

新增当前用户鉴权路由：GET /api/v1/runs/:runId/collaboration、team，POST/GET recovery-checks，POST operation-preflights（仅 PLAN_SCOPE），POST plans/:planRevision/execution-profile。协作快照采用有界缓存和主体／范围绑定游标；每页重新鉴权。现有 /events 以 eventSchema=collaboration.v1 协商额外变动帧，不改变旧业务事件序号或旧客户端严格结构。分页暂停自动替换快照，断线降级轮询；前端不负责赋予执行权限。

完整多 Agent 启动使用 startA2ACollaboration／pnpm dev:a2a --adapter，依赖可信部署配置。缺模型、调度、工作区、MCP、用户身份等关键项时拒绝启动，不回退到普通助手后宣称 A2A。配置要求见 docs/DevMesh_A2A工作台展示与接入说明.md。
