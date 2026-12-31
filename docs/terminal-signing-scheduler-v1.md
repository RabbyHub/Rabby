# 安全终端签名并发与调度设计 V1

设计基线为 `feat/terminal@cbd6522bf`。第 2 节记录该版本的行为。S1 至 S5 本地实现及验证范围见第 6 节。仅涉及安全终端已接管的请求，沿用原签名权限、审批归属和广播渠道。

## 1. 决策

**审批可并存，执行全局单通道，连续的多笔操作按批次占用通道。** 用户可以从列表任选一笔确认，按后台成功取得执行权的先后处理。等待用户阅读的请求不占用执行权。第一版不引入通用的后台自动排队签名。

例如用户在终端打开 Aave Permit，暂时不想签，转去 Swap。Swap 可以直接执行。此时用户仍能查看或拒绝 Permit。若用户在 Swap 执行期间点击确认，后台明确返回忙，保留有效审批，空闲后用户再次点击。Swap 完成不会触发 Permit 自动签名。

| 冲突场景 | V1 行为 |
|---|---|
| 多个已移交的 DApp 请求 | 独立查看、拒绝、择单确认，保留原列表排序 |
| DApp 等待审查，Swap 或 Perps 发起内部签名 | 独立验证内部上下文，通过后执行，不改变 DApp 引用 |
| 两个窗口同时确认同一请求 | 第一笔同步消费引用，另一笔返回 stale，无第二次执行 |
| 两个不同请求同时确认 | 先取得执行权的执行，另一个返回 busy，不消费引用 |
| Swap 的 approve 已返回，swap 尚未调用 | 批次仍独占，其他执行不能插入 |
| 硬件设备等待用户操作 | 属于执行期，其他请求可阅读、拒绝，不能启动第二次执行 |
| Popup 正在移交 | 延续原有移交互斥规则，短暂阻止新执行。转交完成后的阅读不阻塞 |
| 已返回广播 Hash，等待链上确认 | 释放执行权，链上监听独立进行。Hash 只代表已提交 |

全局范围仅指同一后台实例内的终端签名服务。插件自主完成的签名、外部钱包和交易所不受此锁约束。当前执行器、设备和签名结果存储共用生命周期，先保留一次只执行一笔的约束。以后有实测吞吐瓶颈，再评估按账户或设备并行。

## 2. 接入前的冲突

| 代码位置 | 已核实行为 | 设计影响 |
|---|---|---|
| [internalSigningBridge.ts](../src/background/service/terminalSigning/internalSigningBridge.ts#L141) | 任意未结束请求都会阻止内部签名，随后调用 onSessionBoundary(..., true) | 单独删除前置判断会误清待审批请求 |
| [service.ts](../src/background/service/terminalSigning/service.ts#L1004) | internalBinding 只跳过 walletEpoch 递增，仍推进 sessionEpoch、清理队列和 vault | 内部请求绑定必须与真实钱包切换分开 |
| [service.ts](../src/background/service/terminalSigning/service.ts#L504) 和 [确认入口](../src/background/service/terminalSigning/service.ts#L637) | TerminalReview 可并存，确认时扫描 signing 状态，忙时返回 false | 保留审批模型，补充跨步骤执行权及明确错误 |
| [popupHandoffBridge.ts](../src/background/service/terminalSigning/popupHandoffBridge.ts#L388) | 移交前检查 signing、transferring 和 DappPopup | 批次步骤间也要检查，且在 selectSite 之前检查 |
| [submitSwap.ts](../src/background/service/terminalSigning/submitSwap.ts#L181) | 模块内 busy，逐笔调用 bridge，attempting 在调用前置为 true | 其他模块不受 busy 约束，明确拒绝也可能显示为结果未知 |
| [wallet.ts](../src/background/controller/wallet.ts#L6759) | Perps 充值逐笔进入本模块 FIFO | FIFO 不能保证跨模块的整批连续性 |

## 3. 后台职责划分

新增文件建议放在 `src/background/service/terminalSigning/`。不依赖插件队列、页面锁、全局广播或 legacy 的可变状态。调度器只控制进入执行器的时机，策略、审批和签名结果仍由原服务负责。

```mermaid
flowchart TD
  D[已移交的 DApp / 人工审查] --> R[核对审批引用与当前会话]
  I[Swap / Perps / Gas Account] --> P[模块约束与业务计划校验]
  P -->|需人工审查| R
  P -->|已满足内部执行条件| S[后台调度器]
  R -->|用户明确确认| S
  S -->|占用中| B[明确返回忙，未签名]
  S -->|取得执行权| C[协调器逐步复核与消费]
  C --> E[已有软件或硬件执行器]
  E -->|下一步仍有效| C
  E -->|完成或停止| F[记录结果并释放执行权]
  F --> H[异步回执与历史]
```

### 3.1 会话和审批引用

- 外部请求继续由 [sessionBridge.ts](../src/background/service/terminalSigning/sessionBridge.ts#L106) 按站点权限和当前会话验证。保留现有 Popup 队列及 TerminalReview 多请求模型。任何移交均核对原 approvalId、组件和当前归属，移交期间双方都不能操作该请求。
- 内部提交新增后台专用绑定入口。由受信业务适配器读取账户、签名器类型、目标链、模块来源、钱包代次和策略版本，绑定到单个 entry。在 submit、inSession、执行前及异步返回后按 scope 验证。不能让 UI 传入 internalBinding 或跳过校验的标志。
- 内部操作指定目标链不等于用户主动切换钱包网络。不得通过覆盖全局 session 来切换业务上下文。Perps 独立选中的账户需由其后台账户源复核，Swap 使用当前钱包账户。无法核实上下文直接拒绝。
- 第一版保留真实 lock、unlock、钱包账户或链变化的全局失效语义。保留 Perps 独立选址现有失效和 walletEpoch 变化，不放宽旧请求的有效期。站点权限变更继续按原规则处理。
- 人工确认继续匹配 requestId、stepId、approvalId、approvalComponent、revision、ownerGeneration 六个字段。拒绝不需要取得执行权。busy 不延长有效期，引用过期、撤销或版本变化后必须重新读取。人工审批等待期间不持有执行权。

### 3.2 执行权

调度器为每个 TerminalSigningService 实例私有。以下是建议的后台接口，禁止暴露给 WalletController、页面或持久化存储。

```ts
interface ExecutionScheduler {
  tryAcquire(plan: ValidatedPlan): Lease | 'busy' | 'stale'
  enterStep(lease: Lease, step: BoundStep): void
  invalidate(lease: Lease): void
  release(lease: Lease): void
}
```

1. 只读预检可以并发。计划在后台构建，冻结来源、账户、链、签名器、版本、有效期和有序步骤内容。单笔也是长度为 1 的计划。页面给出的标识不具有授权能力。
2. 先验证引用、当前状态和策略，再同步检查移交占用及执行权。取得执行权、消费本步确认、写入 signing 在同一个无 await、无外部回调的临界区完成，其后才通知订阅者。失败必须回滚未启动的占用。重复点击先判断引用失效。
3. 以后台对象身份和单调代次校验 lease。每次只允许预期步骤进入一次，绑定当前请求与冻结内容。外层计划持有执行权，bridge 嵌套进入时复用本计划的 lease，禁止重复抢锁或跨计划复用。调度器本身不能调用签名器。
4. 批次每步继续走 internalSigningBridge 和统一策略。只有后台验证过的内部自动执行步骤才可组成连续批次。任何一步需要人工审批时停止后续步骤，释放执行权，重新生成需用户确认的请求。Agent 授权始终高风险审查，Agent 自签仍不支持。
5. 新移交和新执行的互斥检查必须双向生效。移交从检查到 beginHandoff 间若有异步或可重入调用，先占用短期移交状态，失败、超时、会话失效均清理。不得提前移除原 Popup 审批。执行忙时沿用原 Popup 处理能力。
6. 执行权在最后一步完成或明确中止后由外层 finally 释放。只有当前持有者可释放。业务上报、历史写入失败不得触发重签。设备或广播已启动时，逻辑撤销立即阻止继续执行，底层调用结束或确认取消前保持 draining。超时本身不能证明底层调用已取消。

### 3.3 调用方策略

| 调用方 | 获得执行权的时机 | 忙时处理 |
|---|---|---|
| 外部 DApp / 需人工审查的内部请求 | 用户确认时 | 返回 busy，保留有效引用，不缓存确认动作 |
| Swap | 报价和计划预检完成后、第一笔签名前 | 结束本次提交，保留表单，过期则刷新并重新确认 |
| Perps 主账户消息 | 现有 FIFO 到达队首并复核后 | 不新增跨业务排队，返回明确忙，不能自动改用 Agent |
| Perps 充值 | 完整计划一次进入原 FIFO，再申请一次执行权 | 未启动返回忙，已有提交则返回分步结果 |
| 其他内部单笔签名 | 后台校验通过后 | 保留原返回类型，通过适配层区分忙与失败 |

保留 Perps 现有 FIFO 的顺序语义，禁止队列中旧会话任务在新会话执行。队内等待不占调度器。对已有的高频请求记录等待时长、忙返回次数和报价过期率，不记录地址、原始载荷或签名。V1 先观察饥饿问题，不设置业务插队优先级。

## 4. 多笔交易与结果

以 Swap 的 Reset → Approve → Swap 为例。沿用整批 SDK、额度、目标、金额、连续 nonce、余额和路由校验。拿到执行权后重新核对起始 pending nonce 与报价有效期。每步在调用签名器前及广播前复核会话、策略、有效期、MEV 路由和本步内容。每笔广播取得校验通过的 Hash 后才能推进。不能要求私有 MEV 交易立刻出现在公共 pending 中。

执行权保证本服务不插入其他计划，无法撤回已广播的交易，也无法阻止外部客户端竞争 nonce。不要对授权步骤承诺链上已生效。需要等待链上条件的业务应拆成两段，释放执行权，重新读取链上状态并重新确认后续计划。

| 最后可证实的阶段 | 返回给业务的结果 | 处理 |
|---|---|---|
| 执行权冲突，尚无副作用 | busy | 保留有效输入，用户重新触发 |
| 已过期、被拒绝或预检失败 | expired / rejected / blocked | 不启动执行器 |
| 签名或广播已开始，结果无法确定 | uncertain | 停止，保留已知 Hash，只读核对，禁止自动重试 |
| 已有步骤提交，后续确定未提交 | partial | 展示已提交步骤和停止原因，不重跑整批 |
| 已有步骤提交，当前步骤结果未知 | partial_uncertain | 显示已知步骤并单独标明未知步骤 |
| 所有交易返回有效 Hash | submitted | 后续由链上监听更新状态 |

这些是业务结果，不直接改写既有请求状态枚举。以执行器记录的实际阶段为准，不能由前端 catch 或 bridge 调用开始推断已广播。Swap 历史仍只上报最终兑换 Hash，授权 Hash 进入普通交易记录。对外返回脱敏步骤结果，不泄漏签名和内部引用。

会话变化时先禁止新的调度，再失效未执行任务、撤销移交、封存执行中任务并取消设备操作。迟到结果不能回填为成功、触发下一步或释放新计划。后台重启不恢复授权、lease 或自动执行任务。无法核实的旧结果保留为待核对，跨重启持久化对账另案设计。

## 5. 实施顺序和验收

| 阶段 | 改造范围 | 验收门槛 |
|---|---|---|
| S1 | 新增调度器及模拟测试，先保留旧互斥 | 跨窗口竞争只有一次进入，异常及订阅重入不泄漏执行权 |
| S2 | service、sessionBridge、internalSigningBridge、popupHandoffBridge | 完成按请求绑定与移交互斥后，才能移除全局未结束检查和内部会话重置 |
| S3 | submitSwap、Perps 充值适配层 | 整批独占，步骤间不可插入，保留原策略、路由和上报语义 |
| S4 | 决策结果适配及业务反馈 | 原 boolean 接口保留兼容包装，新增结构化结果接口，避免对象被旧调用方误判为 true。忙时不清空输入 |
| S5 | 集成回归、灰度与回退 | 关闭新调度后只对新请求恢复旧互斥。切换前停止接单并等待执行结束，旧授权不跨模式复用 |

必测场景使用可控 Promise、模拟时钟和 dryRun。测试不得连接真实钱包或广播。

- 两个待审 DApp 中任选第二个，期间内部签名成功，第一笔仍可使用原有效引用。拒绝一笔不会释放另一笔的执行权。
- 两个窗口同一时刻确认同一引用、不同引用，以及同步订阅回调再次确认，执行器最多进入一次。忙时无需刷新页面即可再次主动确认。
- 暂停在 approve 返回和 swap 开始之间，竞争 Perps、DApp 和新移交，均不得插入。反向验证移交开始后内部执行不会抢占。
- 等待设备、签名前、广播前、广播后分别触发锁定、解锁、切账户、切链、策略更新。验证旧引用和 token 失效，旧回调不能影响新任务。
- Perps 独立账户与当前钱包不同、站点撤权、多个站点同账户、不同业务目标链，验证上下文不会相互覆盖。
- 检查首步忙、授权后报价过期、MEV 偏好变化、网络响应丢失、设备断开和后台重启。验证分步结果、零自动重试、零支付方式切换。
- 回归硬件确认、Agent 授权、高风险拒绝、Gas Account、免费 Gas、原生币及插件独立审批。确认旧 Popup 的 currentApproval 不被内部业务清理。

第一阶段建议先交付 S1 和 S2 的模拟验证。任何新增真实签名或广播渠道、修改旧审批所有权、跨越终端隔离边界的需求都要单独决策。

## 6. 实现与灰度验收记录

- S1 和 S2 由 [scheduler.ts](../src/background/service/terminalSigning/scheduler.ts) 与 [service.ts](../src/background/service/terminalSigning/service.ts) 实现。调度器按后台服务实例隔离，批次凭对象身份和下标进入。单步执行结束使用专属释放函数，底层 Promise 未结束时继续独占。审批仍由原协调器核验，不接受前端传入调度凭据。
- S3 的业务计划由 [Swap](../src/background/service/terminalSigning/submitSwap.ts) 和 [Perps 充值](../src/background/service/terminalSigning/perpsDepositBatch.ts) 各自保管。Perps 在入队前复制交易，整批排入现有 FIFO 一次。单笔消息保留原 FIFO。执行前仍由内部桥验证账户持有关系和模块约束。
- S4 保留原布尔接口。新确认接口返回 accepted 与 busy。Swap 依据 hashes、hash、uncertain 和 busy 展示组合状态。Perps 延续成功返回数组的契约，中断时通过错误报告已提交的 Hash。保留原交易历史和广播路径。
- S5 在本地用模拟执行器验证。构建开关为 scheduler.ts 的 allowConcurrentReviews。关闭开关可恢复存在未完成请求时阻止内部签名的保守策略，保留批次互斥和会话隔离。只在无执行任务时切换构建，不迁移未完成审批。此开关不提供线上动态分流。

发布前手动检查建议使用独立测试环境。先确认待审 DApp 与内部签名共存，随后验证批次间竞争、硬件等待时取消、锁定后重开、报价过期和部分提交提示。重点观察旧审批是否误失效、重复提交次数及忙碌后的主动重试行为。发现重复广播、跨会话执行或引用错配应暂停灰度并回退构建。真实设备、真实资金与线上灰度未在本次本地验证中执行。

## 7. 批次关联与单笔展示

Swap 和 Perps 充值在后台取得批次执行权时生成 batchId。每笔交易独立保留 requestId、stepId、审批状态及已验证的交易 Hash。batchStep 记录批次 ID、从零开始的步骤序号和总步数，供内部关联使用。批次 ID 不能用于批准、恢复或重试签名。

签名列表按请求创建时间倒序展示，详情仅展示当前交易。签名系统不维护父级状态、不汇总多步链上结果。兑换结果和充值到账状态由各业务模块负责。历史仅恢复已结束的单笔记录，不恢复执行权。
