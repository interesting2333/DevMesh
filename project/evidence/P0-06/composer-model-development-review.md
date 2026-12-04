# 对话模型选择与实际流式兼容开发记录

日期：2026-12-02。父包：P0-06、P1-08；存储影响：P0-04。变更：implement-model-settings。实施及同人开发自查：Codex，开始日期2026-12-02。本记录不代签独立产品验收或G0～G4。

## 问题与结果

用户设置页已可读目录，但真实主对话报MODEL_RESPONSE_INVALID。最小真实SSE探测确认：网关中间分片省略finish_reason，且返回模型名与请求别名不同；原Parser两处严格校验均可能拒绝。现允许非终态省略字段，本机Chat兼容接入使用显式reported身份策略，保留同流ID／实际模型稳定、明确终态及DONE校验。旧严格Provider保持原规则，不自动重试未知请求。成功决策将完整响应保存到已有内部raw_response_json，保留model与resolvedModel；原始响应和密钥不进入用户读取接口。

输入区参考只读dsh ModelSelect实现紧凑模型按钮、向上展开、搜索、刷新和选中标记，紧邻模式／发送。选择在会话及IndexedDB草稿中保存，不修改全局默认；原发送信封固定model与connectionRevision，旧消息继承已有选择或默认，null跟随默认。连接变化后拒绝过期选择的新请求，仍允许原幂等回执查询／重放。模型不可用时给出明确设置或重选提示。

SQLite62独立conversation_model_selections表按会话／输入版本保存不可变选择，不改写旧消息或Run。平台保存即用与在途Provider／凭据固定继续保留。

## 验证

原始输出位于被忽略的project/evidence/P0-06/development/composer-model/，可提交的本记录只保留脱敏结论。

| 检查 | 实际结果 |
| --- | --- |
| 全量构建及最终存储／Runtime／API／平台构建 | 通过；build-final.txt、audit-build.txt |
| TypeScript及涉及源码／测试Lint | 通过；typecheck-final.txt、lint-final.txt，退出码0 |
| Runtime Provider、真实平台HTTP／SSE、会话流程、契约与全部SQLite回归 | 118/118，0跳过；tests-final.txt |
| 实际主对话设置与输入区浏览器 | 两项路径分别通过，0跳过；browser-final.txt、browser-composer-final.txt。重复验证的超时见下文 |
| 模型选择浏览器范围 | 搜索、键盘、草稿／选择刷新保留、发送model-b且默认model-a、接入轮换后明确拒绝保留草稿且可重选发送、1440px／390px弹层无横向溢出；picker-1440.png、picker-390.png |
| 接入和原请求边界 | 选择继承、会话隔离、原回执不重复调用、配置轮换后过期选择409、null恢复默认；响应记录同时核对请求模型与网关别名 |
| 存储升级 | 61→62保留旧行、后期故障完整回滚、重复升级、选择不可变及外键检查通过 |
| 最终真实生成及页面 | 新验证会话使用deepseek-v4.1-flash，2263ms正常回复；记录resolvedModel=deepseek-v4-1-flash-261017、finishReason=stop、轮次DONE；页面9个模型、回复可见、刷新保留、脚本错误0。live-smoke.txt、live-picker.png |

初次相关后端检查48/49通过：新增过期选择错误未注册公共errorCode，409被中间件转成503。补齐MODEL_SELECTION_UNAVAILABLE后相关检查及上述最终118项通过。真实流预探测还观察到另一稳定网关别名，校验按每条流稳定而非硬编码某个别名。

收尾复核补齐明确拒绝后的页面恢复：只有MODEL_SELECTION_UNAVAILABLE这种未准入结果会把原信封保存为FAILED、解除草稿pending并允许重选；正文／附件和原体保留，随后由用户明确发送新选择。未知结果及本机保存失败继续保持原pending。浏览器覆盖此路径及零额外模型调用。

收尾浏览器重复检查出现本机探测超时及5秒回复可见断言超时；分别保存在browser-recheck-timeout.txt和browser-recheck-slow.txt。后一轮设置路径通过，输入区单独复验结果保存在browser-composer-final.txt；未改变生产请求超时或自动重试规则。

真实验证仅发送新会话中的最小问候，未重发用户历史未知请求、未修改参考dsh工程。最终本地服务3210继续运行；日常仅需刷新页面加载新前端，模型设置保存本身仍无需重启。

## 影响与边界

同步模型设置OpenSpec、design/02及03和合成技术方案、README、协议说明、实施与局部验收；PRD目标不变。台账关联P0-04／P0-06／P1-08及新基线哈希，正式状态与阶段门槛沿用原事实。

未执行全仓所有检查、其他真实模型或工具能力验收、Linux Runner／gVisor及正式阶段验收。此前事件重连快照计数的独立回归问题不属于本次修改范围；不宣称已修复或完整浏览器回归通过。
