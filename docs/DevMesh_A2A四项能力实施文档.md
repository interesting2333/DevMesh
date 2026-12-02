# DevMesh A2A 四项能力实施文档

版本：V1.1 · 更新：2026-12-01 · 状态：代码与本地开发验证已推进，真实模型／目标 Runner 联调待完成。

本文将[四项核心创新与落地方案 V1.6](./DevMesh_A2A四项核心创新与落地方案.md)转成开发方案。源码核对基点为 `927753fa3326015a2c0a73902e435f54592737bc`，工作分支为 `feat/conversation-workbench-A2A`。2026-12-01 按用户授权实施前后端；开发结果、实际检查及未满足条件见[开发验证记录](../project/evidence/P1-03/a2a-collaboration-development/实施与验证记录.md)，操作入口见[工作台展示与接入说明](./DevMesh_A2A工作台展示与接入说明.md)。下文的目标验收清单仍须逐项完成，不能由已生成的页面或规划文件代替。

配套变更：[proposal](../openspec/changes/implement-a2a-collaboration-core/proposal.md)、[design](../openspec/changes/implement-a2a-collaboration-core/design.md)、[增量规格](../openspec/changes/implement-a2a-collaboration-core/specs/)、[开发任务](../openspec/changes/implement-a2a-collaboration-core/tasks.md)。工作包状态以 [project/tasks.json](../project/tasks.json) 为准，文档里的实施阶段不替代台账。

## 目录

1. [建设目标和首期范围](#scope)
2. [现有代码、可复用基础与缺口](#current)
3. [整体架构与一次任务的执行过程](#architecture)
4. [分布式任务可靠执行](#reliability)
5. [任务驱动的专家动态编排](#team)
6. [全链路可观测与协作溯源](#trace)
7. [任务级权限隔离与安全执行](#security)
8. [数据、事务和接口设计](#contracts)
9. [启动装配与工作台交互](#workbench)
10. [兼容、迁移与回滚](#migration)
11. [开发顺序与工作包对应](#roadmap)
12. [测试与验收清单](#acceptance)
13. [比赛演示场景与证据](#demo)
14. [收益评估、风险与后续扩展](#value)

<a id="scope"></a>

## 1. 建设目标和首期范围

### 1.1 四项能力分别解决什么问题

| 能力 | 当前协作容易遇到的问题 | 实施后应看到的变化 | DevMesh 的具体实现点 |
| --- | --- | --- | --- |
| 分布式任务可靠执行 | 任务接单后回复丢失，重发可能重复工作；重启后不清楚做到了哪里 | 返回原任务；未知结果先核对；提交与验收分别展示 | 持久受理事务、原操作核对、恢复协调、候选验证衔接 |
| 任务驱动的专家动态编排 | 同是测试任务，有的需要接口测试，有的需要浏览器；固定角色绑定不能按能力选人 | 从同角色专家池选择一个合适端点，展示选择依据 | 能力要求、确定性选择、选择快照、角色槽位和资源一致性 |
| 全链路可观测与协作溯源 | 日志分散，难以关联修改、测试、报告和最终决定 | 从一个任务查到参与者、调用、代码版本、报告与失败原因 | 业务关系索引、持续事件、工作台协作视图、可选分布式追踪 |
| 任务级权限隔离与安全执行 | 模型提出的操作可能超范围，预览通过后目标也可能变化 | 先说明影响范围；实际执行再检查；越权或依据变化立即拒绝 | 无副作用预检、可信授权、参数绑定、文件状态校验和撤权控制 |

A2A 的标准通信、Agent Card、Task 查询和流式事件是基础。DevMesh 的增量在于把这些能力接入真实研发任务的事务、调度、授权和验证过程。展示时应介绍工程机制及其证据，不把“能跨框架发消息”单独当成创新。

### 1.2 首期必须完成的闭环

首期采用受控注册的内部 Agent，通过真实 HTTP A2A 接口完成一次已确认计划中的研发工作。支持同角色多个候选端点，但每项工作只选一个，不增加评判模型，不为了展示并行而重复生成多个方案。

首期要能演示：确认计划 → 解释专家选择 → 真实派发和执行 → 对结构化工具进行安全检查 → 查看任务、工具和成果关系 → 核对中断任务 → 验证成果。首期验收以本平台持久账本和受控工具为边界；独立远端 Agent 的恢复、凭据交换、远端副作用限制另行实施。

### 1.3 继续遵守的项目约束

- 一个项目最多一个活动 Run；暂停和等待也占用名额。
- 一个 Run 最多两个角色并发，同一角色最多一个未结束 Attempt。可以有多项 tester 工作，但不能同时启动两个 tester Attempt。
- 实施 DAG 最多 30 项，依赖和输出要求由已确认计划确定。专家选择不能改动任务目标、写入范围和交付要求。
- A2A `completed`、成果验证通过、用户接受交付分别记录。未知结果不能被“失败重试”按钮直接覆盖。
- 配置必须先提交数据库，再形成 Registry 投影。所有新增执行都要复核当前版本、权限和资源。

这些约束沿用[领域与状态机 §2、§4、§5](../design/01_领域模型与状态机.md)、[协议设计 §5、§6](../design/02_Agent与协议详细设计.md)和[执行恢复 §4～§6](../design/04_执行恢复与交付.md)。

<a id="current"></a>

## 2. 现有代码、可复用基础与缺口

“有实现基础”表示能复用相关代码，不代表四项产品能力已经整体完成。已有工作包的历史测试也不能直接作为本方案的验收结果。

| 领域 | 当前代码已有内容 | 本方案需补内容 | 主要入口 |
| --- | --- | --- | --- |
| A2A 注册和受理 | 端点版本、代际投影、健康检查、请求去重、Task 与待消费工作原子保存、Task 查询和取消意图 | v2 专家池清单、选中端点复核、同角色多本地端点路由 | `packages/a2a-adapter/src/{server,registry,handler}.ts`；`packages/storage-sqlite/src/registry-{protocol,domain}.ts` |
| 调度 | 已确认计划、依赖准入、Attempt、角色槽位、资源分配、持久派发 | 先选专家再分配其资源；冻结选择依据；展示没有合适专家的原因 | `packages/platform-core/src/scheduler.ts`；`packages/storage-sqlite/src/{scheduler,dispatch}-domain.ts` |
| 执行和恢复 | 模型与工具记录；工具原操作核对；持久领取；已领取工作重启后进入 `RECONCILE` | 统一恢复检查入口、核对进度、故障注入和重连交互 | `packages/agent-runtime/src/runtime.ts`；`packages/storage-sqlite/src/{registry,runtime}-domain.ts` |
| 成果校验 | 候选、代码版本及报告校验、后续验收基础 | 协作视图联到现有验证事实，覆盖丢回应答后的成果核对 | `packages/storage-sqlite/src/runtime-domain.ts` 及 verification 相关模块 |
| 追踪 | 任务、模型步骤、工具、事件、报告已有记录；工作台已有 `/events` WebSocket | 统一关系查询、分页快照、协作视图、跨进程 Trace Context 和可选 OTel 导出 | `packages/input-api/src/workbench-events-server.ts`；存储域与 `packages/input-api/src/web` |
| 权限 | permit、owner/epoch、资源授权、工具端复核、写入范围和版本约束 | 无副作用预检、预检结果持久化、参数和目标变化失效、统一拒绝说明 | `packages/contracts/src/permits.ts`；`packages/mcp-tools/src/{protocol,server}.ts` |
| 启动装配 | `startPlatform` 可注入 scheduler、workspaceLifecycle、MCP 与 Runtime | 增加明确的协作运行装配和缺项检查；接通已确认计划的实施路径 | `packages/platform-core/src/index.ts`；`scripts/dev-preview.mjs` |

当前普通预览入口不能作为完整 A2A 协作演示。`ConversationRuntime` 是否具备实施能力取决于 scheduler 和 workspaceLifecycle 是否装配。助手自行调用工具生成代码，与多 Agent DAG 经 A2A 执行，是两种需要分别展示的执行路径。

<a id="architecture"></a>

## 3. 整体架构与一次任务的执行过程

### 3.1 模块协作

```mermaid
flowchart TD
  U[用户确认需求与计划] --> P[计划与授权服务]
  P --> S[调度器：依赖和角色槽位检查]
  R[已提交 Registry 与专家能力目录] --> S
  S --> E[选择专家并生成资源方案]
  E --> DB[(SQLite Worker：原子准入与选择快照)]
  DB --> A[A2A 持久派发与受理]
  A --> RT[Agent Runtime]
  RT --> G[工具预检与执行时授权复核]
  G --> T[MCP 工具和受控 Runner]
  RT --> V[候选成果与独立验证]
  T --> C[业务关系与持久事件]
  A --> C
  V --> C
  C --> W[工作台：团队、进度、恢复、安全与成果]
  C -.可选诊断导出.-> O[OpenTelemetry Collector]
```

数据库 Worker 是业务写入的唯一入口。UI、Agent Card 和追踪系统都不能直接改任务状态或授予工具权限。OTel 不可用时，业务记录和任务仍须正常保存。

### 3.2 贯穿场景：订单查询的租户隔离

用户批准修改订单接口和页面。计划中写明具体文件、需要通过的用例、成果格式，以及以下工作关系：

1. developer 修改订单接口和页面并提交候选版本。
2. tester 的接口工作验证租户隔离；tester 的页面工作验证筛选和提示。两项 tester 工作按角色槽位依次执行。
3. 如果计划中另有 architect 的独立检查，并且依赖已满足，可以与 tester 并行；不突破两个角色的上限。
4. 每项工作启动时，根据技能和输出要求选一个专家，并绑定其端点、模型配置、工具配置与资源。
5. 文件修改只允许触及已确认范围。尝试改动认证配置时，工具端拒绝并留下原因。
6. 提交候选后校验目标 commit 和报告。工作台展示“已提交”“验证通过”“已接受”的真实状态。

专家组由任务实际需要决定，不固定为每次都调用四个角色。

<a id="reliability"></a>

## 4. 分布式任务可靠执行

### 4.1 问题、提升和实现范围

要解决的是“没有收到结果时，如何避免重复副作用”。现有受理事务和工具记录已经解决部分问题，新增工作重点是把恢复过程接通、展示出来并验证故障边界。它不承诺任意外部系统的端到端 exactly-once，也不自动从模型中间步骤继续生成。

### 4.2 固定原请求身份

沿用 `(callerId, operationId)` 去重，保存规范化请求指纹。相同身份、相同内容返回原 Task；同编号换内容返回冲突。端点 ID、revision、Attempt、授权和业务载荷都参与原有一致性校验。

派发记录先落库，再发送。受理方在一个事务中保存 Inbox、Task、归属、待消费项和事件，事务提交前不调用模型或工具。不能只对 HTTP 重试次数做限制而省略持久去重。

### 4.3 统一恢复检查流程

增加 `RecoveryCoordinator`，只核对原记录和原操作，不创建新的 Attempt、Job、工具 operation 或模型调用。

| 发现的事实 | 后续动作 | 工作台反馈 |
| --- | --- | --- |
| 派发尚未发送，准入仍有效 | 按已保存的目标与 operation 发送 | 等待派发 |
| 已发送但没有拿到回执 | 首期查询同平台原受理账本，补回 Task 关联 | 正在核对原任务 |
| 受理项仍是未领取状态 | 重新校验权限和版本后允许领取 | 等待执行 |
| 曾被领取，进程已退出 | 保持 `RECONCILE`，核对原工具与成果 | 执行结果待核实 |
| 工具已记录发送，回复未知 | 以原 operationId 调用只读 query；不得重新 execute | 正在核对工具结果 |
| 成果已持久保存 | 修复可重建投影，并转入原有候选验证流程 | 已提交，验证中 |
| 已证实失败或已停止 | 按现有控制规则结束原 Attempt；是否新建由重做流程决定 | 失败／已停止，可申请重做 |
| 仍查不清，或原服务不可达 | 保留未知状态，显示缺少的事实 | 待核实，暂不重做 |

原任务核对与新执行授权分开：用户取消后仍可在当前查询权限下查看原操作、请求停止和补齐停止证明，但不能借“恢复”重新取得写入权限。活动任务收到取消请求后，只有确认停止才能显示取消终态。

首期查询采用有界并发和退避：单协调器最多同时核对 2 项，同一对象不快于 2 秒一次；失败按 2、4、8、16、30 秒退避，查询超时初始为 10 秒，可由可信配置调整。超时只产生检查结果，不修改执行事实。重复点击“核对原任务”使用同一幂等请求规则，协调器领取检查项后再处理。

### 4.4 重做条件与远端边界

重做必须同时满足：原 Attempt 已确认结束或停止、未知副作用已处理、当前计划和授权仍有效、角色槽位和资源允许。复用现有控制接口，不新增绕过这些条件的快捷重试。

独立远端场景不能套用同库恢复：A2A 标准 Task 查询需要已知 taskId；回执丢失且 taskId 未保存时，不能假定标准接口支持按业务 operationId 查找。后续接入方必须实现经过验证的稳定请求去重／operation→Task 映射，或等价适配；没有这些能力时显示“远端结果未知”，禁止自动重新提交。远端 404 也不能单独证明操作从未执行。

### 4.5 如何验收

分别在受理事务、领取后、工具发送后、候选保存后注入进程退出或丢响应。检查 Task 数、待消费项数、模型调用数、工具 execute/query 计数及结果状态。提升以“重复副作用是否被阻止、原结果能否查回”证明，不编造恢复耗时或成功率。

<a id="team"></a>

## 5. 任务驱动的专家动态编排

### 5.1 从固定角色走向按任务选专家

保留 product、architect、developer、tester 四种角色。专家池是在同一角色中登记多个具有不同技能的端点，例如接口测试专家和浏览器测试专家。选择一个专家不会增加一个并发槽位，也不会让模型自行创建权限或新任务。

当前 v1 清单明确禁止重复角色；本地路由也以角色命名。实施时必须同时改造清单、路由、选择、资源分配和事务复核，只放开重复角色校验会留下派发和寻址错误。

### 5.2 清单 v2 和能力要求

新增 `devmesh.agent-manifest.v2`，v1 继续按原规则解析。v2 保持端点 ID 唯一，允许同角色多个端点；增加每个角色唯一的显式 `defaultBindings`，为旧计划与传统角色查询保留确定结果。默认绑定必须指向同角色、已启用的当前端点版本。

能力目录由运维配置提交，包含 `endpointId/revision`、技能 ID、支持的输出 schema、可信执行配置引用和优先级。Agent Card 用于检查服务声明是否相符，不能把端点自行宣称的技能等同于安全授权。

已确认计划增加独立的 `PlanExecutionProfile v1` 记录，包含每个 Work 的必要技能、输出 schema、允许的执行配置及 `selectionPolicyVersion`。它由平台根据 Work 和可信映射生成，连同 profileHash 纳入确认依据；不向严格的 Work v1 对象直接塞新字段。修改技能要求、工具集合或允许执行配置，需要新计划确认。旧计划没有该记录时仍使用默认角色绑定，不静默改成自动选人。

例如接口测试 Work 要求 `test.api` 和现有 tester 输出格式，页面测试 Work 要求 `test.browser`；这些 ID 是拟新增的能力目录项，需要在注册夹具和策略中实际定义后才能使用。

### 5.3 确定性选择规则

先做硬约束筛选，再排序：

1. 角色匹配，包含全部必要技能，支持指定输出 schema。
2. 已启用、健康未过期、没有排空，调用方有权限，执行配置被计划允许。
3. 其资源与工具方案能满足本 Work；无法满足时记明确原因，保持排队。
4. 对可行候选按可信配置的优先级排序；同优先级按已提交的排队事实和 endpointId 稳定排序。

不增加 LLM 评分调用，不使用没有数据支撑的“历史质量分”。记录候选和淘汰原因，例如“缺少浏览器技能”“健康过期”“资源不足”。公开给用户的原因需去掉凭据和内部地址等敏感信息。

### 5.4 改造调度顺序，避免选人与资源不一致

当前调度顺序是先 `planResources(candidate)` 再 `resolveRole(role)`。新路径改为：读取已确认 profile → 读取 Registry → 筛选专家 → 对选中专家生成只读资源方案 → 原子准入。资源规划接收选中端点和可信执行配置，不能沿用另一个专家的模型或工具设置。

准入事务同时复核 planRevision/profileHash、run/work epoch、角色槽位、资源版本、Registry generation/projectionRevision、端点健康及端点配置。成功后一次保存 Attempt、资源、派发和 `TeamSelectionSnapshot`；复核失败则全部回滚并重新读取，不能先占槽再慢慢选人。

现有 `freezeDispatch` 及目标检查会要求“等于默认角色绑定”。v2 需改为检查“属于当前代际允许的角色专家池，并等于该 Attempt 冻结的选择”；旧路径继续检查默认绑定。校验只在内存完成是不够的。

快照包括 Work/Attempt、选中 endpointId/revision/CardHash、角色配置 hash、Registry 代际、策略版本、profileHash 和选择理由。选中的端点一旦进入持久派发，就不能因为重启、配置更新或其他端点变健康而换人。

### 5.5 本地路由与故障换人

v1 保留 `/internal/agents/{role}/a2a` 与原 Card 路由。v2 本地端点使用 `/internal/services/{agentKey}/a2a` 和对应 `agent-card.json`，要求本地 agentKey 和路由唯一；agentKey 一旦归属某个 endpointId，就不能在历史任务保留期间复用给其他端点。地址、Card 内容、哈希、endpoint revision 一起更新；历史路由和旧任务查询必须保留，不能让原任务路由指向新专家。

候选在准入前不可用，可以重新选择。已经派发的 Attempt 不自动换人：先核实旧任务和副作用，确认结束或停止，再由现有重做流程创建新 Attempt。新 Attempt 可在已确认策略允许的范围内重新选专家，并记录前后差异。

### 5.6 应用价值与验收

接口工作选接口专家、页面工作选页面专家，用户能知道“选了谁、为什么、没选谁”。验证时要求同一输入与同一已提交快照得到相同结果；不合适的端点被排除；没有新增评判模型调用；同角色多个 Work 仍串行，跨角色并发上限仍为 2。

<a id="trace"></a>

## 6. 全链路可观测与协作溯源

### 6.1 解决“有日志但对不上任务”的问题

以业务 ID 连接事实：`Run → Work → Attempt → A2A Task → ModelStep → ToolOperation → Runner Job → Artifact → Verification/Decision`。TeamSelectionSnapshot 和预检记录也连接到对应 Attempt 与工具请求。某些分支没有模型调用或 Runner Job，视图应展示真实关系，不生成虚假的节点补齐图形。

### 6.2 业务关系索引和有序事件

新增 `collaboration_links` 作为可重建关系索引，字段包含 runId、fromType/fromId、relation、toType/toId、sourceEventSeq 和发生／观察时间。关系来自可信业务记录或其事务事件，不能由前端任意声明。

关系类型首期固定为 `contains`、`selected`、`dispatched-to`、`called`、`produced`、`verified-by`、`blocked-by`。以业务唯一键去重；父子归属、项目范围和对象存在性由存储层校验。对多态目标不能只依赖普通外键，需要域校验及一致性检查。

重要关系随对应业务事务落库；历史记录可从原 ID 关联回填。没有依据的关系标记缺失，不按相近时间猜因果。前端读取统一 snapshotSeq，再接续持久事件；事件丢失、游标过旧或积压超过限额时重新拉快照。

为避免翻到下一页时状态已变，首期由 Worker 在同一读事务中取出有界的节点摘要、关系和 headSeq，服务端冻结为短期查询快照，再分页返回。缓存初始限制为单快照 2 MiB／最多 10,000 个节点及关系、每主体每 Run 最多 2 份、进程总量 16 MiB、有效期 5 分钟；不含正文。超过范围时要求按 Work 缩小查询。每页重新鉴权，游标绑定快照和范围；缓存淘汰或进程重启后返回需重同步，不假装仍能读取原快照。

### 6.3 工作台查询与跨进程诊断

新增协作快照查询，默认每页 50、最多 200 项，返回不可篡改的分页游标和 snapshotSeq。后续更新复用现有 `/events` WebSocket，沿用持久序号、重连补读、背压和重新鉴权；不另造第二套工作台实时通道。A2A 对外的标准 SSE 保持原用途。

新客户端通过拟新增的 `eventSchema=collaboration.v1` 查询参数显式订阅新事件版本，服务端扩展该参数的严格解析。未声明版本的旧连接只接收旧帧；新客户端与新服务端配套发布。这样增加协作事件时不会让旧客户端解析未知 union 失败。

跨进程 HTTP 传播采用 [W3C Trace Context](https://www.w3.org/TR/trace-context/) 的 `traceparent` / `tracestate`；异步派发在持久上下文中保存必要 trace 标识，消费时创建新的执行 span，并通过 span link 关联原请求。任务业务 ID 始终单独保存，Trace ID 不充当权限、幂等键或任务主键。

诊断追踪采用原生 OTLP/HTTP JSON 有界导出，不新增 SDK 依赖，协议依据为 [OTLP 官方规范](https://opentelemetry.io/docs/specs/otlp/)。首期导出 span 名称、时间、失败状态和受控业务 ID，不导出 token 用量、提示词正文、工具参数正文、凭据和文件内容。贯通 traceparent，暂不转发第三方 tracestate。DevMesh 自定义字段使用 devmesh.* 命名，不声称全部是标准 GenAI 字段。

Collector 超时或退出时限制队列并丢弃遥测，业务不中断；诊断页说明遥测不完整。业务状态与安全审计写入失败则按原事务失败处理，不能归类为可丢弃遥测。

### 6.4 用户最终能查到什么

从失败的页面测试可跳到对应 Work、tester 端点、目标 commit、浏览器 Job 和原始报告；从被拒绝的文件修改可看到任务范围、预检结果、执行时错误和当前权限依据。新接手的开发者可以从同一视图找到应修复的代码版本，避免重跑无关工作。

权限继承原业务对象；查询和事件订阅都重新校验当前身份。用户丢失项目权限后，连接应按现有重新鉴权窗口关闭，不能继续接收新数据；此前已发送的数据无法撤回。

<a id="security"></a>

## 7. 任务级权限隔离与安全执行

### 7.1 安全目标与实际边界

让 Agent 只能在这次已批准任务的资源和范围内执行，并能解释拒绝原因。首期控制的是经 DevMesh 受控 MCP／Runner 执行的结构化工具。仅在 A2A metadata 里写“只读”不能约束独立远端 Agent 的本机行为，也不能替代沙箱和网络隔离。

### 7.2 可信权限从哪里来

授权依据来自当前已提交的计划、Attempt、grant、activation、epoch、工具白名单和资源记录。模型提出的路径、endpoint、权限说明及 Trace Context 都是输入，不能自证有权执行。

本方案沿用 permit v1 的 owner 和资源边界。新增预检只绑定这些事实，不生成更宽的 permit。管理员修改策略后，新的动作必须读取当前依据；租约正常续期本身不等同于授权范围改变，不能每次心跳都让预检失效。

### 7.3 无副作用预检的实现

为受控工具定义增加内部可选 `inspect`，与真实执行共用参数解析、目标定位和权限判断逻辑。现有 `execute` 不变。预检不能调用 execute，也不创建 Runner Job、Git commit、工具执行记录或执行授权；只允许必要的只读事实检查和新增预检审计记录。

首期覆盖结构化文件写入／删除、已定义的 Git 提交动作和已定义的测试启动动作。任意 Shell、无法解析的动态脚本、第三方不受控工具返回 `UNSUPPORTED`；不能展示“检查通过”。需要预检的工具遇到 UNSUPPORTED 时不执行，交给已有显式控制流程处理。

预检提供两种明确模式：

| 模式 | 什么时候使用 | 依据与结果含义 |
| --- | --- | --- |
| `PLAN_SCOPE` | 用户查看已确认 Work 的预计影响 | 依据计划和当前查看权限；只说明范围是否匹配，不表示已取得执行 grant |
| `ACTIVE_REQUEST` | Runtime 已形成真实工具请求、即将执行 | 依据活动 Attempt 的当前 grant、epoch、参数和目标事实；为本次执行提供检查记录 |

返回 `ALLOW`、`DENY` 或 `UNSUPPORTED`，同时返回原因码、影响文件／资源、检查模式和失效条件。用户查看预检不默认增加一次人工确认，避免每个普通调用都停下来；高风险动作继续遵循项目已有审批策略。

### 7.4 参数与目标绑定，防止检查后换内容

`OperationPreflight v1` 至少保存：preflightId、请求主体、Work/Attempt、toolName、稳定 operationId（活动模式）、规范化 argsHash、计划和 profileHash、角色配置 hash、策略版本、grantId/activation/epoch、目标资源 ID、目标文件 hash 或“应不存在”、decision、reason、checkedAt/expiresAt。

默认预检有效期为 60 秒，由可信策略设置。即使没过期，参数、文件、授权范围、epoch、计划或策略变化也必须重新检查。PLAN_SCOPE 记录永远不能直接作为 ACTIVE_REQUEST 执行凭证。前端传来的 preflightId 只能定位记录，不能代替服务器校验。

文件范围沿用当前 Work 的明确相对文件列表，不能把 `src/orders/*` 直接塞进 v1 当成目录权限。路径需拒绝绝对路径、越级、大小写别名逃逸和符号链接／重解析点逃逸。修改时比较 expected hash，新建时检查“应不存在”；删除同样校验当前文件，过期后不覆盖新内容。

### 7.5 实际执行仍是最后一道门

真实 MCP 入口继续先认证调用方和工具权限，再读取当前授权与目标状态，重新执行共享检查。在受控工作区的写操作串行保护内校验目标和 expected hash，再进行原子替换等具体动作；外部进程不能绕过工作区隔离。锁、CAS 和安全路径定位都需要平台测试，不能认为一次预览解决了文件竞争。

如果无法保证目标路径不被替换，例如允许不受控进程同时修改符号链接，相关写操作应拒绝或转到受控 Runner；不能作出跨平台完全无竞态的承诺。

预检记录先持久化并与实际 ToolOperation 关联，再允许副作用。预检审计保存失败时拒绝写操作。实际执行沿用稳定 operationId 的原操作去重与 query；预检不能给一次重试生成全新的写入身份。

撤权、取消或 epoch 变化后，新的工具动作立即拒绝。已经发出的 Job 需要发送停止请求并查询停止事实；尚未拿到停止证明时显示“正在停止／待核实”，不能说已经撤销全部副作用。

### 7.6 示例和价值

订单任务允许改 `src/orders/query.ts` 和 `src/web/Orders.tsx`。如果 Agent 请求写 `src/auth/policy.ts`，返回范围拒绝；如果预检后 `query.ts` 被其他合法操作更新，返回目标已变化并要求重查；如果用户取消任务后仍有新写请求，返回授权失效。三类拒绝都要证明文件内容没有被本次请求修改。

这使安全设计可以用真实的越权、竞争修改和撤权测试证明，而不依赖模型是否理解了一段“请勿越权”的提示。

<a id="contracts"></a>

## 8. 数据、事务和接口设计

以下名称是拟新增设计，不表示数据库和接口已经存在。精确 Zod 定义、SQL 类型及迁移文件在实施任务中落地。

### 8.1 新增数据及唯一性约束

| 数据 | 核心内容 | 约束与用途 |
| --- | --- | --- |
| `plan_execution_profiles` | planRevision、profileHash、逐 Work 技能要求、允许配置、策略版本 | 与计划确认绑定，不原地修改已确认版本；旧计划无此记录时保持旧行为 |
| `agent_capability_profiles` | endpointId/revision、技能、输出 schema、执行配置引用、优先级 | 从已提交 v2 清单生成；不可由模型写入；历史版本保留 |
| `team_selection_snapshots` | selectionId、Attempt、端点快照、配置 hash、profileHash、候选理由 | 每个 Attempt 最多一份；与准入事务同成败；理由体积有上限 |
| `recovery_checks` | checkId、原对象引用、请求幂等键、状态、领取租约、核对结果 | 同一对象只允许一个活动检查；检查成功不等于原任务成功 |
| `operation_preflights` | 模式、主体、原请求身份、参数 hash、权限与目标依据、decision、有效期 | 审计不可覆盖；关联实际工具调用时校验归属、hash 和版本 |
| `collaboration_links` | 业务节点、关系、项目／Run、sourceEventSeq | 关系业务键唯一；可从权威对象和事件重建，不能反向驱动业务状态 |
| 现有事件／派发的可选 trace 上下文 | 有效 traceparent、受限 tracestate 或本地 trace 引用 | 无上下文时不影响旧记录；不保存令牌，不增加授权范围 |

新增索引至少覆盖 `(runId, sourceEventSeq)`、Attempt 选择查询、预检原请求查询、待领取恢复检查和端点能力版本。大段候选理由与检查详情采用有大小限制的结构化 JSON；报告正文继续放内容存储，用现有引用和 hash 关联。

### 8.2 必须原子保存的动作

1. **准入事务：** 检查当前计划／profile、槽位、资源与 Registry；保存 Attempt、选择快照、资源、派发和事件。任一检查失败不残留占用。
2. **受理事务：** 沿用 Inbox、Task、ownership、AcceptedWork 和事件的原子保存，不另建平行受理账本。
3. **成果事务：** 沿用候选提交、Runtime/A2A 状态及验证衔接事务，关系记录同时保存。文件正文仍须先取得内容存储 ACK，再落引用。
4. **安全记录：** 预检决定保存并绑定原请求后才准许写动作。文件或 Runner 操作与 DB 不是一个事务，仍用既有稳定 operation、SENT、ACK/query 与 CAS 处理故障间隙。
5. **恢复检查：** 领取和检查状态由 Worker 控制，租约到期可重新核对；重新核对不重新执行原工具。原任务变为终态须有该业务域认可的事实。

### 8.3 拟新增查询与命令

路径前缀在实施时对齐现有 Input API 路由约定；下表定义的是本方案新增资源，不更改标准 A2A/MCP 方法。

| 接口 | 主要输入／输出 | 约束 |
| --- | --- | --- |
| `GET /api/v1/runs/:runId/collaboration` | cursor、limit；返回 snapshotSeq、nodes、edges、nextCursor | 只读；按当前项目权限过滤；游标绑定主体、范围和快照 |
| `GET /api/v1/runs/:runId/team` | 计划 profile、已选快照、未准入 Work 的解释性候选 | “预计选择”与“实际已选”明确区分；不为查询占资源 |
| `POST /api/v1/runs/:runId/recovery-checks` | 原 attemptId，幂等键放 Idempotency-Key；返回 checkId 和检查状态 | 复用命令幂等和资源版本约定；只触发原任务查询，不能重做 |
| `GET /api/v1/runs/:runId/recovery-checks/:checkId` | 检查结果、所依据的原记录、尚缺事实 | 再鉴权，避免通过 checkId 越权 |
| `POST /api/v1/runs/:runId/operation-preflights` | workId、toolName、args、mode=PLAN_SCOPE；ACTIVE_REQUEST 仅在真实服务端工具入口产生 | 当前主体从认证上下文获取；前端不能指定 grant 来扩权；活动模式不能从此公开路由提交 |
| `GET /api/v1/runs/:runId/operation-preflights/:preflightId` | 决定、影响范围、原因和有效依据 | 按原对象权限读取；隐藏凭据和敏感参数 |
| 现有 `/events` WebSocket | 原持久序号、当前范围；新增业务事件 | 扩展严格事件 union 并保持旧事件可读；不让旧客户端收到无法识别的新帧 |

活动预检主要由 Runtime/MCP 内部调用共享服务。浏览器接口不能伪造一个 ACTIVE_REQUEST：服务端必须定位已持久化的真实工具请求及其 owner；客户端任意拟用参数只允许 PLAN_SCOPE。MCP v1 严格请求不直接增加 `preflightId` 字段，先以内部可信服务按原 operation 关联；将来改变线上协议时另行升版本。

命令沿用现有 Idempotency-Key／版本检查封装，不从 body 接受 principalId。成功的拒绝预检作为 200 响应返回 `decision=DENY`；请求本身无权检查返回 403。分页过旧或版本冲突返回 409，要求重拉，不将失效快照继续用于执行。

### 8.4 错误反馈

沿用已有 `IDEMPOTENCY_KEY_REUSED`、Registry 版本冲突及授权错误；新增原因码须进入契约和错误展示，不能只保存在日志里。

| 拟新增原因码 | 触发条件 | 用户能采取的动作 |
| --- | --- | --- |
| `NO_ELIGIBLE_EXPERT` | 没有满足硬约束且可用的专家 | 查看缺少的技能／健康／资源条件，修正受控配置 |
| `SELECTION_BASIS_CHANGED` | 准入前配置、计划或代际发生变化 | 重新读取候选，不复用原资源方案 |
| `RECOVERY_FACTS_INCOMPLETE` | 原执行仍缺少可信结论 | 等待原服务恢复或补充停止／结果证据 |
| `PREFLIGHT_UNSUPPORTED` | 工具没有可验证的预检实现 | 使用受支持动作或既有受控流程 |
| `PREFLIGHT_STALE` | 预检过期或参数／权限／策略变化 | 按当前真实请求重新检查 |
| `TARGET_CHANGED` | 文件 hash、目标 commit 或资源版本变化 | 重新读取目标，禁止直接覆盖 |

这些是应用层原因码，不能原样塞入 A2A 标准状态枚举。协议边界由适配器映射为标准错误或任务状态，并保留可查询的业务细节。

### 8.5 新契约的字段边界

以下 TypeScript 展示拟新增的关键对象，实施时需配套严格 Zod 校验、字符串／集合上限和存储索引；不是现有可直接导入的类型。

```typescript
type SelectionRequirement = {
  workId: string;
  workRevision: number;
  requiredSkills: string[];
  outputSchemaIds: string[];
  allowedExecutionProfileRefs: string[];
};
type PlanExecutionProfile = {
  schemaVersion: 'devmesh.plan-execution-profile.v1';
  runId: string;
  planRevision: number;
  profileHash: string;
  selectionPolicyVersion: string;
  works: SelectionRequirement[];
};
type TeamSelectionSnapshot = {
  selectionId: string;
  attemptId: string;
  workId: string;
  endpointId: string;
  endpointRevision: number;
  cardHash: string;
  registryGenerationId: string;
  registryProjectionRevision: number;
  roleSnapshotId: string;
  roleConfigHash: string;
  profileHash: string;
  selectionPolicyVersion: string;
  reasonCodes: string[];
};
type PreflightDecision = 'ALLOW' | 'DENY' | 'UNSUPPORTED';
type PreflightBasis = {
  mode: 'PLAN_SCOPE' | 'ACTIVE_REQUEST';
  argsHash: string;
  planRevision: number;
  profileHash: string | null; // 旧默认计划可能没有 profile
  policyVersion: string;
  targetFacts: { resourceId: string; expectedHash: string | null }[];
  expiresAt: string;
};
```

profileHash 由服务端对版本化规范化内容计算，计算时排除自身字段，包含选择策略和全部 Work 要求；argsHash 复用现有工具规范化参数规则，不能用字段顺序不稳定的任意 JSON 字符串。默认范围上限沿用 DAG 30 项、端点 100 项、每端点技能 64 项；新增原因和目标列表也必须设上限。

v2 清单的顶层字段确定为 `schemaVersion`、`manifestRevision`、`endpoints`、`defaultBindings`、`capabilityProfiles`。endpoints 继续采用原端点基础字段；defaultBindings 包含 role、endpointId、revision；capabilityProfiles 按 endpointId/revision 保存 outputSchemaIds、executionProfileRef、priority，技能以端点的 supportedSkills 为准。executionProfileRef 指向可信模型／工具配置，不由 Agent 传入。缺少配置、引用不一致或输出不匹配时整批拒绝。选择策略属于受确认的执行 profile，不能在端点卡片里临时覆盖。

<a id="workbench"></a>

## 9. 启动装配与工作台交互

### 9.1 显式启用协作流程

在 `packages/platform-core` 增加协作装配函数，向现有 `startPlatform` 注入 Scheduler、Runtime 工具、受控 WorkspaceLifecycle、MCP、恢复与关系查询服务。增加独立协作开发入口，例如拟新增的 `scripts/dev-a2a-collaboration.mjs`；普通预览入口继续按现有用途运行。

装配启动前必须检查：Storage Worker 可用、A2A 身份和清单有效、角色模型配置完整、内容存储和工作区根目录分离、Runner 可分配资源、工具授权服务可用。HTTP 先监听，Card 自检与 Registry 激活后才打开新增执行准入；其他前置未就绪则保持关闭并说明缺项。

配置通过可信 TypeScript 装配选项传入，确需扩展严格 JSON 配置时新增显式版本。示例文件只写 credentialRef 和本地目录示例，不写密钥，不复制真实用户会话。真实模型、独立 HTTP 服务与 Linux Runner 的能力验证分别记录。

### 9.2 四个用户可见入口

工作台在现有任务详情中增加四个视图，复用当前页面与事件客户端：

| 入口 | 用户先看到什么 | 能继续查看或操作什么 |
| --- | --- | --- |
| 专家分工 | 各 Work 的角色、预计／已选专家和原因 | 依赖、当前排队条件、选择时的配置版本 |
| 协作过程 | 业务状态、参与者、主要动作和成果 | 模型步骤、工具调用、Job、目标版本和原报告 |
| 恢复检查 | 正在核对什么、已确认什么、还缺什么 | “核对原任务”；满足原流程条件后才能重做 |
| 安全检查 | 操作影响范围、检查模式、允许／拒绝原因 | 权限依据、目标变化、撤权后的执行结果 |

按钮只调用现有控制门或新增只读核对命令。界面不得根据 Trace span 结束、HTTP 200、预检 ALLOW 或 Agent 的自然语言说明，推断工作已经通过验收。

### 9.3 可降级行为

未配置专家池时使用旧默认绑定；没有 OTel 时仍能查业务关系；不支持预检的工具明确显示不支持，不能降低执行门槛。旧任务只显示按真实 ID 可核对的关联，不补造模型步骤和参与者；只读关系自检工具从业务 ID 重建预期索引并报告缺失，旧库明确返回 LEGACY_INCOMPLETE，不自动修改执行事实。

<a id="migration"></a>

## 10. 兼容、迁移与回滚

### 10.1 向前迁移

当前迁移 manifest 到 60。实施时从当时最新序号追加迁移，更新 manifest 校验 hash，不改写已发布 SQL。迁移先新增表和可选列，再部署理解新旧记录的程序，最后才启用 v2 清单和自动选择。

v1 清单保留原始 schemaVersion、规范化 hash 和 revision 判定；可以建立内部归一化视图，但不能把旧清单转换为 v2 后重算 hash 并冒充同一原始配置。v2 默认绑定、能力记录、代际与投影同事务提交。

历史数据只回填有明确业务 ID 的关系；没有证据的不填。已确认的旧计划继续固定默认角色路径，后续要启用能力要求需重新确认新执行 profile。已派发的历史 Task 始终按原端点和归属查询。

### 10.2 分步启用

先在隔离测试数据目录中迁移，再启用只读协作视图和影子选择。影子选择只记录候选，不改变真实派发、不分配资源、不调用模型。对照旧路径验证后，允许新计划使用 v2；安全预检先完成工具级验收，再开放整条协作演示入口。

保留旧启动方式和默认绑定。全链路追踪、安全预检、专家选择分别受可信配置控制，但对配置要求预检的工具，关闭预检只能关闭该工具执行，不能绕过安全门直接放行。

### 10.3 回滚与退出

先停止新准入，核对或停止在途 Attempt/Job，保存未知状态和原查询路径，再关闭 v2 新计划入口。不要把已发送的任务切换到默认专家。

数据库迁移采用向前兼容的关闭功能方案，不自动执行破坏性的 down migration。旧程序可能无法识别新迁移版本，因此应用回退须使用验证过、能读新 schema 的兼容构建；若只能恢复升级前备份，必须先排空或处理升级后任务，并确认数据恢复范围，不能用旧备份假装新任务从未执行。

回滚后仍保留选择、预检、业务事件和原工具记录。恢复检查继续可读，授权不因重启或回滚而复活。业务审计按既有保留和归档策略保存；预检明细不得早于引用它的工具审计清理。遥测使用单独的较短保留周期与有界队列，保留周期在部署配置中明确。

<a id="roadmap"></a>

## 11. 开发顺序与工作包对应

### 11.1 六个实施阶段

| 阶段 | 核心开发内容 | 进入下一阶段所需产物 | 对应任务组 |
| --- | --- | --- | --- |
| M0 契约和迁移 | profile、manifest v2、选择／恢复／预检契约；数据迁移与基线影响评审 | 新旧 schema 夹具、迁移往返启动验证、受影响验收映射 | tasks §1 |
| M1 原任务核对 | RecoveryCoordinator、原操作查询、状态和核对接口、故障注入 | 无新副作用的恢复结果，取消与未知状态边界测试 | tasks §2 |
| M2 专家选择 | v2 路由、能力目录、资源规划顺序、原子选择快照、默认兼容 | 接口与页面专家选择，角色槽位和在途不换人验证 | tasks §3 |
| M3 协作查询 | 关系索引、分页快照、现有事件扩展、可选追踪 | 同一任务查到代码与报告，重连和权限测试 | tasks §4 |
| M4 安全执行 | inspect 共用检查、两种预检模式、参数与目标绑定、执行时复核 | 越权／目标变化／撤权均无新增副作用的证据 | tasks §5 |
| M5 装配和验收 | 显式启动、四个 UI 入口、真实闭环、部署与回滚演练 | 完整场景证据、实际环境回归、未完成项清单 | tasks §6 |

M1～M4 可在契约稳定后分模块开发，但集成启用必须等 M4 的安全门完成。实施期间按真实证据勾选 OpenSpec tasks，文档生成不计为上述阶段完成。

### 11.2 与现有 36 个工作包的关系

本变更以 P1-03 的调度闭环为父工作包，跨包增量分别登记。不要另建一套与台账冲突的 DONE 状态，也不因某段已有代码存在就越过前置门槛。

| 工作包 | 本方案涉及的增量 |
| --- | --- |
| P0-05 | 清单 v2、同角色多端点、历史路由与原任务查询；原有 DONE 验收事实不变 |
| P0-06 | Runtime 工具核对、活动请求预检与模型／工具关联 |
| P1-03 | 执行 profile、专家选择、资源规划顺序和准入事务 |
| P1-04 | 工具侧复核、资源权限和预检共享实现 |
| P1-08 | 协作、专家、恢复及安全视图 |
| P1-06 | 成果、检查报告、代码版本与验证关系 |
| P2-02 | 持久任务、工具、Runner 的故障切点和未知操作核对 |
| P4-02 | 跨主体权限、目标平台隔离、慢连接、磁盘满及容量验证 |
| P4-03 | 目标环境的启停、恢复和回滚演练 |

正式实施前重新运行 `node project/manage.mjs next`，核实 G0 等前置及真实执行环境。本文不指定虚构负责人和开始时间，也不把工期估算当成承诺。

### 11.3 同步文档的时机

规划先保存在本文件和 OpenSpec delta，不提前改主规格为“已实现”。实施涉及领域、协议、API、恢复、数据或验收时，分别同步 design/01～06 相应章节，运行 `node design/生成完整方案.mjs`。更新 PRD、实施基线或验收定义时，评估受影响工作包并维护基线记录；最终验证复核完成后才能归档变更。

<a id="acceptance"></a>

## 12. 测试与验收清单

以下 AC 是本变更的局部验收编号，不新增或冒充基线 T01～T24。实施 M0 时将其映射到原产品场景和技术专项，并在证据中分别报告。**本地开发检查与环境待验项见专项验证记录；局部通过不等于全部场景或产品验收通过。**

| 编号 | 场景 | 必须观察到的结果 |
| --- | --- | --- |
| AC-01 | 同主体、同 operation 和内容重复投递，含重启后重发 | 同一 Task、一个待消费项；相同键不同内容冲突 |
| AC-02 | 在受理事务中模拟保存失败 | 不残留部分 Inbox／Task／事件，不启动模型 |
| AC-03 | 受理成功后丢回执 | 查回原 Task；没有第二次工作或新 operation |
| AC-04 | 持久领取后终止进程 | 进入待核实，不直接重新领取和运行模型 |
| AC-05 | 写入／提交／测试启动后丢响应 | query 原 operation；execute 次数不增加；未知状态不被改为成功 |
| AC-06 | 候选已经保存，确认响应丢失 | 查回同一候选并进入验证，不重复提交；错误版本或缺报告不通过 |
| AC-07 | 已取消但 Job 尚未确认停止 | 拒绝新动作，显示停止中或待核实，不显示已停止终态 |
| AC-08 | v1 清单及旧确认计划启动 | 默认绑定和原路由可用，未被静默转成专家池执行 |
| AC-09 | v2 同角色两个本地端点及不合法默认绑定 | 合法端点路由无冲突；角色／端点／agentKey 约束不合法时整批拒绝 |
| AC-10 | 接口、页面两类 Work 选择专家 | 满足硬约束；同快照结果稳定；理由可查；无评判模型调用 |
| AC-11 | 准入时 Registry、计划或资源版本变化 | 事务回滚，无残留槽位／资源；重新读取再选 |
| AC-12 | 同角色多 Work、跨角色并发及不健康端点 | 同角色一未结束 Attempt、总并发不超 2；健康过期不新派发 |
| AC-13 | 已派发端点被更新／移除，备用专家恢复 | 在途不换人；原 Task 可查；未知副作用未处理不能重新派发 |
| AC-14 | 一次完整协作的节点与关系查询 | 能定位选人、Task、工具、commit 和报告；缺失关系明确提示 |
| AC-15 | 分页期间持续写入、事件断线及过旧游标 | 快照与续读边界明确、客户端去重；过旧时要求重同步 |
| AC-16 | 越项目查询、伪造节点／游标、订阅后撤权 | 不返回其他主体数据；重鉴权后停止新增消息，不能靠 Trace ID 越权 |
| AC-17 | Collector 不可用、导出队列满 | 工作及业务记录正常，导出有界且明确降级，敏感正文不出现在遥测 |
| AC-18 | 只调用 PLAN_SCOPE 或 ACTIVE_REQUEST 预检 | 无文件改动、commit、Job 或新执行 grant；只新增必要审计 |
| AC-19 | 越范围、目录穿越、符号链接／重解析点和 Windows 别名逃逸 | 工具端拒绝；受保护文件 hash 不变 |
| AC-20 | 预检后换参数、更新文件、改变计划／epoch／策略或过期 | 原预检失效；按当前依据重检，不能复用 ALLOW |
| AC-21 | 伪造 preflightId、grant 或 operation 归属；使用 PLAN_SCOPE 作为凭证 | 服务端拒绝，不因请求带编号就放行 |
| AC-22 | 任意 Shell 预检、审计保存失败、执行前撤权 | 不支持或失败明确呈现；要求预检的写动作不得继续 |
| AC-23 | 升级旧库、回填关系、关闭 v2、重启及兼容构建回退 | 旧任务可查；新记录不丢；未知状态与失效授权不复活 |
| AC-24 | 启动缺 Scheduler、工作区、凭据、模型或 Runner | 明确缺项并关闭协作执行；不得降级伪装成多 Agent 成功 |

检查分三层：纯契约／事务夹具、真实 HTTP/MCP/文件操作集成、真实模型和目标 Runner 端到端。夹具可以验证调用次数和故障切点，但不能证明 Linux 沙箱、真实模型协作或跨框架远端已经通过。

代码实施后的针对性命令可从以下仓库现有脚本选择，完成改动范围相关检查后，再运行项目要求的完整回归：

```powershell
pnpm build
pnpm typecheck
pnpm test:contracts
pnpm test:storage
pnpm test:a2a
pnpm test:runtime
pnpm test:scheduler
pnpm test:mcp
pnpm test:workspaces
pnpm test:events
pnpm test:input
pnpm test:verification
pnpm check
```

每份验收记录写明提交 SHA、环境、启动配置引用、实际执行命令、通过／失败／未执行项和原始材料 hash。恢复类还要记录 execute/query 与模型调用计数；安全类保存前后文件 hash；编排类保存 profile 和选择快照；关系类保存 snapshotSeq 和续读游标。

<a id="demo"></a>

## 13. 比赛演示场景与证据

### 13.1 一条主线展示四项能力

以测试仓库中的“订单租户隔离”需求为主线，准备允许修改的明确文件列表、两个不同技能的 tester 端点和可验证的测试报告。使用隔离数据与演示凭据，不对真实业务订单做故障注入。

| 演示步骤 | 屏幕上展示什么 | 证明什么 |
| --- | --- | --- |
| 确认计划 | Work、依赖、交付要求和文件范围 | 后续动作有明确依据 |
| 专家选择 | 接口 Work 选择接口专家；页面 Work 选择浏览器专家 | 按需求选择，非每次固定调用全部 Agent |
| 实际协作 | A2A Task、模型／工具记录和目标 commit | 本次确实走了协作链路 |
| 安全拦截 | 在受控夹具中尝试写范围外文件，显示拒绝及文件 hash 不变 | 工具端能执行约束 |
| 丢响应后核对 | 注入一次响应丢失，点击核对，返回原 Task／operation | 恢复没有重复干活 |
| 结果与溯源 | 报告关联同一 commit；点击失败项定位 Job 和原报告 | 可追溯并按事实验证成果 |

安全和故障注入通过开发测试开关或夹具实施，不诱导真实模型随机犯错，也不依赖现场不稳定网络制造故障。注入入口在正式部署关闭。

### 13.2 演示材料的可信边界

当前文档不是上述演示已完成的证明。首期材料只能声明受控内部 Agent 已验证的范围。跨语言或第三方框架互通若要在答辩中作为实测展示，需要另准备独立进程和真实 A2A 接入证据；普通对话工具调用、mock 数据和回放视频分别标注。

<a id="value"></a>

## 14. 收益评估、风险与后续扩展

### 14.1 用可观测事实评估价值

| 目标 | 记录方式 | 对比口径 |
| --- | --- | --- |
| 减少重复工作 | 故障后新增 Task／Attempt、模型调用和写 execute 次数 | 同一故障场景，核对流程应不增加重复副作用 |
| 降低无关调用 | 启动的专家数、选择服务的模型调用数、排队原因 | 同一已确认计划，只启用必要 Work；选择服务模型调用数为 0 |
| 提高定位效率 | 从失败 Work 到报告／commit 的查询步骤及人工用时 | 同一固定场景，与原分散记录查询方式实测比较 |
| 减少误操作范围 | 越权拒绝、目标变化拒绝、撤权拒绝及前后 hash | 以受保护内容未被改动和已发 Job 停止事实为准 |

不预填“提升 80%”“成本降低一半”等数字。完成固定数据集、同环境重复执行后再填写基线、中位数和失败分布，业务成本也需使用真实模型计费口径。

### 14.2 主要风险与处理

专家的技能声明不一定代表实际质量，因此首期采用受控登记和明确输出检查；后续有足够样本再加入质量统计。关系图过大时先用分页与按 Work 展开，不一次拉取全部模型正文。预检容易与执行逻辑分叉，必须共用解析和检查核心，并对参数、文件和权限变化做集成测试。

跨机器恢复与撤权最容易被夸大：若对方没有稳定去重、原任务查询和停止证明，只能做到请求约束与结果未知提示，不能宣称远端不会越权或不会重复执行。只有经过接入适配和实际故障验证的端点，才能进入相应自动化策略。

### 14.3 后续阶段的明确入口

内部闭环验收后，再推进独立远端 A2A 适配、服务身份与凭据轮换、operation→Task 恢复映射、可信停止证明及远端工具执行边界。每接入一种实现，都运行同一套受理／丢响应／取消／撤权契约测试。

更智能的选人策略、质量统计和跨组织共享专家，都依赖真实运行数据及授权边界成熟。当前方案已为端点版本、能力要求和选择记录预留扩展位置，首期按确定规则完成可解释、可复查的研发协作。
