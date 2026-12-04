# 本地 A2A 订单验证环境

这是受信任的本机部署配方，接通实际模型、v2 专家池、工作区、MCP、gVisor Runner、原始测试／覆盖率收集和 WorkVerifier。数据、源码副本和密钥均使用专用目录，不能指向参考工程或覆盖原服务数据。

需要 Linux、Node 24、Git、Docker 的 runsc runtime、固定镜像摘要，以及独立挂载且容量不超过配置上限的工作区文件系统。MountedWorkspaceQuota 检查实际挂载设备和容量；普通目录或空的配额回调不能开启执行。工作区容量为多个任务共享的硬上限。

安装受信任工具依赖：`npm ci --prefix tools/a2a-harness`。Dockerfile 构建检查镜像；运行时必须使用可核对的 `repository@sha256`，本地镜像可以通过仅绑定回环地址的本地 Registry 保存并拉取摘要。运行作业禁止网络，使用非 root 身份、只读容器根目录及 gVisor。

已有受信任Playwright浏览器基镜像时可使用Dockerfile.playwright；两个基镜像都必须传入固定摘要。模型上下文由部署方明确声明（deployment.json中的contextTokens），不能从模型名称笼统推断任意网关的容量；prepare-local仅为本次验证过的deepseek-v4.1-flash预设131072，其余预设65536，接入其他模型时应核实并调整。保守UTF-8计数与网关真实窗口仍有区别。

在 Linux 中运行 `node tools/a2a-harness/prepare-local.mjs <专用根目录> <已有模型设置目录> <镜像摘要>`，首次生成独立源码仓库、存储和本地配置，默认端口3330。初始化Runner布局后，由部署方将有硬容量上限的文件系统挂载到 `<专用根目录>/runner-managed/workspaces`；启动会核实实际挂载和容量，缺失则拒绝执行。将 `DEVMESH_A2A_DEPLOYMENT` 指向生成的 deployment.json，再运行 `node scripts/dev-a2a-collaboration.mjs --adapter scripts/local-a2a-adapter.mjs`。浏览器有 Cookie 时，可设置 `DEVMESH_TARGET_PORT=3330`，运行 `node scripts/dev-preview-proxy.mjs 3331`，访问3331。

订单基线已经隔离租户，但尚未实现状态筛选；验证任务应让实际 developer 增加筛选与 `status filtering` 测试，再由接口和浏览器 tester 分别领取工作。原生 node:test 的实际事件转换为平台支持的测试报告；Istanbul 映射由检查前的冻结 Git 源码独立计算，执行结果取自原 Runner 作业。Chromium 直接操作页面与状态选择器。模型只能引用收集器返回的报告与 commit；生成“测试通过”文字不能完成验证。

Istanbul的隐式else空位置转换为平台认可的null，保留原分支数量与命中计数。报告查询本身是READ；它不阻止自己的质量完成，尚未结束的写操作依然阻止通过。工作区依赖链接由部署方提供并写入.git/info/exclude，源码快照和提交不包含镜像依赖；不扩大模型获准修改的文件范围。

生成计划时保存能力要求，用户确认前不派实施任务。候选提交、独立验证及用户接受分别记录。恢复核对使用原身份，不启动替代模型、工具或 Job。故障及越权场景只在隔离数据／测试夹具中验证，不给真实部署增加聊天故障注入接口。
