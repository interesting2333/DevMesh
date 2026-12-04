# DevMesh A2A 工作台展示与接入说明

更新：2026-12-04。对应分支 `feat/conversation-workbench-A2A`。

## 1. 用户能直接看到什么

进入对话后，从右侧“执行详情 → 协作”查看当前 Run 的研发过程；主对话不再重复插入流程卡片，便于继续输入。原工作台保留独立协作入口。协作页以业务工作为单位呈现专家、动作与结果，提供四个视图；原始标识与错误码收进“诊断信息”，排障时再展开。

| 展示位置 | 展示的真实内容 | 向用户说明的价值 |
| --- | --- | --- |
| 专家分工 | 已选端点、工作目标、前置依赖、技能、默认绑定／专家池、候选淘汰原因 | 看清谁负责什么、为什么选择它；只选必要专家，不额外调用评判模型 |
| 协作过程 | 按工作分组的中文动作、状态、失败原因与后续等待；原 Task、Attempt、工具、Job 和 commit 位于诊断信息 | 能看懂工作停在哪一步并追溯原依据；代码已保存、成果提交和平台验证分别显示 |
| 安全检查 | 允许的文件范围、实际请求的允许／拒绝、具体原因、受影响路径；计划范围预检单独标注 | 看见工具端实际执行了哪些约束，避免把一段安全提示当成执行控制 |
| 恢复核对 | 点击“核对原任务”、后台检查进展、原 Task 关联、仍有未知操作时的等待说明 | 断线或回复丢失后先找原记录，避免重复修改和重复花费 |

顶部统计来自当前 Run 的数据库事实。“专家已选定”不等于专家已运行；只有存在真实 A2A 受理记录，才显示“A2A 已参与”。普通主助手执行显示“主助手执行”，未派发显示“尚未派发”。没有数据时呈现空状态，不生成示例调用链。

失败原因由协作查询从原执行／核验记录只读投影，不返回模型响应、工具参数或上游错误正文。原 Git 提交只说明代码已保存。例如开发专家提交代码后最终输出格式不合法，应显示“结果格式未通过校验，后续工作未开始”，不能显示为测试失败、成果已核验或持续执行。更新页面和查看诊断不自动重跑失败工作。

页面复用 `/events`，通过 `eventSchema=collaboration.v1` 订阅协作变动提示。业务事件序号保持原语义，旧客户端不会收到不认识的新帧。断线时每 3 秒核对一次快照；浏览更多分页时暂停自动替换，并提示是否有新进展。

## 2. 已有运行环境如何接入

读取和展示默认随 Input API 启用。完整多 Agent 执行使用显式装配入口，避免把普通助手执行误认为 A2A：

```powershell
pnpm build
pnpm dev:a2a --adapter D:/deployment/devmesh-collaboration.mjs
```

adapter 是部署方维护的可信模块，不是模型生成的脚本；必须导出 `createCollaborationConfig()`，返回 `{ config, options }`。可以使用以下接口骨架对接已有部署配置：

```js
import { loadDeployment } from './existing-deployment.mjs';
export async function createCollaborationConfig() {
  const deployment = await loadDeployment();
  return { config: deployment.config, options: deployment.options };
}
```

此骨架依赖部署方已有的 `loadDeployment()`，不能单独启动应用。仓库另提供可直接装配的 `scripts/local-a2a-adapter.mjs`，准备步骤见 [本地执行配方](../tools/a2a-harness/README.md)：使用已保存的真实模型、v2 专家目录、受控 Git、认证 MCP、gVisor Runner 和独立质量核验。执行工作区必须位于实际容量受限的独立挂载，镜像须固定摘要；普通目录和未装配环境不会被标为可执行。

该配方用于独立订单示例，接口测试与浏览器测试由不同技能的 tester 端点承担。浏览器交互使用真实 Chromium，测试／覆盖率从原作业收集。`DEVMESH_A2A_DEPLOYMENT` 指向部署方维护的可信 JSON，再运行 `pnpm dev:a2a --adapter scripts/local-a2a-adapter.mjs`。普通 `dev-preview` 仍是需求／计划预览；进入 A2A 服务后再创建需要实际执行的任务。

完整参数类型见 `packages/platform-core/src/collaboration.ts` 的 `CollaborationOptions`。受控集成夹具仍见 `tests/fixtures/verification-composition.mjs`；夹具模型和 Runner 后端不能复制为真实验收结果。

| 必需配置 | 接入已有实现的要求 |
| --- | --- |
| `config.storage` | 已显式初始化的数据目录／storeId；升级前备份，不能指向参考工程 |
| `config.a2a` | manifest、服务身份和凭据解析；Agent Card 与实际 HTTP 地址一致 |
| `config.runtime` | 可用模型、角色配置及 product／architect preparation；凭据通过可信解析器提供 |
| `config.inputApi` | 受信任的仓库基线与工作台配置 |
| `options.identityResolver` | 实际用户身份；浏览器参数不能指定主体或服务身份 |
| `options.workspaceLifecycle` | Runtime 工作区生命周期，可组合 `LocalManagedWorkspaces` 和原 Runner 围栏 |
| `options.mcp` | 返回 `WorkflowMcpOptions`，装配独立服务身份、受控仓库和 Runner 检查；不能开放任意 Shell |
| `options.scheduler` | 可信 callerId、资源规划、准备代码基线；专家池需 `supportsExpertPools: true` |

平台的 `workflowToolAuthority` 明确启用 `requiresPreflightAudit`：实际文件修改、Git 提交与测试启动先保存检查记录，缺少审计存储或必需 inspector 时拒绝执行。此开关属于服务装配，浏览器和模型不能关闭；通用 MCP 库保留原授权接口兼容性。

缺少任一必需项时启动报 `A2A_COLLABORATION_NOT_READY`，不会悄悄退回普通助手。原 `pnpm dev` 仍取决于部署配置，不会仅因增加展示组件就自动具备多 Agent 执行条件。

## 3. 如何启用“按能力选专家”

1. 部署 manifest v2，为同角色端点配置不同的稳定 `agentKey`、技能和能力配置，设置明确的默认绑定。v1 清单和没有能力要求的旧计划继续使用默认专家。
2. v2 装配的方案准备会冻结可信专家目录，让 architect 为每项 Work 声明技能要求；宿主从该目录推导角色允许配置及计划输出协议，并在同一事务发布计划与执行要求。缺失、重复、未知工作或保存失败均不发布半成品。旧计划保持原语义。已有部署也可在确认前通过 `POST /api/v1/runs/:runId/plans/:planRevision/execution-profile` 写入要求；本期没有面向普通用户的能力目录编辑器。
3. 用户确认时携带该 hash。确认后不能原地替换要求；需要变更时创建并重新确认新计划版本。
4. 调度按技能、输出协议、可用配置、健康、权限筛选，再按配置优先级、评估时队列长度、端点 ID 排序。分配器必须按传入的 `selection.executionProfileRef` 选择对应模型／工具／Runner 资源，不能复用另一个专家的资源配置。
5. 准入事务重新核对 generation／projection／计划依据，冻结选择与资源。页面展示实际选择和候选原因；没有合适专家时保留排队原因，不占用执行资源。

示例：同是 tester，接口工作要求 `test.api`，页面交互工作要求 `test.browser`。只运行当前 Work 选中的一个专家，继续遵守同角色单 Attempt、每 Run 最多两个角色并发的限制。

## 4. 演示和检查入口

```powershell
# 真实 React／HTTP／SQLite 的浏览器开发验证，生成四张截图
node --test --test-concurrency=1 tests/browser/a2a-collaboration.test.mjs

# 协议、选择、事务、恢复、权限、迁移和遥测专项
node --test --test-concurrency=1 tests/a2a-collaboration.test.mjs tests/a2a-telemetry.test.mjs tests/storage-collaboration-upgrade.test.mjs

# 实际文件与 Git 工具的安全审计、CAS、撤权和原操作恢复
node --test --test-concurrency=1 tests/mcp-repo-git.test.mjs tests/mcp-composition.test.mjs

# 只读核对业务关系索引，须提供现有数据库路径；不会修复或推进执行
node scripts/check-a2a-collaboration.mjs --database D:/deployment/data/db/devmesh.sqlite
```

浏览器测试使用本机 Edge，可通过 `PLAYWRIGHT_CHROMIUM_CHANNEL` 指定已安装的浏览器。截图位于 `.cache/a2a/screenshots/`。这些开发夹具运行真实 HTTP 接口、React 页面和临时数据库，明确不执行真实模型／容器 Runner，不作为比赛真实研发闭环的替代材料。故障注入仅存在于测试夹具，没有新增生产故障开关。

本轮页面实图：[专家分工](../project/evidence/P1-03/a2a-collaboration-development/screenshots/team.png)、[协作过程](../project/evidence/P1-03/a2a-collaboration-development/screenshots/trace.png)、[安全检查](../project/evidence/P1-03/a2a-collaboration-development/screenshots/security.png)、[恢复核对](../project/evidence/P1-03/a2a-collaboration-development/screenshots/recovery.png)。安全截图中的拒绝来自“计划范围预检”，所以顶部“真实请求被拒绝”仍为 0；它没有被冒充为一次实际写入拦截。

要展示真实研发闭环，先接入上述模型、Runner 与工作区，再按实施文档第 13 章执行“订单租户隔离”场景，保留原模型计数、文件前后 hash、Task／Job、报告和 commit。同角色双端点不等于跨框架互通实测；独立远端仍需单独接入验收。

2026-12-03本地真实接入已验证：developer、接口tester和浏览器tester三位专家完成四项Work，4个gVisor Job成功、原生测试与HTTP／Chromium通过；原Task核对不增加模型／工具／Job调用。协作过程直接读取原流水线作业回执，显示启动工具→Job→报告→独立验证。安全页分别展示实际请求检查和计划范围预检。具体原始材料、保留失败及未验边界见[运行链路验证记录](../project/evidence/P1-03/a2a-local-runtime-development/实施与验证记录.md)。四项Work完成并不自动完成交付／用户接受；本机原预览与完整A2A入口分开使用。

## 5. 可选诊断追踪与升级

`options.telemetry` 可配置 `{ endpoint, serviceName }`，使用原生 OTLP/HTTP JSON 导出。首期贯通 `traceparent`；不转发任意第三方 `tracestate`。异步消费保存父上下文并建立 span link，业务关系仍由数据库 ID 判定，不以 Trace ID 授权。导出最多缓存 512 个 span，按 64 个一批发送；Collector 不可用时丢弃诊断数据并展示降级，业务执行与协作查询继续工作。默认不导出提示词、文件正文、工具参数或凭据。协议依据：[OTLP 规范](https://opentelemetry.io/docs/specs/otlp/)。

迁移 61 新增能力要求、选择快照、恢复检查、预检审计、关系及变动版本。保留历史任务和 v1 hash 语义。基点迁移 60 的 SQL 与 manifest 原值不匹配，修正为实际 SQL hash，并只对完全匹配已知历史 DDL 的旧摘要提供兼容；具体证据见开发记录。回退时使用兼容新 schema 的构建，先关闭新准入并核对在途任务；不执行破坏性 down migration。

关系自检从原业务 ID 重建预期关系，与索引比较；输出 CONSISTENT／INCOMPLETE／LEGACY_INCOMPLETE。发现缺失只报告原 ID，不自动写库、补造记录或驱动任务终态。CLI 使用只读连接和读事务快照；完整重建仍须经正式维护流程及唯一数据库写入端执行。
